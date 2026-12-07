import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { confirmTaggedRelease } from '../confirm-tagged-release.mjs';

const require = createRequire(new URL('../ci/package.json', import.meta.url));
const { parse } = require('yaml');
const release = parse(fs.readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8'));

test('release summary reports an abandoned matrix prerequisite and preserves normal pull request reporting', { timeout: 20_000 }, () => {
  const command = release.jobs['pipeline-summary'].steps[0].run;
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'router-release-summary-'));
  try {
    for (const result of ['abandoned', 'failure', 'cancelled', 'success', 'skipped']) {
      const summary = path.join(directory, result);
      const run = spawnSync('bash', ['-eo', 'pipefail', '-c', command], {
        encoding: 'utf8',
        timeout: 2_000,
        env: {
          ...process.env,
          GITHUB_EVENT_NAME: 'pull_request',
          RELEASE_MODE: '',
          GITHUB_STEP_SUMMARY: summary,
          CHECK_RESULTS: JSON.stringify({ test: { result }, build: { result: 'skipped' } }),
        },
      });
      assert.equal(run.status, 0, run.stderr);
      assert.equal(fs.readFileSync(summary, 'utf8'), `### Pipeline job outcomes\n\n- test: ${result}\n- build: skipped\n`);
      const expected = result === 'success' || result === 'skipped'
        ? 'Pull request validation does not publish releases.'
        : 'A prerequisite did not pass.';
      assert.ok(run.stdout.includes(expected), run.stdout);
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('requested publication requires finalization or a successful tagged receipt', { timeout: 20_000 }, () => {
  const command = release.jobs['pipeline-summary'].steps[0].run;
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'router-release-outcome-'));
  try {
    const cases = [
      ['push', '', true, 'skipped', 'skipped', 1],
      ['push', '', true, 'failure', 'skipped', 1],
      ['push', '', true, 'success', 'skipped', 0],
      ['push', '', false, 'skipped', 'skipped', 0],
      ['workflow_dispatch', 'instant', false, 'skipped', 'skipped', 1],
      ['workflow_dispatch', 'recover', true, 'skipped', 'skipped', 1],
      ['workflow_dispatch', 'recover', true, 'success', 'skipped', 0],
      ['workflow_dispatch', 'publish', false, 'skipped', 'skipped', 1],
      ['workflow_dispatch', 'publish', false, 'skipped', 'success', 0],
      ['workflow_dispatch', 'retry-registries', false, 'skipped', 'skipped', 1],
      ['workflow_dispatch', 'retry-registries', false, 'skipped', 'success', 0],
      ['workflow_dispatch', 'changelog-pr', false, 'skipped', 'skipped', 0],
      ['schedule', '', false, 'skipped', 'skipped', 0],
    ];
    for (const [index, [event, mode, selected, confirmation, finalization, status]] of cases.entries()) {
      const summary = path.join(directory, String(index));
      const run = spawnSync('bash', ['-eo', 'pipefail', '-c', command], {
        encoding: 'utf8',
        timeout: 2_000,
        env: {
          ...process.env,
          GITHUB_EVENT_NAME: event,
          GITHUB_STEP_SUMMARY: summary,
          RELEASE_MODE: mode,
          CHECK_RESULTS: JSON.stringify({
            'auto-release': { result: 'success', outputs: { 'should-release': String(selected) } },
            'dispatch-tagged-release': { result: selected ? 'success' : 'skipped' },
            'confirm-tagged-release': { result: confirmation },
            'finalize-release': { result: finalization },
            'publish-dockerhub': { result: 'failure', outputs: { status: 'failed' } },
          }),
        },
      });
      assert.equal(run.status, status, `${event}:${mode}: ${run.stdout}${run.stderr}`);
      const text = fs.readFileSync(summary, 'utf8');
      assert.equal(text.includes('Docker Hub mirror: failed'), finalization === 'success');
      if (status === 1) assert.match(text, /Publication incomplete .*registry preflight/);
      else if ([confirmation, finalization].includes('success')) assert.match(text, /Stable publication verified/);
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('a skipped npm or PyPI job blocks stable publication', { timeout: 10_000 }, () => {
  const { jobs } = release;
  const finalization = jobs['finalize-release'];
  const summaryJob = jobs['pipeline-summary'];
  // Both publisher results must be required after the tagged/retry alternatives.
  assert.match(finalization.if, /\) && needs\.publish-npm\.result == 'success' && needs\.publish-python\.result == 'success'\)\)\)$/);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'router-release-publishers-'));
  try {
    for (const publisher of ['publish-npm', 'publish-python']) {
      assert.ok(finalization.needs.includes(publisher));
      assert.ok(summaryJob.needs.includes(publisher));
      const summary = path.join(directory, publisher);
      const checks = Object.fromEntries(summaryJob.needs.map(id => [id, { result: 'success' }]));
      checks[publisher].result = 'skipped';
      checks['finalize-release'].result = 'skipped';
      const run = spawnSync('bash', ['-eo', 'pipefail', '-c', summaryJob.steps[0].run], {
        encoding: 'utf8',
        timeout: 2_000,
        env: {
          ...process.env,
          GITHUB_EVENT_NAME: 'workflow_dispatch',
          GITHUB_STEP_SUMMARY: summary,
          RELEASE_MODE: 'publish',
          CHECK_RESULTS: JSON.stringify(checks),
        },
      });
      assert.equal(run.status, 1, `${publisher}: ${run.stdout}${run.stderr}`);
      const report = fs.readFileSync(summary, 'utf8');
      assert.ok(report.includes(`- ${publisher}: skipped`));
      assert.ok(report.includes('Publication incomplete (finalize-release: skipped)'));
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

function receiptFixture() {
  const repository = 'link-assistant/router';
  const version = '1.31.0';
  const sha = 'a'.repeat(40);
  const runId = '123';
  const run = {
    id: 123, head_sha: sha, head_branch: `v${version}`, event: 'workflow_dispatch',
    path: '.github/workflows/release.yml', status: 'completed', conclusion: 'success',
  };
  const job = {
    name: 'Publish complete stable release', run_id: 123, head_sha: sha,
    status: 'completed', conclusion: 'success',
  };
  const page = { tag_name: `v${version}`, draft: false, prerelease: false };
  const crate = { version: { crate: 'link-assistant-router', num: version, yanked: false } };
  const calls = [];
  const reports = [];
  const endpoints = {
    run: `repos/${repository}/actions/runs/${runId}`,
    jobs: `repos/${repository}/actions/runs/${runId}/jobs?filter=latest&per_page=100&page=`,
    page: `repos/${repository}/releases/tags/v${version}`,
  };
  const evidence = { run, jobs: [job], page, crate };
  return {
    evidence, endpoints, calls, reports,
    inputs: {
      repository, version, sha, runId,
      readGitHub: async endpoint => {
        calls.push(endpoint);
        if (endpoint === endpoints.run) return evidence.run;
        if (endpoint.startsWith(endpoints.jobs)) return { jobs: evidence.jobs };
        assert.equal(endpoint, endpoints.page);
        return evidence.page;
      },
      readCrate: async exactVersion => {
        calls.push(exactVersion);
        return evidence.crate;
      },
      report: line => reports.push(line),
      wait: () => assert.fail('Unexpected polling delay'),
    },
  };
}

test('tagged receipt waits for the exact run and verifies the stable page and public crate', { timeout: 5_000 }, async () => {
  const { inputs, evidence, endpoints, calls } = receiptFixture();
  const readGitHub = inputs.readGitHub;
  inputs.readGitHub = async endpoint => {
    if (endpoint === `${endpoints.jobs}1`) {
      calls.push(endpoint);
      return { jobs: Array(100).fill({ name: 'Other job', run_id: 123, head_sha: inputs.sha }) };
    }
    return readGitHub(endpoint);
  };
  evidence.run.status = 'waiting';
  inputs.wait = async () => { evidence.run.status = 'completed'; };
  await confirmTaggedRelease(inputs);
  assert.deepEqual(calls, [
    endpoints.run, endpoints.run, `${endpoints.jobs}1`, `${endpoints.jobs}2`, endpoints.page, '1.31.0',
  ]);
});

test('tagged receipt rejects a dispatch-only success, a staged page and unavailable crates', { timeout: 5_000 }, async () => {
  const cases = [
    [({ run }) => { run.head_sha = 'b'.repeat(40); }, /does not identify a release.yml run/],
    [({ run }) => { run.head_branch = 'main'; }, /does not identify a release.yml run/],
    [({ run }) => { run.conclusion = 'cancelled'; }, /concluded cancelled/],
    [({ jobs }) => { jobs[0].conclusion = 'skipped'; }, /no successful stable finalization/],
    [({ jobs }) => { jobs[0].run_id = 321; }, /no successful stable finalization/],
    [({ jobs }) => { jobs.push(jobs[0]); }, /no successful stable finalization/],
    [({ page }) => { page.prerelease = true; }, /no stable release/],
    [({ page }) => { page.draft = true; }, /no stable release/],
    [evidence => { evidence.crate = {}; }, /no public, non-yanked/],
    [({ crate }) => { crate.version.crate = 'another-crate'; }, /no public, non-yanked/],
    [({ crate }) => { crate.version.num = '1.30.0'; }, /no public, non-yanked/],
    [({ crate }) => { crate.version.yanked = true; }, /no public, non-yanked/],
  ];
  for (const [change, error] of cases) {
    const { inputs, evidence } = receiptFixture();
    change(evidence);
    await assert.rejects(confirmTaggedRelease(inputs), error);
  }
});

test('main confirms stable publication while the separate Docker Hub mirror is queued', { timeout: 5_000 }, async () => {
  const { inputs, evidence, endpoints, calls } = receiptFixture();
  evidence.run.status = 'queued';
  evidence.run.conclusion = null;
  const pending = { ...evidence.jobs[0], status: 'queued', conclusion: null };
  const mirror = { ...pending, name: 'Mirror stable release to Docker Hub / mirror' };
  evidence.jobs.push(
    mirror,
    { ...pending, name: 'Report pipeline outcome and prerequisites' },
  );
  const expected = [endpoints.run, `${endpoints.jobs}1`, endpoints.page, '1.31.0'];
  for (const [runStatus, mirrorStatus, conclusion] of [
    ['queued', 'queued', null],
    ['in_progress', 'in_progress', null],
    ['queued', 'completed', 'success'],
    ['queued', 'completed', 'failure'],
  ]) {
    evidence.run.status = runStatus;
    mirror.status = mirrorStatus;
    mirror.conclusion = conclusion;
    calls.length = 0;
    await confirmTaggedRelease(inputs);
    assert.deepEqual(calls, expected);
  }

  evidence.jobs.push({ ...pending, name: 'Dependency Audit' });
  inputs.wait = async () => {
    evidence.run.status = 'completed';
    evidence.run.conclusion = 'failure';
  };
  await assert.rejects(confirmTaggedRelease(inputs), /concluded failure/);
});

test('tagged receipt names failed prerequisites and bounds the wait', { timeout: 5_000 }, async () => {
  const failed = receiptFixture();
  failed.evidence.run.conclusion = 'failure';
  failed.evidence.jobs.push({
    run_id: 123, head_sha: failed.inputs.sha, name: 'Registry preflight', conclusion: 'failure',
    steps: [{ name: 'Check publish credentials', conclusion: 'failure' }],
  });
  await assert.rejects(confirmTaggedRelease(failed.inputs), /concluded failure/);
  assert.deepEqual(failed.reports, ['- Registry preflight (failure) — Check publish credentials']);

  const queued = receiptFixture();
  queued.evidence.run.status = 'queued';
  queued.evidence.jobs = [];
  let time = 0;
  queued.inputs.now = () => time;
  queued.inputs.wait = async delay => { time += delay; };
  await assert.rejects(confirmTaggedRelease(queued.inputs), /Timed out.*\(queued\)/);
});
