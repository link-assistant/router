import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const driver = fileURLToPath(new URL('../check-release-macos-lifecycle.mjs', import.meta.url));
const releaseToken = 'release-lifecycle-input-token';
const clientToken = 'limited-fixture-client-token';

const packagedCommand = `#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
assert.equal(process.env.ROUTER_HOST_CLI_TOKEN, undefined);
assert.equal(process.env.ROUTER_TEST_PRIVATE_ENV, undefined);
assert.ok(!args.includes('${releaseToken}'));
assert.equal(process.env.LINK_ASSISTANT_ROUTER_TOKEN, args[3] === 'remove' ? '${releaseToken}' : undefined);
if (args.includes('--token-stdin')) assert.equal(readFileSync(0, 'utf8').trim(), '${releaseToken}');
if (args[0] === 'clients') {
  const [, homeFlag, home, phase, client] = args;
  assert.equal(homeFlag, '--home');
  assert.equal(home, process.env.HOME);
  const state = resolve(home, client + '.configured');
  switch (phase) {
    case 'setup':
      assert.deepEqual(args.slice(5), [
        '--token-stdin', '--server', process.env.ROUTER_LIFECYCLE_ORIGIN,
        '--management-server', process.env.ROUTER_LIFECYCLE_ORIGIN, '--ttl-hours', '1',
      ]);
      writeFileSync(state, 'configured');
      break;
    case 'show': console.log(JSON.stringify({ configured: existsSync(state) })); break;
    case 'doctor': assert.ok(existsSync(state)); break;
    case 'remove':
      rmSync(state);
      console.log('revoked managed token fixture');
      break;
    default: process.exitCode = 1;
  }
} else {
  assert.deepEqual(args, [
    '--server', process.env.ROUTER_LIFECYCLE_ORIGIN, '--token-stdin', '--isolated-config', '--non-interactive',
    '--pick-model', '--run-ttl-hours', '1', '--fixed-run-ttl', 'opencode', 'Verify release connectivity',
  ]);
  const config = resolve(process.env.HOME, 'opencode.json');
  writeFileSync(config, JSON.stringify({ provider: { 'link-assistant': { options: {
    baseURL: process.env.ROUTER_LIFECYCLE_ORIGIN + '/api/services/openai/v1', apiKey: '{env:LINK_ASSISTANT_TOKEN}',
  } } } }));
  const result = spawnSync('opencode', [], {
    env: { ...process.env, OPENCODE_CONFIG: config, LINK_ASSISTANT_TOKEN: '${clientToken}' },
    stdio: 'inherit', timeout: 5000,
  });
  process.exitCode = result.status ?? 1;
}
`;

test('release lifecycle requires an authenticated probe and checks removal without exposing the release token', { timeout: 20_000 }, async () => {
  const packageDir = await mkdtemp(join(tmpdir(), 'router-release-package-fixture-'));
  const requests = [];
  let allowed = true;
  const server = createServer((request, response) => {
    requests.push([request.url, request.headers.authorization]);
    response.writeHead(allowed ? 200 : 401, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ data: allowed ? [{ id: 'release-fixture-model' }] : [] }));
  });
  try {
    const fixture = join(packageDir, 'packaged-command.mjs');
    await writeFile(fixture, packagedCommand, { mode: 0o700 });
    await symlink(fixture, join(packageDir, 'router'));
    await symlink(fixture, join(packageDir, 'with-router'));
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
    const env = {
      ...process.env, ROUTER_HOST_CLI_URL: `http://127.0.0.1:${server.address().port}`,
      ROUTER_HOST_CLI_TOKEN: releaseToken, ROUTER_TEST_PRIVATE_ENV: 'must not reach the CLI',
    };
    const check = () => run(process.execPath, [driver, packageDir], { env, timeout: 8_000 });
    const { stdout, stderr } = await check();
    assert.match(stdout, /opencode setup, doctor and removal succeeded; launch probe succeeded/);
    assert.match(stdout, /agent setup, doctor and removal succeeded/);
    assert.doesNotMatch(stdout + stderr, /release-lifecycle-input-token|limited-fixture-client-token/);
    assert.deepEqual(requests, [['/api/services/openai/v1/models', `Bearer ${clientToken}`]]);

    allowed = false;
    await assert.rejects(check(), error => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /opencode launch failed/);
      assert.doesNotMatch(error.stdout + error.stderr, /release-lifecycle-input-token|limited-fixture-client-token/);
      return true;
    });
    assert.equal(requests.length, 2);
  } finally {
    server.close();
    await rm(packageDir, { recursive: true, force: true });
  }
});

