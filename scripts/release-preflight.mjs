#!/usr/bin/env node
import fs from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const npm = 'https://registry.npmjs.org';
const pypi = 'https://upload.pypi.org';
const transientOidcStatuses = new Set([429, 500, 502, 503, 504]);
const dockerMediaTypes = [
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
  'application/vnd.docker.distribution.manifest.v2+json',
].join(', ');

class ProbeFailure extends Error {
  constructor(verdict, message) {
    super(message);
    this.verdict = verdict;
  }
}

function requireStatus(response, expected, operation) {
  if (!expected.includes(response.status)) {
    const verdict = [401, 403, 404].includes(response.status) ? 'denied' : 'unknown';
    throw new ProbeFailure(verdict, `${operation} returned HTTP ${response.status}`);
  }
}

function requireToken(value, operation) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new ProbeFailure('unknown', `${operation} omitted its token`);
  }
  return value;
}

function uploadCleanupLocation(location, uploads) {
  if (!location) throw new ProbeFailure('unknown', 'Registry omitted the upload cleanup location');
  let cleanup;
  try {
    cleanup = new URL(location, uploads);
  } catch {
    throw new ProbeFailure('unknown', 'Registry returned an invalid upload cleanup URL');
  }
  if (cleanup.protocol !== uploads.protocol || cleanup.origin !== uploads.origin || cleanup.username || cleanup.password) {
    throw new ProbeFailure('unknown', 'Registry returned an upload cleanup location outside its authenticated origin');
  }
  return cleanup;
}

