import { setTimeout as sleep } from 'node:timers/promises';

const transientOidcStatuses = new Set([429, 500, 502, 503, 504]);
const dockerMediaTypes = [
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
  'application/vnd.docker.distribution.manifest.v2+json',
].join(', ');

export class ProbeFailure extends Error {
  constructor(verdict, message) {
    super(message);
    this.verdict = verdict;
  }
}

export function requireStatus(response, expected, operation) {
  if (!expected.includes(response.status)) {
    const verdict = [401, 403, 404].includes(response.status) ? 'denied' : 'unknown';
    throw new ProbeFailure(verdict, `${operation} returned HTTP ${response.status}`);
  }
}

export function requireToken(value, operation) {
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

export const registryRequest = (url, options) => globalThis.fetch(url, {
  ...options, redirect: 'error', signal: AbortSignal.timeout(15_000),
});

export async function registryPayload(url, options, operation, request = registryRequest) {
  const response = await request(url, options);
  requireStatus(response, [200, 201], operation);
  return response.json();
}

const bearer = token => ({ Authorization: `Bearer ${token}` });

async function imageToken({ image, auth, service }, scope, headers, request) {
  const url = new URL(auth);
  url.search = new URLSearchParams({ service, scope: `repository:${image}:${scope}` });
  const data = await registryPayload(url, { headers }, 'Registry token exchange', request);
  return requireToken(data.token || data.access_token, 'Registry token exchange');
}

export async function confirmImageTagAbsent(reference, request = registryRequest) {
  const match = /^(?:(ghcr\.io|docker\.io)\/)?([a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*):((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/.exec(reference);
  if (!match) throw new Error('Expected an exact GHCR or Docker Hub release image reference');
  const [, host, image, version] = match;
  const ghcr = host === 'ghcr.io';
  const registry = ghcr ? 'https://ghcr.io' : 'https://registry-1.docker.io';
  const auth = ghcr ? 'https://ghcr.io/token' : 'https://auth.docker.io/token';
  const service = ghcr ? 'ghcr.io' : 'registry.docker.io';
  const token = await imageToken({ image, auth, service }, 'pull', {}, request);
  const response = await request(`${registry}/v2/${image}/manifests/${version}`, {
    headers: { ...bearer(token), Accept: dockerMediaTypes },
  });
  if (response.status !== 404) {
    throw new Error(`The registry returned HTTP ${response.status} for ${reference}. A version write requires confirmed absence.`);
  }
  const { errors } = await response.json();
  if (!Array.isArray(errors) || !errors.length || errors.some(error => error?.code !== 'MANIFEST_UNKNOWN')) {
    throw new Error(`The registry did not confirm the manifest was absent for ${reference}`);
  }
}

export async function githubIdentity(env, audience, request = registryRequest) {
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
}

export async function imageProbe({ image, registry, auth, service, username, password, publicPull = false }, request = registryRequest) {
  if (!image || !username || !password) throw new ProbeFailure('denied', 'Registry credentials or image name are missing');
  const basic = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
  const grant = (scope, headers) => imageToken({ image, auth, service }, scope, headers, request);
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
}
