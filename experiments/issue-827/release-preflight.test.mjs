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
      const image = url.hostname === 'ghcr.io' ? mockCredentials.GITHUB_REPOSITORY : mockCredentials.DOCKERHUB_IMAGE;
      const scope = url.searchParams.get('scope');
      assert.ok([`repository:${image}:pull`, `repository:${image}:pull,push`].includes(scope));
      return Response.json({ token: scope.endsWith('pull,push') ? 'write-token' : 'read-token' });
    }
    if (url.pathname.endsWith('/manifests/latest')) {
      assert.equal(options.headers.Authorization, 'Bearer read-token');
      return new Response();
    }
    assert.equal(options.headers.Authorization, 'Bearer write-token');
    if (options.method === 'POST') {
      assert.equal(new Headers(options.headers).has('Content-Length'), false);
      assert.equal(options.body, undefined);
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
  for (const { detail } of results.slice(3)) {
    assert.match(detail, /accepted and cancelled an empty upload session/);
  }
  assert.ok(calls.includes('POST registry-1.docker.io/v2/konard/link-assistant-router/blobs/uploads/'));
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
  assert.deepEqual(results.map(result => result.verdict), ['bootstrap', 'unknown', 'unknown', 'denied', 'unknown']);
  assert.match(results[3].detail, /Set DOCKERHUB_TOKEN to a token with write access/);
  assert.match(results[4].detail, /outside its authenticated origin/);
  assert.ok(calls.every(call => !call.includes('other.example')));
  assert.ok(calls.every(call => !call.startsWith('DELETE ')));
  assert.ok(results.every(result => !JSON.stringify(result).includes('runner-token')));
});

test('preflight still requires GHCR public pull and acceptance of an authenticated upload', async () => {
  const { fetch, calls } = fixture((url, options) => {
    if (url.hostname === 'ghcr.io' && url.pathname.endsWith('/manifests/latest')) {
      return new Response(null, { status: 403 });
    }
    if (url.hostname === 'registry-1.docker.io' && options.method === 'POST') {
      return new Response(null, { status: 401 });
    }
  });
  const results = await validateRegistryCredentials(mockCredentials, fetch);
  assert.deepEqual(results.slice(3).map(({ verdict }) => verdict), ['denied', 'denied']);
  assert.match(results[3].detail, /Registry blob-upload permission check returned HTTP 401/);
  assert.match(results[4].detail, /Anonymous manifest pull.*returned HTTP 403/);
  assert.ok(calls.every(call => !call.startsWith('DELETE ') && !call.startsWith('POST ghcr.io')));
});

test('image preflight diagnoses cleanup location failures without logging the locator', async () => {
  for (const [location, diagnostic] of [
    [null, /omitted the upload cleanup location/],
    ['https://[broken?sensitive=value', /invalid upload cleanup URL/],
    ['https://user:password@ghcr.io/upload?sensitive=value', /outside its authenticated origin/],
    ['http://ghcr.io/upload?sensitive=value', /outside its authenticated origin/],
  ]) {
    const { fetch, calls } = fixture((url, options) => {
      if (url.hostname === 'ghcr.io' && options.method === 'POST') {
        return new Response(null, { status: 202, headers: location ? { Location: location } : {} });
      }
    });
    const ghcr = (await validateRegistryCredentials(mockCredentials, fetch)).find(({ name }) => name === 'GHCR');
    assert.equal(ghcr.verdict, 'unknown');
    assert.match(ghcr.detail, diagnostic);
    assert.doesNotMatch(ghcr.detail, /sensitive|password/);
    assert.ok(calls.every(call => !call.startsWith('DELETE ghcr.io')));
  }
});

test('registry cleanup differences do not block a verified write to the exact release image', async () => {
  for (const location of [
    '/v2/_uploads/session',
    '/v2/another/image/blobs/uploads/session',
    '/v2/link-assistant/router/blobs/uploads/',
    '/v2/link-assistant/router/manifests/latest',
  ]) {
    const { fetch, calls } = fixture((url, options) => {
      if (url.hostname === 'registry-1.docker.io' && options.method === 'DELETE') {
        return new Response(null, {
          status: 401,
          headers: {
            'WWW-Authenticate': `Bearer realm="https://example.org/?sensitive=value",scope="repository:${mockCredentials.DOCKERHUB_IMAGE}:pull,push,delete"`,
          },
        });
      }
      if (url.hostname === 'ghcr.io' && options.method === 'POST') {
        return new Response(null, { status: 202, headers: { Location: `${location}?sensitive=value` } });
      }
    });
    const results = await validateRegistryCredentials(mockCredentials, fetch);
    const dockerHub = results.find(({ name }) => name === 'Docker Hub');
    const ghcr = results.find(({ name }) => name === 'GHCR');
    assert.deepEqual(results.map(({ verdict }) => verdict), Array(5).fill('verified'));
    assert.match(dockerHub.detail, /accepted an empty upload for the current image\. Cleanup returned HTTP 401/);
    assert.match(ghcr.detail, /accepted an empty upload for the current image\. Cleanup skipped because the URL was outside the current image upload path/);
    assert.doesNotMatch(JSON.stringify(results), /sensitive|repository:|another\/image/);
    assert.equal(calls.filter(call => call.startsWith('DELETE registry-1.docker.io')).length, 1);
    assert.ok(calls.every(call => !call.startsWith('DELETE ghcr.io')));
  }
});

test('an unreachable cleanup endpoint leaves a verified write with a redacted diagnostic', async () => {
  const { fetch } = fixture((url, options) => {
    if (url.hostname === 'ghcr.io' && options.method === 'DELETE') {
      throw new Error('request to https://ghcr.io/private?secret=token failed');
    }
  });
  const ghcr = (await validateRegistryCredentials(mockCredentials, fetch)).find(({ name }) => name === 'GHCR');
  assert.equal(ghcr.verdict, 'verified');
  assert.match(ghcr.detail, /accepted an empty upload for the current image\. Cleanup endpoint unreachable/);
  assert.doesNotMatch(ghcr.detail, /private|secret|token/);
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
