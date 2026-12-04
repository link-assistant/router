import test from 'node:test';
import assert from 'node:assert/strict';
import { checkWorkflowBudgets } from '../../scripts/check-workflow-budgets.mjs';

const workflows = job => ({ 'ci.yml': { jobs: { test: { 'runs-on': 'ubuntu-24.04', ...job } } } });
test('job budgets fail closed on missing, unbounded and stale exceptions', () => {
  for (const timeout of [undefined, 0, -1, 1.5, '30', '${{ inputs.timeout }}', 31, 240]) {
    assert.throws(() => checkWorkflowBudgets(workflows({ 'timeout-minutes': timeout }), {}));
  }
  checkWorkflowBudgets(workflows({ 'timeout-minutes': 30 }), {});
  const exception = { 'ci.yml/test': { minutes: 45, reason: 'Cold native cross-platform build' } };
  checkWorkflowBudgets(workflows({ 'timeout-minutes': 45 }), exception);
  assert.throws(() => checkWorkflowBudgets(workflows({ 'timeout-minutes': 46 }), exception), /capped/);
  assert.throws(() => checkWorkflowBudgets(workflows({ 'timeout-minutes': 30 }), exception), /stale/);
});

test('matrix deadlines inspect every member; reusable callers defer to the checked callee', () => {
  const job = { 'timeout-minutes': '${{ matrix.timeout-minutes }}', strategy: { matrix: {
    include: [{ os: 'linux', 'timeout-minutes': 30 }, { os: 'darwin', 'timeout-minutes': 90 }],
  } } };
  const exception = { 'ci.yml/test': { minutes: 90, reason: 'Cold Darwin artifact build' } };
  checkWorkflowBudgets(workflows(job), exception);
  job.strategy.matrix.include.push({ os: 'windows' });
  assert.throws(() => checkWorkflowBudgets(workflows(job), exception), /numeric/);
  checkWorkflowBudgets({ 'caller.yml': { jobs: { call: { uses: './.github/workflows/callee.yml' } } } }, {});
});
