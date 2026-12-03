import assert from 'node:assert/strict';
import test from 'node:test';
import { validateRegistryCredentials } from '../../scripts/release-preflight.mjs';

const mockCredentials = {
  ACTIONS_ID_TOKEN_REQUEST_URL: 'https://actions.example/identity?api-version=2',
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'runner-token',
  CARGO_REGISTRY_TOKEN: 'crate-token',
  DOCKERHUB_IMAGE: 'konard/link-assistant-router',
  DOCKERHUB_TOKEN: 'hub-password',
  GITHUB_ACTOR: 'router-release',
  GITHUB_REPOSITORY: 'link-assistant/router',
  GH_TOKEN: 'gh-password',
};

function fixture(overrides = () => undefined) {
  const calls = [];
  const fetch = async (target, options) => {
    const url = new URL(target);
    assert.equal(options.redirect, 'error');
    calls.push(`${options.method ?? 'GET'} ${url.host}${url.pathname}`);
    const overridden = overrides(url, options);
    if (overridden) return overridden;
    if (url.hostname === 'actions.example') {
      assert.equal(options.headers.Authorization, 'Bearer runner-token');
      return Response.json({ value: url.searchParams.get('audience') });
    }
    if (url.hostname === 'registry.npmjs.org') {
      if (options.method === 'HEAD') return new Response();
      assert.match(url.pathname, /\/token\/exchange\/package\/@link-assistant%2frouter$/);
      assert.equal(options.headers.Authorization, 'Bearer npm:registry.npmjs.org');
      return Response.json({ token: 'npm-publish-token' }, { status: 201 });
    }
    if (url.hostname === 'upload.pypi.org') {
      if (url.pathname.endsWith('/audience')) return Response.json({ audience: 'pypi' });
      if (url.pathname.endsWith('/mint-token')) {
        assert.equal(JSON.parse(options.body).token, 'pypi');
        return Response.json({ token: 'pypi-short-lived' });
      }
      assert.ok(url.pathname.endsWith('/burn-token'));
      assert.equal(JSON.parse(options.body).token, 'pypi-short-lived');
      return new Response(null, { status: 202 });
    }
    if (url.hostname === 'crates.io') {
      assert.equal(options.headers.Authorization, 'crate-token');
      const metadataSize = options.body.readUInt32LE();
      assert.equal(options.body.length, 4 + metadataSize);
      assert.deepEqual(JSON.parse(options.body.subarray(4)), { name: 'link-assistant-router', vers: '0.0.0-preflight' });
      return Response.json({ errors: [{ detail: 'invalid tarball length' }] }, { status: 400 });
    }
    if (url.pathname === '/token') {
      return Response.json({ token: url.searchParams.get('scope').endsWith('pull,push') ? 'write-token' : 'read-token' });
    }
    if (url.pathname.endsWith('/manifests/latest')) {
      assert.equal(options.headers.Authorization, 'Bearer read-token');
      return new Response();
    }
    assert.equal(options.headers.Authorization, 'Bearer write-token');
    if (options.method === 'POST') {
      return new Response(null, { status: 202, headers: { Location: `${url.pathname}empty-upload?_state=one` } });
    }
    assert.equal(options.method, 'DELETE');
    assert.equal(url.searchParams.get('_state'), 'one');
    return new Response(null, { status: 204 });
  };
  return { fetch, calls };
}

test('publish preflight proves the package exchanges and cancels both empty image writes', async () => {
  const { fetch, calls } = fixture();
  const results = await validateRegistryCredentials(mockCredentials, fetch);
  assert.deepEqual(results.map(result => result.verdict), Array(5).fill('verified'), JSON.stringify(results));
  assert.ok(calls.includes('POST ghcr.io/v2/link-assistant/router/blobs/uploads/'));
  assert.ok(calls.includes('DELETE ghcr.io/v2/link-assistant/router/blobs/uploads/empty-upload'));
  assert.ok(calls.includes('DELETE registry-1.docker.io/v2/konard/link-assistant-router/blobs/uploads/empty-upload'));
});

