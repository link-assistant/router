import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectDependabotPulls } from '../../scripts/check-dependabot-health.mjs';

const now = Date.parse('2026-11-28T12:00:00Z');
const pull = {
  number: 1, state: 'open', body: '', user: { login: 'dependabot[bot]' }, created_at: '2026-11-14T12:00:00Z',
};

test('health checks every page and finds both independently stuck cases', () => {
  const report = inspectDependabotPulls([
    [pull, { ...pull, number: 2, created_at: '2026-11-08T12:00:00Z' }],
    [
      { ...pull, number: 3, body: 'Dependabot is rebasing this PR\n'.repeat(3) },
      { ...pull, number: 4, user: { login: 'human' }, created_at: '2026-11-01T12:00:00Z' },
      { ...pull, number: 5, state: 'closed', created_at: '2026-11-01T12:00:00Z' },
    ],
  ], now);
  assert.deepEqual(report, {
    count: 3, findings: [{ number: 2, days: '20.0', banners: 0 }, { number: 3, days: '14.0', banners: 3 }],
  });
});

test('a malformed API response fails instead of looking like an empty healthy scan', () => {
  for (const data of [[], null, [{ error: 'API denied' }], [[{}]], [[{ ...pull, created_at: 'unknown' }]]]) {
    assert.throws(() => inspectDependabotPulls(data, now), /GitHub returned (?:an )?invalid/);
  }
});

test('invalid records on subsequent pages cannot silently reduce the bot count or hide rebase banners', () => {
  for (const fields of [{ state: 'unexpected' }, { user: undefined }, { user: {} }, { user: { login: ' ' } },
    { body: undefined }, { number: 0 }]) {
    assert.throws(() => inspectDependabotPulls([[pull], [{ ...pull, ...fields }]], now), /invalid/);
  }
  assert.deepEqual(inspectDependabotPulls([[{ ...pull, user: null }, { ...pull, body: null }]], now),
    { count: 1, findings: [] });
});
