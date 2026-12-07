import assert from 'node:assert/strict';
import test from 'node:test';
import { readDeliveryRuns } from '../../scripts/release-run-receipts.mjs';

const sha = '1'.repeat(40);
const push = {
  id: 8, run_attempt: 1, head_sha: sha, head_branch: 'main', path: '.github/workflows/release.yml',
  event: 'push', status: 'completed', conclusion: 'success',
};
const jobNames = [
  'scope / Select checks from the event diff',
  'JavaScript first (same commit) / lint',
  'JavaScript first (same commit) / node-tests',
  'JavaScript first (same commit) / bun-tests',
  'JavaScript first (same commit) / typescript',
  'JavaScript first (same commit) / JavaScript fully green',
  'Tunnel Image Smoke Test',
  'Detect Changes',
  'Dependency Audit',
  'Lint and Format Check',
  'Test (ubuntu-24.04)',
  'Test (macos-26)',
  'Test (windows-latest)',
  'Test Coverage',
  'Build Package',
  'Auto Release',
];
const job = (name, overrides) => ({
  name, run_id: 8, run_attempt: 1, head_sha: sha, status: 'completed', conclusion: 'success', ...overrides,
});
const jobs = jobNames.map(name => job(name));

function sources(runs, results) {
  return endpoint => {
    if (endpoint.includes('/workflows/release.yml/runs?')) {
      assert.match(endpoint, new RegExp(`head_sha=${sha}&branch=main`));
      return [{ workflow_runs: runs }];
    }
    assert.match(endpoint, /\/runs\/8\/jobs\?filter=all&per_page=100$/);
    return [{ jobs: results.slice(0, 5) }, { jobs: results.slice(5) }];
  };
}

test('only exact main push or dispatch runs can supply a release receipt', () => {
  const api = sources([
    push, { ...push, event: 'schedule' }, { ...push, event: 'pull_request' },
    { ...push, head_branch: 'topic' }, { ...push, head_sha: '2'.repeat(40) },
    { ...push, path: '.github/workflows/other.yml' },
  ], jobs);
  const [receipt, ...foreign] = readDeliveryRuns(api, 'example/router', sha);
  assert.deepEqual(foreign, []);
  assert.equal(receipt.validation_complete, true);
});

test('a green run with skipped native tests or a skipped release decision is incomplete', () => {
  const incomplete = jobs.map(record => ['Test (macos-26)', 'Auto Release'].includes(record.name)
    ? { ...record, conclusion: 'skipped' }
    : record);
  const [receipt] = readDeliveryRuns(sources([push], incomplete), 'example/router', sha);
  assert.equal(receipt.validation_complete, false);
  assert.deepEqual(receipt.without_successful_jobs, ['Test (macos-26)', 'Auto Release or Instant Release']);
});

test('a complete Linux-only receipt binds the successful policy step to the verified run', () => {
  const receiptStep = { name: 'Record Linux-only CI test policy', conclusion: 'success' };
  const others = jobs.filter(record => !['Test (ubuntu-24.04)', 'Test (macos-26)', 'Test (windows-latest)'].includes(record.name));
  const verify = overrides => {
    const linux = job('Test (ubuntu-24.04)', { steps: [receiptStep], ...overrides });
    const [receipt] = readDeliveryRuns(sources([push], [...others, linux]), 'example/router', sha);
    return receipt.validation_complete;
  };
  assert.equal(verify({}), true);
  for (const overrides of [
    { conclusion: 'skipped' }, { steps: [] }, { steps: [receiptStep, receiptStep] },
    { steps: [{ ...receiptStep, conclusion: 'cancelled' }] },
    { head_sha: '2'.repeat(40) }, { run_attempt: 2 },
  ]) assert.equal(verify(overrides), false);
});

test('recovery allows a partial rerun to reuse only successful jobs for the same SHA and run', () => {
  const dispatch = { ...push, event: 'workflow_dispatch', run_attempt: 2 };
  const first = jobs.filter(record => record.name !== 'Detect Changes').map(record =>
    record.name === 'Auto Release' ? { ...record, conclusion: 'failure' } : record);
  const [receipt] = readDeliveryRuns(sources([dispatch], [
    ...first,
    job('Auto Release', { run_attempt: 2 }),
    job('Test (macos-26)', { run_attempt: 3, conclusion: 'failure' }),
    job('Test Coverage', { run_attempt: 2, run_id: 99, conclusion: 'failure' }),
    job('Build Package', { run_attempt: 2, head_sha: '2'.repeat(40), conclusion: 'failure' }),
  ]), 'example/router', sha);
  assert.equal(receipt.validation_complete, true);
  assert.deepEqual(receipt.failed_jobs, []);
});

test('a red release receipt names the credential step and job URL', () => {
  const step = 'Require macOS lifecycle credentials before release';
  const failure = job('Auto Release', {
    conclusion: 'failure', html_url: 'https://github.com/example/router/actions/runs/8/job/44',
    steps: [{ name: step, conclusion: 'failure' }, { name: 'Write version', conclusion: 'skipped' }],
  });
  const run = { ...push, conclusion: 'failure' };
  const [receipt] = readDeliveryRuns(sources([run], [...jobs.slice(0, -1), failure]), 'example/router', sha);
  assert.equal(receipt.validation_complete, false);
  assert.deepEqual(receipt.failed_jobs, [{
    name: 'Auto Release', conclusion: 'failure', url: failure.html_url, steps: [step],
  }]);
});

test('unknown or ambiguous job evidence cannot satisfy a receipt', () => {
  assert.throws(() => readDeliveryRuns(() => [{ workflow_runs: null }], 'example/router', sha), /Invalid GitHub/);
  const [receipt] = readDeliveryRuns(sources([push], [...jobs, job('Build Package')]), 'example/router', sha);
  assert.deepEqual(receipt.without_successful_jobs, ['Build Package']);
  assert.equal(receipt.validation_complete, false);
});
