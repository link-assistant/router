import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { observeDelivery, releaseCommitParent } from '../../scripts/observe-scheduled-delivery.mjs';
import { readReleaseCreationRun, readTaggedDeliveryRuns } from '../../scripts/release-run-receipts.mjs';

const source = '3cc28d0608c249840a65417fa251cdf5cf63a374';
const revision = 'b0a749f785fa71671ccd84538fef34ad74666a18';
const now = Date.parse('2026-12-06T10:59:21Z');
const active = {
  id: 47638662151, run_attempt: 1, head_sha: source, event: 'push',
  status: 'in_progress', conclusion: null, created_at: '2026-12-06T10:28:58Z',
  url: 'https://github.com/link-assistant/router/actions/runs/47638662151',
};
const receipt = {
  schema: 'link-assistant-router/delivery/v1', source_revision: source, release_revision: revision,
  release_contains_source: false, release_stable: true, artifacts_verified: false, workflow_state: 'active',
  version: '1.30.0', state: 'merged', runs: [active],
};

test('the exact main run from the incident yields pending while it is active', () => {
  assert.deepEqual(observeDelivery({ status: 1, report: receipt, source, now }), { state: 'pending', run: active });
  const command = fileURLToPath(new URL('../../scripts/observe-scheduled-delivery.mjs', import.meta.url));
  const cwd = mkdtempSync(path.join(tmpdir(), 'router-delivery-'));
  try {
    mkdirSync(path.join(cwd, 'target', 'verification'), { recursive: true });
    const current = new Date().toISOString();
    const report = { ...receipt, runs: [{ ...active, run_started_at: current }] };
    writeFileSync(path.join(cwd, 'target', 'verification', 'delivery.json'), JSON.stringify(report));
    const env = { ...process.env, GITHUB_SHA: source, GITHUB_OUTPUT: 'result.txt', GITHUB_STEP_SUMMARY: 'summary.md' };
    const result = spawnSync(process.execPath, [command, '1'], { cwd, env, encoding: 'utf8', timeout: 5000 });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(path.join(cwd, 'result.txt'), 'utf8'), 'observation=pending\n');
    assert.match(readFileSync(path.join(cwd, 'summary.md'), 'utf8'), /47638662151.*in_progress/);
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
});

test('failed, missing, mismatched and stale release runs remain failures', () => {
  for (const runs of [
    [],
    [{ ...active, head_sha: revision }],
    [{ ...active, status: 'completed', conclusion: 'failure' }],
    [{ ...active, status: 'completed', conclusion: 'success' }],
    [{ ...active, created_at: '2026-12-06T07:59:21Z' }],
    [{ ...active, created_at: 'invalid' }],
    [{ ...active, status: 'completed', conclusion: 'failure' }, active],
  ]) {
    assert.deepEqual(observeDelivery({ status: 1, report: { ...receipt, runs }, source, now }), { state: 'failed' });
  }
  assert.equal(observeDelivery({ status: 1, report: { ...receipt, workflow_state: 'disabled_manually' }, source, now }).state, 'failed');
  assert.equal(observeDelivery({ status: 101, report: receipt, source, now }).state, 'failed');
  assert.equal(observeDelivery({ status: 1, report: receipt, source: revision, now }).state, 'failed');
});

