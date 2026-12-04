import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { selectPyPICredential, uploadWithSelectedCredential, runPyPICommand } from '../../scripts/pypi-auth.mjs';

const env = {
  ACTIONS_ID_TOKEN_REQUEST_URL: 'https://runner.invalid/identity?audience=old',
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'runner-secret', PYPI_API_TOKEN: 'unused-invalid-token',
};
const reply = (status, data) => ({ status, json: async () => data });

test('PyPI exchange wins over an invalid unused secret', { timeout: 5000 }, async () => {
  const calls = [];
  const selected = await selectPyPICredential(env, async (url, options) => {
    calls.push(String(url));
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    if (calls.length === 1) {
      assert.equal(new URL(url).searchParams.get('audience'), 'pypi');
      assert.equal(options.headers.Authorization, 'Bearer runner-secret');
      return reply(200, { value: 'github-identity' });
    }
    assert.equal(String(url), 'https://pypi.org/_/oidc/mint-token');
    assert.deepEqual(JSON.parse(options.body), { token: 'github-identity' });
    return reply(200, { token: 'short-lived-token' });
  });
  assert.equal(calls.length, 2);
  assert.equal(selected.token, 'short-lived-token');
  assert.equal(selected.authenticated, true);
});

for (const status of [400, 401, 403, 422, 429, 500]) {
  test(`PyPI HTTP ${status} requires a supplied fallback`, { timeout: 5000 }, async () => {
    const request = async url => String(url).includes('runner.invalid')
      ? reply(200, { value: 'identity' }) : reply(status, { token: 'not-accepted' });
    const selected = await selectPyPICredential(env, request);
    assert.equal(selected.token, env.PYPI_API_TOKEN);
    assert.equal(selected.authenticated, 'unverified');
    await assert.rejects(selectPyPICredential({ ...env, PYPI_API_TOKEN: '' }, request), /no usable PyPI fallback/);
  });
}

test('PyPI malformed and unreachable exchanges cannot claim authentication', { timeout: 5000 }, async () => {
  for (const request of [async () => reply(200, {}), async () => { throw new Error('secret remote body'); }]) {
    const result = await selectPyPICredential(env, request);
    assert.equal(result.authenticated, 'unverified');
    assert.doesNotMatch(result.failure, /secret remote body/);
  }
  await assert.rejects(selectPyPICredential({ PYPI_API_TOKEN: 'bad\noutput=inject' }), /no usable/);
});

test('real Twine upload receives the selected token and remains fatal', { timeout: 5000 }, () => {
  const selected = { token: 'selected-token', authenticated: 'unverified' };
  const inspect = (python, args, options) => {
    assert.equal(python, '/python');
    assert.deepEqual(args, ['-m', 'twine', 'upload', '--skip-existing', 'dist/pkg.whl']);
    assert.equal(options.env.TWINE_USERNAME, '__token__');
    assert.equal(options.env.TWINE_PASSWORD, selected.token);
  };
  uploadWithSelectedCredential(selected, '/python', ['dist/pkg.whl'], (...args) => {
    inspect(...args); return { status: 0 };
  });
  for (const result of [{ status: 1 }, { status: null, signal: 'SIGTERM' }, { error: new Error('private') }]) {
    assert.throws(() => uploadWithSelectedCredential(selected, '/python', ['dist/pkg.whl'], (...args) => {
      inspect(...args); return result;
    }), /PyPI upload failed/);
  }
});

test('CLI never logs or persists either credential and preserves upload failure', { timeout: 5000 }, async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pypi-credential-'));
  try {
    const output = path.join(directory, 'github-output');
    fs.writeFileSync(output, 'preserved\n');
    for (const trusted of [true, false]) {
      for (const status of [0, 1]) {
        const messages = [];
        const logger = { log: value => messages.push(value), error: value => messages.push(value) };
        const local = { ...env, GITHUB_ACTIONS: 'true', GITHUB_OUTPUT: output, GITHUB_ENV: output };
        const fetchImpl = async url => String(url).includes('runner.invalid')
          ? reply(200, { value: 'identity' })
          : reply(trusted ? 200 : 403, { token: 'ephemeral-secret' });
        const run = (python, args, options) => {
          assert.equal(python, '/python');
          assert.deepEqual(args, ['-m', 'twine', 'upload', '--skip-existing', 'dist/pkg.whl']);
          assert.equal(options.env.TWINE_PASSWORD, trusted ? 'ephemeral-secret' : env.PYPI_API_TOKEN);
          return { status };
        };
        assert.equal(await runPyPICommand(['--twine', '/python', 'dist/pkg.whl'], local,
          { fetchImpl, run, logger }), status);
        assert.doesNotMatch(messages.join('\n'), /ephemeral-secret|unused-invalid-token|::add-mask::/);
        assert.equal(fs.readFileSync(output, 'utf8'), 'preserved\n');
      }
    }
    assert.equal(await runPyPICommand([], env, { fetchImpl: () => assert.fail('No credential export'),
      logger: { error() {} } }), 1);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