export async function validateRegistryCredentials(env, fetchImpl = globalThis.fetch) {
  const request = (url, options) => fetchImpl(url, {
    ...options, redirect: 'error', signal: AbortSignal.timeout(15_000),
  });
  const payload = async (url, options, operation) => {
    const response = await request(url, options);
    requireStatus(response, [200, 201], operation);
    return response.json();
  };
  const bearer = token => ({ Authorization: `Bearer ${token}` });
  const oidc = async audience => {
    const { ACTIONS_ID_TOKEN_REQUEST_URL: endpoint, ACTIONS_ID_TOKEN_REQUEST_TOKEN: token } = env;
    if (!endpoint || !token) throw new ProbeFailure('denied', 'GitHub runner lacks id-token: write');
    const url = new URL(endpoint);
    if (url.protocol !== 'https:') throw new ProbeFailure('unknown', 'OIDC endpoint must use HTTPS');
    url.searchParams.set('audience', audience);
    const options = { headers: bearer(token) };
    let response = await request(url, options);
    for (const delay of [1000, 2000]) {
      if (!transientOidcStatuses.has(response.status)) break;
      await response.body?.cancel();
      await sleep(delay);
      response = await request(url, options);
    }
    if (transientOidcStatuses.has(response.status)) {
      throw new ProbeFailure('unknown', `GitHub OIDC request returned HTTP ${response.status} after three attempts. Check GitHub Actions status and rerun the tagged workflow`);
    }
    requireStatus(response, [200], 'GitHub OIDC request');
    const result = await response.json();
    return requireToken(result.value, 'GitHub OIDC request');
  };
  const npmProbe = async () => {
    const name = '@link-assistant%2frouter';
    const existence = await request(`${npm}/${name}`, { method: 'HEAD' });
    if (existence.status === 404) {
      return { verdict: 'bootstrap', detail: 'Build the attested asset for the npm owner to publish with scripts/bootstrap-npm-package.sh' };
    }
    requireStatus(existence, [200], 'npm package metadata');
    const token = await oidc('npm:registry.npmjs.org');
    const result = await payload(`${npm}/-/npm/v1/oidc/token/exchange/package/${name}`, {
      method: 'POST', headers: bearer(token),
    }, 'npm router token exchange');
    requireToken(result.token, 'npm router token exchange');
    return { verdict: 'verified', detail: 'Trusted Publishing exchanged the GitHub identity for the Router package' };
  };
  const pypiProbe = async () => {
    const { audience } = await payload(`${pypi}/_/oidc/audience`, {}, 'PyPI audience');
    if (typeof audience !== 'string' || !audience) throw new ProbeFailure('unknown', 'PyPI omitted its OIDC audience');
    const json = value => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: value }) });
    const response = await request(`${pypi}/_/oidc/mint-token`, json(await oidc(audience)));
    if (response.status === 422) {
      const { errors } = await response.json();
      if (Array.isArray(errors) && errors.some(error =>
        ['invalid-publisher', 'invalid-pending-publisher'].includes(error?.code))) {
        throw new ProbeFailure('denied', 'PyPI token exchange rejected the configured publisher');
      }
    }
    requireStatus(response, [200, 201], 'PyPI token exchange');
    const minted = await response.json();
    const token = requireToken(minted.token, 'PyPI token exchange');
    const burned = await request(`${pypi}/_/oidc/burn-token`, json(token));
    requireStatus(burned, [202], 'PyPI token cleanup');
    return { verdict: 'verified', detail: 'Trusted Publishing accepted the workflow identity and the token cleanup request' };
  };
  const crateProbe = async () => {
    const token = env.CARGO_REGISTRY_TOKEN;
    if (!token) throw new ProbeFailure('denied', 'crates.io token exchange failed or the fallback secret is absent');
    const metadata = Buffer.from(JSON.stringify({ name: 'link-assistant-router', vers: '0.0.0-preflight' }));
    const frame = Buffer.alloc(4 + metadata.length);
    frame.writeUInt32LE(metadata.length);
    metadata.copy(frame, 4);
    const response = await request('https://crates.io/api/v1/crates/new', {
      method: 'PUT', body: frame, headers: {
        Authorization: token, 'Content-Type': 'application/octet-stream', 'User-Agent': 'router-release-preflight',
      },
    });
    requireStatus(response, [400], 'crates.io publish probe');
    const { errors } = await response.json();
    if (errors?.length !== 1 || errors[0].detail !== 'invalid tarball length') {
      throw new ProbeFailure('unknown', 'crates.io did not confirm authorization before reading the omitted archive');
    }
    return { verdict: 'verified', detail: 'Publish scope accepted before reading the omitted archive' };
  };

  const imageProbe = async ({ image, registry, auth, service, username, password, publicPull = false }) => {
    if (!image || !username || !password) throw new ProbeFailure('denied', 'Registry credentials or image name are missing');
    const basic = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
    const grant = async (scope, headers) => {
      const url = new URL(auth);
      url.search = new URLSearchParams({ service, scope: `repository:${image}:${scope}` });
      const data = await payload(url, { headers }, 'Registry token exchange');
      return requireToken(data.token || data.access_token, 'Registry token exchange');
    };
    const endpoint = `${registry}/v2/${image}`;
    if (publicPull) {
      const token = await grant('pull', {});
      const response = await request(`${endpoint}/manifests/latest`, {
        headers: { ...bearer(token), Accept: dockerMediaTypes },
      });
      requireStatus(response, [200], 'Anonymous manifest pull; check the GitHub package is public');
    }
    const pushToken = await grant('pull,push', { Authorization: basic });
    const uploads = new URL(`${endpoint}/blobs/uploads/`);
    const headers = bearer(pushToken);
    const opened = await request(uploads, { method: 'POST', headers });
    requireStatus(opened, [202], 'Registry blob-upload permission check');
    const cleanup = uploadCleanupLocation(opened.headers.get('location'), uploads);
    // A 202 for the exact image proves that the registry accepted a write.
    // Cancellation is best effort. Use the same push token and confine DELETE
    // to the current image's upload path. Registries expire unfinished sessions.
    const accepted = 'Registry accepted an empty upload for the current image';
    const uploadPath = uploads.pathname;
    if (!cleanup.pathname.startsWith(uploadPath) || cleanup.pathname === uploadPath) {
      return { verdict: 'verified', detail: `${accepted}. Cleanup skipped because the URL was outside the current image upload path` };
    }
    try {
      const deleted = await request(cleanup, { method: 'DELETE', headers });
      if (deleted.status === 204) {
        return { verdict: 'verified', detail: 'Registry accepted and cancelled an empty upload session' };
      }
      const detail = `${accepted}. Cleanup returned HTTP ${deleted.status}`;
      if (deleted.status === 401) {
        const challenge = deleted.headers.get('www-authenticate') ?? '';
        const scopes = challenge.match(/(?:^Bearer\s+|,\s*)scope\s*=\s*"([^"]*)"/i)?.[1].split(/\s+/) ?? [];
        const imageScope = `repository:${image}:`;
        if (scopes.some(scope => scope.startsWith(imageScope) && scope.slice(imageScope.length).split(',').includes('delete'))) {
          return { verdict: 'verified', detail: `${detail} and requested delete permission for the current image` };
        }
      }
      return { verdict: 'verified', detail };
    } catch {
      return { verdict: 'verified', detail: `${accepted}. Cleanup endpoint unreachable` };
    }
  };

  const checks = [
    [
      'npm', npmProbe,
      'Configure the GitHub Actions trusted publisher for @link-assistant/router with this repository and release.yml',
    ],
    [
      'PyPI', pypiProbe,
      'Configure the GitHub Actions trusted publisher for link-assistant-router with this repository and release.yml',
    ],
    [
      'crates.io', crateProbe,
      'Check trusted publishing for link-assistant-router or the explicitly enabled fallback token and its publish scope',
    ],
    [
      'Docker Hub', () => imageProbe({
        image: env.DOCKERHUB_IMAGE, registry: 'https://registry-1.docker.io', auth: 'https://auth.docker.io/token',
        service: 'registry.docker.io', username: 'konard', password: env.DOCKERHUB_TOKEN,
      }),
      'Set DOCKERHUB_TOKEN to a token with write access to the Router image repository',
    ],
    [
      'GHCR', () => imageProbe({
        image: env.GITHUB_REPOSITORY?.toLowerCase(), registry: 'https://ghcr.io', auth: 'https://ghcr.io/token',
        service: 'ghcr.io', username: env.GITHUB_ACTOR, password: env.GH_TOKEN, publicPull: true,
      }),
      'Grant this repository Actions write access to the GHCR package and confirm public visibility',
    ],
  ];
  return Promise.all(checks.map(async ([name, run, fix]) => {
    try {
      return { name, ...await run() };
    } catch (error) {
      // Network error strings and remote response bodies can contain credentials.
      const result = error instanceof ProbeFailure ? error : new ProbeFailure('unknown', 'Endpoint unreachable or response invalid');
      const detail = result.verdict === 'denied' ? `${result.message}. ${fix}.` : result.message;
      return { name, verdict: result.verdict, detail };
    }
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const results = await validateRegistryCredentials(process.env);
  const output = results.map(({ name, verdict, detail }) => `- ${name} (${verdict}) — ${detail}`).join('\n');
  console.log(output);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Registry preflight\n\n${output}\n`);
  if (results.some(({ verdict }) => verdict === 'denied' || verdict === 'unknown')) {
    console.error('::error::Publishing preflight could not establish every required registry credential');
    process.exitCode = 1;
  }
}