test('preflight distinguishes denials, unavailable endpoints, and the npm bootstrap path', async () => {
  const { fetch, calls } = fixture((url, options) => {
    if (url.hostname === 'registry.npmjs.org') return new Response(null, { status: 404 });
    if (url.pathname === '/_/oidc/audience') return new Response(null, { status: 429 });
    if (url.hostname === 'crates.io') return Response.json({ errors: [{ detail: 'other error' }] }, { status: 400 });
    if (url.hostname === 'registry-1.docker.io' && options.method === 'POST') return new Response(null, { status: 403 });
    if (url.hostname === 'ghcr.io' && options.method === 'POST') {
      return new Response(null, { status: 202, headers: { Location: 'https://other.example/upload' } });
    }
  });
  const results = await validateRegistryCredentials(mockCredentials, fetch);
  assert.deepEqual(results.map(result => result.verdict), ['bootstrap', 'unknown', 'unknown', 'denied', 'verified']);
  assert.match(results[3].detail, /Set DOCKERHUB_TOKEN to a token with write access/);
  assert.match(results[4].detail, /outside its authenticated origin/);
  assert.ok(calls.every(call => !call.includes('other.example')));
  assert.ok(calls.every(call => !call.startsWith('DELETE ')));
  assert.ok(results.every(result => !JSON.stringify(result).includes('runner-token')));
});

test('image preflight diagnoses cleanup location failures without logging the locator', async () => {
  for (const [location, verdict, diagnostic] of [
    [null, 'unknown', /omitted the upload cleanup location/],
    ['https://[broken?sensitive=value', 'unknown', /invalid upload cleanup URL/],
    ['/v2/another/image/blobs/uploads/session?sensitive=value', 'verified', /outside the scoped upload path/],
  ]) {
    const { fetch, calls } = fixture((url, options) => {
      if (url.hostname === 'ghcr.io' && options.method === 'POST') {
        return new Response(null, { status: 202, headers: location ? { Location: location } : {} });
      }
    });
    const ghcr = (await validateRegistryCredentials(mockCredentials, fetch)).find(({ name }) => name === 'GHCR');
    assert.equal(ghcr.verdict, verdict);
    assert.match(ghcr.detail, diagnostic);
    assert.doesNotMatch(ghcr.detail, /sensitive|another\/image/);
    assert.ok(calls.every(call => !call.startsWith('DELETE ghcr.io')));
  }
});

test('image preflight reports the cleanup scope for the current image without logging the challenge', async () => {
  for (const [scope, requestsDelete] of [
    [`repository:${mockCredentials.DOCKERHUB_IMAGE}:pull,push,delete`, true],
    [`repository:${mockCredentials.DOCKERHUB_IMAGE}:pull,push`, false],
    [`repository:${mockCredentials.DOCKERHUB_IMAGE}-other:delete`, false],
    ['', false],
  ]) {
    const { fetch, calls } = fixture((url, options) => {
      if (url.hostname === 'registry-1.docker.io' && options.method === 'DELETE') {
        return new Response(null, {
          status: 401,
          headers: scope ? { 'WWW-Authenticate': `Bearer realm="https://example.org/?sensitive=value",scope="${scope}"` } : {},
        });
      }
    });
    const results = await validateRegistryCredentials(mockCredentials, fetch);
    const dockerHub = results.find(({ name }) => name === 'Docker Hub');
    assert.equal(dockerHub.verdict, 'verified');
    assert.match(dockerHub.detail, /Empty upload cleanup returned HTTP 401/);
    assert.equal(dockerHub.detail.includes('requested delete permission for the current image'), requestsDelete);
    assert.doesNotMatch(dockerHub.detail, /sensitive|repository:/);
    assert.equal(calls.filter(call => call.startsWith('DELETE registry-1.docker.io')).length, 1);
  }
});

test('PyPI setup guidance applies only to publisher denials among HTTP 422 responses', async () => {
  for (const [code, verdict] of [
    ['invalid-publisher', 'denied'],
    ['invalid-pending-publisher', 'denied'],
    ['rate-limited', 'unknown'],
    ['invalid-request', 'unknown'],
  ]) {
    const message = 'untrusted registry response';
    const { fetch, calls } = fixture(url => {
      if (url.pathname === '/_/oidc/mint-token') {
        return Response.json({ errors: [{ code, message }] }, { status: 422 });
      }
    });
    const results = await validateRegistryCredentials(mockCredentials, fetch);
    const result = results.find(result => result.name === 'PyPI');
    assert.equal(result?.verdict, verdict, code);
    assert.equal(result.detail.includes('Configure the GitHub Actions trusted publisher'), verdict === 'denied', code);
    assert.ok(!result.detail.includes(message));
    assert.ok(!calls.includes('POST upload.pypi.org/_/oidc/burn-token'));
  }
});