test('partial publication can wait for an exact tagged dispatch, and verified stable artifacts are required for success', () => {
  const report = { ...receipt, state: 'partial-publication', release_contains_source: true, release_stable: false, runs: [] };
  const tagged = { ...active, head_sha: revision, event: 'workflow_dispatch' };
  const pending = { status: 1, report, source, now, taggedRuns(version, sha) {
    assert.equal(version, '1.30.0');
    assert.equal(sha, revision);
    return [tagged];
  } };
  assert.deepEqual(observeDelivery(pending), { state: 'pending', run: tagged });
  assert.equal(observeDelivery({ ...pending, taggedRuns: () => [active] }).state, 'failed');
  assert.equal(observeDelivery({ ...pending, taggedRuns: () => [] }).state, 'failed');
  const stable = { ...report, release_stable: true, artifact_error: 'missing checksum' };
  assert.deepEqual(observeDelivery({ ...pending, report: stable }), { state: 'pending', run: tagged });
  assert.equal(observeDelivery({ ...pending, report: stable, taggedRuns: () => [] }).state, 'failed');
  assert.equal(observeDelivery({
    ...pending, report: stable, taggedRuns: () => [{ ...tagged, status: 'completed', conclusion: 'failure' }],
  }).state, 'failed');
  const delivered = { ...report, release_stable: true, artifacts_verified: true, state: 'delivered' };
  assert.equal(observeDelivery({ ...pending, report: delivered }).state, 'failed');
  assert.equal(observeDelivery({ ...pending, status: 0, report }).state, 'failed');
  assert.equal(observeDelivery({ ...pending, status: 0, report: delivered }).state, 'delivered');
});

test('tagged receipts match the release workflow, immutable tag SHA and dispatch event', () => {
  const matching = {
    ...active, head_sha: revision, head_branch: 'v1.30.0', event: 'workflow_dispatch',
    path: '.github/workflows/release.yml',
  };
  const runs = readTaggedDeliveryRuns(endpoint => {
    assert.match(endpoint, new RegExp(`head_sha=${revision}&branch=v1\\.30\\.0`));
    return [{ workflow_runs: [
      matching,
      { ...matching, head_sha: source },
      { ...matching, head_branch: 'main' },
      { ...matching, path: '.github/workflows/other.yml' },
      { ...matching, event: 'push' },
    ] }];
  }, 'link-assistant/router', '1.30.0', revision);
  assert.deepEqual(runs.map(run => run.id), [matching.id]);
});

test('a generated version commit can wait for its exact parent run to dispatch the tagged workflow', () => {
  const parent = '5513f18bf2488c606b170b8f009930cab8911f5a';
  const description = `${parent}\ngithub-actions[bot]@users.noreply.github.com\nchore: release v1.30.0\n`;
  assert.equal(releaseCommitParent(description, '1.30.0'), parent);
  assert.equal(releaseCommitParent(description, '1.31.0'), undefined);
  assert.equal(releaseCommitParent(description.replace(parent, `${parent} ${source}`), '1.30.0'), undefined);
  assert.equal(releaseCommitParent(description.replace('github-actions[bot]', 'contributor'), '1.30.0'), undefined);

  const report = {
    ...receipt, source_revision: revision, release_contains_source: true, release_stable: false,
    state: 'partial-publication', runs: [],
  };
  const run = {
    ...active, id: 47318367910, head_sha: parent, head_branch: 'main', path: '.github/workflows/release.yml',
    html_url: 'https://github.com/link-assistant/router/actions/runs/47318367910',
  };
  const job = {
    name: 'Auto Release', run_id: run.id, run_attempt: 1, head_sha: parent,
    steps: [{ name: 'Collect changelog and bump version', conclusion: 'success' }],
  };
  function observe(jobs) {
    return observeDelivery({
      status: 1, report, source: revision, now,
      activeCreation(version, sha) {
        assert.equal(sha, revision);
        assert.equal(releaseCommitParent(description, version), parent);
        const runReceipt = readReleaseCreationRun(endpoint => {
          if (endpoint.includes('/workflows/')) {
            assert.match(endpoint, new RegExp(`head_sha=${parent}&branch=main`));
            return [{ workflow_runs: [run] }];
          }
          assert.match(endpoint, /runs\/47318367910\/jobs\?filter=all/);
          return [{ jobs }];
        }, 'link-assistant/router', parent);
        if (runReceipt) return { parent, run: runReceipt };
      },
    });
  }
  assert.equal(observe([job]).state, 'pending');
  assert.equal(observe([]).state, 'failed');
  assert.equal(observe([{ ...job, head_sha: source }]).state, 'failed');
  assert.equal(observe([{ ...job, steps: [{ ...job.steps[0], conclusion: 'failure' }] }]).state, 'failed');
});
