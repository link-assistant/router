import assert from 'node:assert/strict';
import test from 'node:test';
import { completeCodeJobs, previousCodeChecksPassed, REQUIRED_CODE_JOBS } from '../../scripts/ci-previous-head.mjs';

const sha = 'a'.repeat(40);
const base = 'b'.repeat(40);
const env = { GITHUB_REPOSITORY: 'link-assistant/router', GITHUB_EVENT_NAME: 'pull_request', GITHUB_PR_NUMBER: '853', GITHUB_BASE_SHA: base };
const platformJobs = ['Test (macos-26)', 'Test (windows-latest)'];
const linuxPolicy = { name: 'Record Linux-only CI test policy', conclusion: 'success' };
const jobs = () => REQUIRED_CODE_JOBS.map(name => ({
  name, status: 'completed', conclusion: 'success',
  ...(name === 'Test (ubuntu-24.04)' ? { steps: [linuxPolicy] } : {}),
}));
const candidate = () => ({ id: 123, run_attempt: 2, head_sha: sha, event: 'pull_request', status: 'completed', conclusion: 'success', pull_requests: [{ number: 853, base: { sha: base } }], created_at: '2026-12-04T10:00:00Z' });
const fixture = (runs = [candidate()], entries = jobs()) => (command, args) => {
  assert.equal(command, 'gh');
  assert.ok(args.includes('--paginate') && args.includes('--slurp'));
  return JSON.stringify(args[1].includes('/attempts/') ? [{ jobs: entries }] : [{ workflow_runs: runs }]);
};

test('requires every original code job to succeed, with no missing, skipped or duplicate result', () => {
  assert.equal(completeCodeJobs(jobs()), true);
  for (const conclusion of ['skipped', 'failure', 'cancelled', null]) {
    const entries = jobs(); entries[0].conclusion = conclusion;
    assert.equal(completeCodeJobs(entries), false);
  }
  assert.equal(completeCodeJobs(jobs().slice(1)), false);
  assert.equal(completeCodeJobs([...jobs(), jobs()[0]]), false);
  const pending = jobs(); pending[0].status = 'in_progress';
  assert.equal(completeCodeJobs(pending), false);
});

test('only successful Linux policy evidence replaces the historical native check requirements', () => {
  const legacy = jobs().map(({ steps, ...entry }) => entry);
  const platformResults = platformJobs.map(name => ({ name, status: 'completed', conclusion: 'success' }));
  assert.equal(completeCodeJobs([...legacy, ...platformResults]), true);
  assert.equal(completeCodeJobs([...legacy, platformResults[0]]), false);
  assert.equal(completeCodeJobs(legacy), false);
  assert.equal(completeCodeJobs([...jobs(), platformResults[0]]), false);
  for (const steps of [[], [linuxPolicy, linuxPolicy], [{ ...linuxPolicy, conclusion: 'failure' }]]) {
    const entries = jobs();
    entries.find(job => job.name === 'Test (ubuntu-24.04)').steps = steps;
    assert.equal(completeCodeJobs(entries), false);
  }
});

test('binds successful evidence to the exact prior head, PR, base, and run attempt', () => {
  assert.equal(previousCodeChecksPassed(env, sha, fixture()), true);
  for (const change of [
    run => { run.head_sha = base; }, run => { run.event = 'schedule'; },
    run => { run.status = 'in_progress'; }, run => { run.conclusion = 'failure'; },
    run => { run.pull_requests[0].number = 854; }, run => { run.pull_requests[0].base.sha = sha; },
    run => { delete run.run_attempt; },
  ]) {
    const run = candidate(); change(run);
    assert.equal(previousCodeChecksPassed(env, sha, fixture([run])), false);
  }
  assert.equal(previousCodeChecksPassed(env, sha, fixture([candidate()], [])), false);
});

test('unknown or malformed evidence never skips code checks', () => {
  for (const output of ['{', '{}', '[{}]', '[{"workflow_runs":null}]']) {
    assert.equal(previousCodeChecksPassed(env, sha, () => output), false);
  }
  assert.equal(previousCodeChecksPassed(env, sha, () => { throw new Error('HTTP 503'); }), false);
  assert.equal(previousCodeChecksPassed(env, 'bad', fixture()), false);
  assert.equal(previousCodeChecksPassed({ ...env, GITHUB_PR_NUMBER: undefined }, sha, fixture()), false);
});

test('a later failed or pending run invalidates older green evidence', () => {
  for (const result of [{ status: 'completed', conclusion: 'failure' }, { status: 'queued', conclusion: null }]) {
    const later = { ...candidate(), ...result, id: 124, created_at: '2026-12-04T11:00:00Z' };
    assert.equal(previousCodeChecksPassed(env, sha, fixture([candidate(), later])), false);
  }
});

test('push evidence must come from the same branch and full code jobs', () => {
  const run = { ...candidate(), event: 'push', head_branch: 'main' };
  const pushEnv = { ...env, GITHUB_EVENT_NAME: 'push', GITHUB_REF_NAME: 'main' };
  assert.equal(previousCodeChecksPassed(pushEnv, sha, fixture([run])), true);
  assert.equal(previousCodeChecksPassed({ ...pushEnv, GITHUB_REF_NAME: 'other' }, sha, fixture([run])), false);
});
