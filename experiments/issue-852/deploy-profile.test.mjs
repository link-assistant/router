import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const profile = readFileSync(new URL('../../rust/src/deploy/verify_profile.js', import.meta.url), 'utf8');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

test('deployment profile parses before and after route substitution and probes every removed route', async () => {
  // The checked-in source must also parse for security extraction.
  assert.doesNotThrow(() => new AsyncFunction(profile));
  const routes = [['GET', '/retired?name="quoted"'], ['POST', '/old']];
  const marker = '__ROUTER_REMOVED_ROUTES__';
  assert.equal(profile.split(marker).length, 2);
  const rendered = profile.replace(marker, JSON.stringify(routes));
  const transport = readFileSync(new URL('../../rust/src/deploy_remote.rs', import.meta.url), 'utf8');
  assert.ok(transport.includes(`.replace("${marker}", &removed_routes_json())`));
  const run = new AsyncFunction('process', 'clients', 'origin', 'publicOrigin', 'call', 'admin', 'plans', 'require', 'console', 'fail', rendered);
  const calls = [];
  const output = [];
  await run({ env: { VERIFY_PROFILE: '{}' } }, [], 'https://router.invalid', null,
    async (...args) => { calls.push(args); return { status: 404 }; }, 'synthetic-admin', [],
    () => ({}), { log: line => output.push(line) }, message => assert.fail(message));
  assert.deepEqual(calls.map(([, path, options]) => [options.method, path]), routes);
  assert.equal(calls[0][2].body, undefined);
  assert.equal(calls[1][2].body, '{}');
  assert.equal(calls[0][2].headers.authorization, 'Bearer synthetic-admin');
  const result = JSON.parse(output[0].slice('PROFILE_RESULT '.length));
  assert.equal(result.status, 'passed');
  assert.deepEqual(result.removed_routes, { checked: 2, unexpected: [] });
});
