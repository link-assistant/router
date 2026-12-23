import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import test from 'node:test';
import { checkCapture } from '../../scripts/check-real-client-capture.mjs';

const names = [
  'current_codex_reaches_the_native_responses_surface_offline',
  'current_codex_tui_model_selector_preserves_reasoning_effort',
  'codex_zai::current_codex_launches_on_a_zai_only_catalog_without_reasoning_metadata',
  'codex_zai::current_codex_tui_starts_on_a_zai_only_catalog_without_reasoning_metadata',
  'history_notes::current_codex_activates_history_notes_through_the_router_identity',
];

test('a green client command must prove the named cases at the selected version and SHA', { timeout: 1000 }, () => {
  const version = '0.180.0';
  const env = { ROUTER_REAL_CLIENT_CODEX_VERSION: version };
  const sha = 'a'.repeat(40);
  const area = {
    name: 'real-clients', ran: true, failed: 0, ignored: 0, skipped: [], not_run: [],
    targets: [{ target: 'real_clients_test', status: 'proven', passed: 5 }],
  };
  const result = {
    schema: 'link-assistant-router/verification/v1', commit: sha, failed: false, skipped: 0, areas: [area],
    client_preparation: [{ client: 'codex', status: 'prepared', expected: version, observed: version }],
  };
  const log = '==> verify real-clients target real_clients_test\n' +
    names.map(name => `test ${name} ... ok\n`).join('');
  const check = (report = result, text = log) => checkCapture(report, text, 'codex', sha, env);
  assert.equal(check(), 5);
  assert.throws(() => check({ ...result, commit: 'b'.repeat(40) }), /stale/);
  assert.throws(() => check({ ...result, client_preparation: [] }), /installation/);
  assert.throws(() => check(result, log.replace(names[1], 'unrelated')), /Missing offline capture/);
  assert.throws(() => check({ ...result, skipped: 1, areas: [{ ...area, skipped: [{ test: names[1] }] }] }), /Missing offline capture/);
  area.targets[0].passed = 0;
  assert.throws(() => check(), /Incomplete capture/);
});

test('replay the seven archived client jobs with the versions installed by run 51233775160', { timeout: 3000 }, () => {
  const root = new URL('../../dev/log/issues/907/pulls/908/', import.meta.url);
  const sha = '84e446206b77356b85340be06063708b181f2e0c';
  const replay = (job, scope, env) => {
    const name = `verification-${job}`;
    const report = JSON.parse(readFileSync(new URL(`${name}.json`, root), 'utf8'));
    const log = gunzipSync(readFileSync(new URL(`captures/${name}.log.gz`, root))).toString();
    return checkCapture(report, log, scope, sha, env);
  };
  assert.equal(replay('real-client-capture-0', 'all', {
    ROUTER_REAL_CLIENT_CLAUDE_VERSION: '2.1.332',
    ROUTER_REAL_CLIENT_CODEX_VERSION: '0.172.0',
    ROUTER_REAL_CLIENT_OPENCODE_VERSION: '1.19.6',
  }), 21);
  for (const [index, version] of ['2.1.284', '2.1.291', '2.1.356', '2.1.291'].entries()) {
    assert.equal(replay(`claude-newer-release-${index}`, 'claude', { ROUTER_REAL_CLIENT_CLAUDE_VERSION: version }), 5);
  }
  assert.equal(replay('codex-newer-release-0', 'codex', { ROUTER_REAL_CLIENT_CODEX_VERSION: '0.158.0' }), 5);
  assert.throws(() => replay('codex-newer-release-1', 'codex', {
    ROUTER_REAL_CLIENT_CODEX_VERSION: '0.180.0',
  }), /failed/);
});
