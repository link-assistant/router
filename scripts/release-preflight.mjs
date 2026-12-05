#!/usr/bin/env node
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { ProbeFailure, requireStatus, requireToken, githubIdentity, imageProbe } from './registry-access.mjs';
import { resolveDockerHubCredentials } from './dockerhub-auth.mjs';

const npm = 'https://registry.npmjs.org';
const pypi = 'https://upload.pypi.org';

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
  const oidc = audience => githubIdentity(env, audience, request);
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
      'Docker Hub', async () => {
        const { method, detail } = await resolveDockerHubCredentials(env, fetchImpl);
        return { verdict: 'verified', detail: `${method}: ${detail}` };
      },
      'Configure Docker Hub OIDC or supply DOCKERHUB_TOKEN with push access to the exact image',
    ],
    [
      'GHCR', () => imageProbe({
        image: env.GITHUB_REPOSITORY?.toLowerCase(), registry: 'https://ghcr.io', auth: 'https://ghcr.io/token',
        service: 'ghcr.io', username: env.GITHUB_ACTOR, password: env.GH_TOKEN, publicPull: true,
      }, request),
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
