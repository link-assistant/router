import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { resolveDockerHubCredentials, writeDockerHubOutputs } from '../../scripts/dockerhub-auth.mjs';

const env = {
  DOCKERHUB_IMAGE: 'example/router', DOCKERHUB_USERNAME: 'example',
  DOCKERHUB_OIDC_CONNECTIONID: '12345678-1234-4321-8123-123456789012',
  DOCKERHUB_TOKEN: 'fallback-secret',
  ACTIONS_ID_TOKEN_REQUEST_URL: 'https://actions.example/token?api-version=2',
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'runner-secret',
};

function fixture(override = () => undefined) {
  const calls = [];
  const fetch = async (target, options) => {
    const url = new URL(target);
    calls.push({ url, options });
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    const response = override(url, options);
    if (response) return response;
    if (url.hostname === 'actions.example') {
      assert.equal(url.searchParams.get('api-version'), '2');
      assert.equal(url.searchParams.get('audience'), 'https://identity.docker.com');
      assert.equal(options.headers.Authorization, 'Bearer runner-secret');
      return Response.json({ value: 'github-identity-secret' });
    }
    if (url.hostname === 'identity.docker.com') {
      assert.equal(url.pathname, '/oauth/token');
      assert.equal(options.method, 'POST');
      assert.equal(options.headers['Content-Type'], 'application/x-www-form-urlencoded');
      assert.deepEqual(Object.fromEntries(new URLSearchParams(options.body)), {
        grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
        subject_token_type: 'urn:ietf:params:oauth:token-type:id_token',
        subject_token: 'github-identity-secret', connection_id: env.DOCKERHUB_OIDC_CONNECTIONID,
        expires_in: '3600',
      });
      return Response.json({ access_token: 'docker-oidc-secret' });
    }
    if (url.hostname === 'auth.docker.io') {
      assert.equal(url.searchParams.get('service'), 'registry.docker.io');
      assert.equal(url.searchParams.get('scope'), 'repository:example/router:pull,push');
      const credential = Buffer.from(options.headers.Authorization.slice(6), 'base64').toString();
      assert.ok(['example:docker-oidc-secret', 'example:fallback-secret'].includes(credential));
      return Response.json({ token: credential.endsWith('fallback-secret') ? 'fallback-write' : 'oidc-write' });
    }
    assert.equal(url.origin, 'https://registry-1.docker.io');
    assert.match(url.pathname, /^\/v2\/example\/router\/blobs\/uploads\//);
    assert.ok(['Bearer oidc-write', 'Bearer fallback-write'].includes(options.headers.Authorization));
    if (options.method === 'POST') {
      assert.equal(options.body, undefined);
      return new Response(null, { status: 202, headers: { Location: `${url.pathname}session` } });
    }
    assert.equal(options.method, 'DELETE');
    return new Response(null, { status: 204 });
  };
  return { calls, fetch };
}

test('trusted publishing is preferred even when an invalid fallback secret is supplied', { timeout: 5000 }, async () => {
  const { calls, fetch } = fixture();
  const result = await resolveDockerHubCredentials({ ...env, DOCKERHUB_TOKEN: 'invalid-unused-token' }, fetch);
  assert.equal(result.method, 'trusted publishing');
  assert.equal(result.token, 'docker-oidc-secret');
  assert.equal(calls.filter(({ url }) => url.hostname === 'auth.docker.io').length, 1);
  assert.ok(calls.every(({ options }) => !JSON.stringify(options).includes('invalid-unused-token')));
});

test('successful trusted publishing needs no fallback token', { timeout: 5000 }, async () => {
  const { fetch } = fixture();
  assert.equal((await resolveDockerHubCredentials({ ...env, DOCKERHUB_TOKEN: '' }, fetch)).method, 'trusted publishing');
});

test('rejected, malformed and unavailable trusted exchanges try only a supplied fallback', { timeout: 5000 }, async () => {
  for (const rejection of [401, 403, 429, 500, 'malformed', 'network']) {
    const { fetch } = fixture(url => {
      if (url.hostname !== 'identity.docker.com') return;
      if (rejection === 'network') throw new Error('github-identity-secret in remote failure');
      if (rejection === 'malformed') return Response.json({ access_token: '' });
      return Response.json({ error: 'github-identity-secret' }, { status: rejection });
    });
    const result = await resolveDockerHubCredentials(env, fetch);
    assert.equal(result.method, 'validated token fallback');
    assert.equal(result.token, 'fallback-secret');
    assert.doesNotMatch(result.detail, /github-identity-secret|fallback-secret|docker-oidc-secret/);
    await assert.rejects(resolveDockerHubCredentials({ ...env, DOCKERHUB_TOKEN: '' }, fetch), /no fallback token supplied/);
  }
});

test('an exchanged identity without image push permission falls back to a proved token', { timeout: 5000 }, async () => {
  const { calls, fetch } = fixture((url, options) => {
    if (url.hostname === 'registry-1.docker.io' && options.method === 'POST' &&
        options.headers.Authorization === 'Bearer oidc-write') return new Response(null, { status: 403 });
  });
  const result = await resolveDockerHubCredentials(env, fetch);
  assert.equal(result.method, 'validated token fallback');
  assert.equal(calls.filter(({ url }) => url.hostname === 'auth.docker.io').length, 2);
});

test('missing configuration never silently skips authentication', { timeout: 5000 }, async () => {
  const { calls, fetch } = fixture();
  await assert.rejects(resolveDockerHubCredentials({ ...env, DOCKERHUB_TOKEN: '', DOCKERHUB_OIDC_CONNECTIONID: '' }, fetch), /no fallback token supplied/);
  assert.equal(calls.length, 0);
  const result = await resolveDockerHubCredentials({ ...env, DOCKERHUB_OIDC_CONNECTIONID: '' }, fetch);
  assert.equal(result.method, 'validated token fallback');
});

test('nonempty fallback secrets must authenticate and authorize the exact image', { timeout: 5000 }, async () => {
  for (const target of ['auth.docker.io', 'registry-1.docker.io']) {
    const { fetch } = fixture(url => url.hostname === target ? new Response(null, { status: 401 }) : undefined);
    await assert.rejects(resolveDockerHubCredentials(env, fetch), /token fallback failed/);
  }
});

test('invalid connection, missing runner identity and HTTP identity endpoint fail closed', { timeout: 5000 }, async () => {
  for (const fields of [
    { DOCKERHUB_OIDC_CONNECTIONID: 'not-a-uuid' },
    { ACTIONS_ID_TOKEN_REQUEST_TOKEN: '' },
    { ACTIONS_ID_TOKEN_REQUEST_URL: 'http://actions.example/token' },
  ]) {
    const { fetch } = fixture();
    assert.equal((await resolveDockerHubCredentials({ ...env, ...fields }, fetch)).method, 'validated token fallback');
    await assert.rejects(resolveDockerHubCredentials({ ...env, ...fields, DOCKERHUB_TOKEN: '' }, fetch));
  }
});

test('image and username cannot inject paths or workflow output fields', { timeout: 5000 }, async () => {
  for (const fields of [
    { DOCKERHUB_IMAGE: 'example/router:latest' }, { DOCKERHUB_IMAGE: 'example/../router' },
    { DOCKERHUB_IMAGE: 'https://example/router' }, { DOCKERHUB_USERNAME: 'example\npassword=oops' },
  ]) {
    const { calls, fetch } = fixture();
    await assert.rejects(resolveDockerHubCredentials({ ...env, ...fields }, fetch));
    assert.equal(calls.length, 0);
  }
});

test('tokens with line breaks cannot reach the workflow output file', { timeout: 5000 }, async () => {
  const { fetch } = fixture(url => url.hostname === 'identity.docker.com' ?
    Response.json({ access_token: 'secret\nmethod=forged' }) : undefined);
  await assert.rejects(resolveDockerHubCredentials({ ...env, DOCKERHUB_TOKEN: '' }, fetch), /invalid token/);
});

test('delete permission is not required for either publishing credential', { timeout: 5000 }, async () => {
  const { fetch } = fixture((url, options) => options.method === 'DELETE' ? new Response(null, { status: 401 }) : undefined);
  const result = await resolveDockerHubCredentials(env, fetch);
  assert.equal(result.method, 'trusted publishing');
  assert.match(result.detail, /Cleanup returned HTTP 401/);
});

test('cleanup diagnostics recognize only a delete challenge for the current image', { timeout: 5000 }, async () => {
  for (const trusted of [true, false]) {
    for (const [status, scope, expected] of [
      [401, 'repository:example/router:pull,push,delete', true],
      [401, 'repository:another/image:pull,push,delete', false],
      [401, 'repository:example/router:pull,push', false],
      [403, 'repository:example/router:delete', false],
    ]) {
      const { fetch } = fixture((url, options) => options.method === 'DELETE' ?
        new Response(null, { status, headers: {
          'WWW-Authenticate': `Bearer realm="https://private.example/?signed=secret",scope="${scope}"`,
        } }) : undefined);
      const result = await resolveDockerHubCredentials({
        ...env, DOCKERHUB_OIDC_CONNECTIONID: trusted ? env.DOCKERHUB_OIDC_CONNECTIONID : '',
      }, fetch);
      assert.equal(result.method, trusted ? 'trusted publishing' : 'validated token fallback');
      assert.equal(result.detail.includes('requested delete permission for the current image'), expected);
      assert.match(result.detail, new RegExp(`Cleanup returned HTTP ${status}`));
      assert.doesNotMatch(result.detail, /private\.example|signed=secret|repository:|another\/image/);
    }
  }
});

test('selected credentials are masked and exported only after proof', { timeout: 5000 }, async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'router-dockerhub-output-'));
  const output = path.join(directory, 'output');
  const messages = [];
  const original = console.log;
  try {
    const { fetch } = fixture();
    const credentials = await resolveDockerHubCredentials(env, fetch);
    console.log = value => messages.push(value);
    await writeDockerHubOutputs(credentials, { GITHUB_OUTPUT: output });
    assert.equal(messages[0], '::add-mask::docker-oidc-secret');
    assert.equal(fs.readFileSync(output, 'utf8'), 'username=example\npassword=docker-oidc-secret\nmethod=trusted publishing\n');
    assert.doesNotMatch(messages.slice(1).join('\n'), /-secret/);
  } finally {
    console.log = original;
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