const nativePackage = process.env.ROUTER_LIFECYCLE_TEST_PACKAGE;

test('native release commands mint, use and revoke credentials through the lifecycle', {
  skip: !nativePackage,
  timeout: 90_000,
}, async () => {
  const endpoint = {
    codex: '/api/services/codex/v1/responses', claude: '/api/services/anthropic/v1/messages',
    opencode: '/api/services/openai/v1/chat/completions', qwen: '/api/services/qwen/v1/chat/completions',
    agent: '/api/services/openai/v1/chat/completions',
  };
  const models = [
    { id: 'gpt-fixture', owned_by: 'openai' },
    { id: 'claude-fixture', owned_by: 'anthropic' },
    { id: 'qwen-fixture', owned_by: 'qwen' },
  ];
  const admin = 'la_sk_local_lifecycle_admin_fixture';
  const issued = new Map();
  const revoked = new Set();
  const doctors = new Set();
  const errors = [];
  let probeCount = 0;
  const server = createServer(async (request, response) => {
    const reply = (status, data) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(data));
    };
    const route = `${request.method} ${request.url}`;
    const bearer = request.headers.authorization;
    try {
      if (route === 'GET /api/health') {
        return reply(200, { status: 'ok', version: 'test' });
      }
      if (request.url.startsWith('/api/management/')) {
        assert.ok(bearer === `Bearer ${admin}`, 'management requests require the fixture admin');
        if (route === 'GET /api/management/tokens') return reply(200, { data: [] });
        const chunks = [];
        for await (const chunk of request) chunks.push(chunk);
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (route === 'POST /api/management/tokens/client') {
          assert.ok(Object.hasOwn(endpoint, body.client_kind));
          assert.equal(body.ttl_hours, 1);
          const sub = `credential-${issued.size + 1}`;
          const payload = Buffer.from(JSON.stringify({ sub, client_kind: body.client_kind, principal_id: 'fixture' })).toString('base64url');
          const token = `la_sk_e30.${payload}.signature`;
          issued.set(token, { ...body, sub });
          return reply(200, { token });
        }
        assert.equal(route, 'POST /api/management/tokens/revoke');
        assert.ok([...issued.values()].some(entry => entry.sub === body.id));
        assert.ok(!revoked.has(body.id), 'the credential was already revoked');
        revoked.add(body.id);
        return reply(200, { revoked: body.id });
      }

      const credential = issued.get(request.headers['x-api-key'] ?? bearer?.replace(/^Bearer /, ''));
      assert.ok(credential && !revoked.has(credential.sub), 'inference requires a live client-bound token');
      const allowed = credential.allowed_models;
      const data = allowed.length ? models.filter(model => allowed.includes(model.id)) : models;
      if (route === 'GET /api/models') {
        assert.equal(request.headers['x-link-assistant-client'], credential.client_kind);
        return reply(200, { object: 'list', data });
      }
      if (route === 'GET /api/services/openai/v1/models') {
        assert.equal(credential.client_kind, 'opencode');
        assert.equal(credential.ephemeral, true);
        assert.equal(allowed.length, 1);
        probeCount++;
        return reply(200, { object: 'list', data });
      }
      assert.equal(route, `POST ${endpoint[credential.client_kind]}`);
      assert.equal(request.headers['x-link-assistant-client-check'], 'reachability');
      assert.equal(credential.ephemeral, false);
      doctors.add(credential.client_kind);
      request.resume();
      return reply(200, {});
    } catch (error) {
      errors.push(`${route} ${error.message}`);
      return reply(400, { error: 'Unexpected lifecycle request' });
    }
  });
  try {
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
    const { stdout, stderr } = await run(process.execPath, [driver, nativePackage], {
      env: {
        ...process.env, ROUTER_HOST_CLI_URL: `http://127.0.0.1:${server.address().port}`, ROUTER_HOST_CLI_TOKEN: admin,
      },
      timeout: 85_000,
    }).catch(error => {
      throw new Error([error.stderr, ...errors].join('\n'));
    });
    assert.match(stdout, /agent setup, doctor and removal succeeded/);
    assert.ok(!(stdout + stderr).includes(admin));
    assert.deepEqual(errors, []);
    assert.deepEqual(doctors, new Set(Object.keys(endpoint)));
    assert.equal(probeCount, 1);
    assert.equal(issued.size, 7);
    assert.equal(revoked.size, issued.size);
  } finally {
    server.close();
  }
});
