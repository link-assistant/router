import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveCrateCredential } from '../../scripts/crates-credential.mjs';

test('proved crates.io trusted credential ignores unused fallback', { timeout: 5000 }, async () => {
  const attempts = [];
  const result = await resolveCrateCredential({ CRATES_OIDC_OUTCOME: 'success', CRATES_OIDC_TOKEN: 'trusted',
    CARGO_REGISTRY_TOKEN: 'invalid-unused' }, 'crate', async options => {
    attempts.push(options);
    return { verdict: 'verified' };
  });
  assert.deepEqual(result, { token: 'trusted', method: 'trusted publishing' });
  assert.deepEqual(attempts, [{ packageName: 'crate', token: 'trusted' }]);
});

test('failed exchange or failed trusted probe reaches only a proved fallback', { timeout: 5000 }, async () => {
  for (const outcome of ['success', 'failure', 'skipped']) {
    const attempts = [];
    const result = await resolveCrateCredential({ CRATES_OIDC_OUTCOME: outcome, CRATES_OIDC_TOKEN: 'unusable',
      CARGO_TOKEN: 'fallback' }, 'crate', async ({ token }) => {
      attempts.push(token); return { verdict: token === 'fallback' ? 'verified' : 'denied' };
    });
    assert.equal(result.token, 'fallback');
    assert.deepEqual(attempts, outcome === 'success' ? ['unusable', 'fallback'] : ['fallback']);
  }
});

test('no, denied or unknown crates.io credentials fail closed', { timeout: 5000 }, async () => {
  for (const env of [{}, { CARGO_TOKEN: 'invalid' }, { CARGO_TOKEN: 'bad\noutput=inject' }]) {
    for (const verdict of ['denied', 'unknown']) {
      await assert.rejects(resolveCrateCredential(env, 'crate', async () => ({ verdict })), /publication is blocked/);
    }
  }
});
