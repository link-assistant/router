import assert from 'node:assert/strict';
import test from 'node:test';
import { reportSchedule } from '../../scripts/report-scheduled-workflow.mjs';

function fixture() {
  const items = [{
    number: 10,
    state: 'open',
    body: '<!-- router-schedule: delivery.yml -->\nA human-authored issue',
    user: { login: 'contributor' },
  }];
  const calls = [];
  const request = async (method, endpoint, body) => {
    calls.push({ method, endpoint, body });
    if (method === 'GET') return items;
    if (method === 'POST') {
      const created = { number: 11, state: 'open', user: { login: 'github-actions[bot]' }, ...body };
      items.push(created);
      return created;
    }
    Object.assign(items.find(item => endpoint === `/issues/${item.number}`), body);
  };
  return { items, calls, request };
}

const statuses = (javascript, checker, observation = checker === 'success' ? 'delivered' : '') => ({
  javascript: { result: javascript },
  delivery: { result: checker, outputs: { observation } },
});
const pass = statuses('success', 'success');
const fail = statuses('success', 'failure');
function observe(request, runNumber, results, attempt = 1) {
  return reportSchedule({
    workflow: 'delivery.yml',
    name: 'Merged Source Delivery',
    branch: 'main',
    runUrl: `https://github.com/example/router/actions/runs/${runNumber}`,
    runNumber, attempt, results, request,
  });
}

test('opens immediately on a gate failure, updates once per run, closes and reopens the same issue', async () => {
  const { items, calls, request } = fixture();
  await observe(request, 1, pass);
  assert.equal(items.length, 1);
  await observe(request, 2, statuses('failure', 'skipped'));
  assert.equal(items.length, 2);
  assert.match(items[1].body, /javascript.*failure/);
  assert.match(items[1].body, /delivery.*skipped/);
  await observe(request, 3, fail);
  await observe(request, 3, fail);
  assert.equal(calls.filter(call => call.method === 'PATCH').length, 1);
  await observe(request, 3, pass, 2);
  assert.equal(items[1].state, 'closed');
  assert.equal(items[1].state_reason, 'completed');
  await observe(request, 4, fail);
  assert.equal(items[1].state, 'open');
  assert.equal(calls.filter(call => call.method === 'POST').length, 1);
  assert.equal(items[0].body, '<!-- router-schedule: delivery.yml -->\nA human-authored issue');
});

test('a rerun cannot reopen an issue after a newer successful schedule', async () => {
  const { items, calls, request } = fixture();
  await observe(request, 2, fail);
  await observe(request, 3, pass);
  await observe(request, 5, pass);
  const updates = calls.filter(call => call.method === 'PATCH').length;
  await observe(request, 4, fail, 3);
  assert.equal(calls.filter(call => call.method === 'PATCH').length, updates);
  assert.equal(items[1].state, 'closed');
  assert.match(items[1].body, /run: 5\.1/);
});

test('a historical rerun cannot open the first incident after a newer schedule passed', async () => {
  const { items, calls, request } = fixture();
  const api = (method, endpoint, body) => {
    if (endpoint.startsWith('/actions/workflows/')) {
      assert.match(endpoint, /branch=main&event=schedule&status=success/);
      return { workflow_runs: [{ run_number: 5, run_attempt: 1, id: 50 }] };
    }
    if (endpoint === '/actions/runs/50/attempts/1/jobs?per_page=100') {
      return { jobs: [{ name: 'delivery', conclusion: 'success', steps: [
        { name: 'Confirm verified delivery', conclusion: 'success' },
      ] }] };
    }
    return request(method, endpoint, body);
  };
  await observe(api, 4, fail, 2);
  assert.equal(items.length, 1);
  await observe(api, 5, fail, 2);
  assert.equal(calls.filter(call => call.method === 'POST').length, 1);
});

test('a pending schedule neither opens nor closes an incident and can be followed by verified recovery', async () => {
  const { items, calls, request } = fixture();
  const pending = statuses('success', 'success', 'pending');
  await observe(request, 1, pending);
  assert.equal(calls.length, 0);
  await observe(request, 2, fail);
  const incident = { ...items[1] };
  await observe(request, 3, pending);
  assert.deepEqual(items[1], incident);
  await observe(request, 4, pass);
  assert.equal(items[1].state, 'closed');
  assert.match(items[1].body, /run: 4\.1/);
});

test('a pending run does not suppress the first incident from an older rerun', async () => {
  const { calls, request } = fixture();
  const api = (method, endpoint, body) => {
    if (endpoint.startsWith('/actions/workflows/')) {
      return { workflow_runs: [{ run_number: 5, run_attempt: 1, id: 50 }] };
    }
    if (endpoint === '/actions/runs/50/attempts/1/jobs?per_page=100') {
      return { jobs: [{ name: 'delivery', conclusion: 'success', steps: [
        { name: 'Observe exact merged source delivery', conclusion: 'success' },
        { name: 'Confirm verified delivery', conclusion: 'skipped' },
      ] }] };
    }
    return request(method, endpoint, body);
  };
  await observe(api, 4, fail, 2);
  assert.equal(calls.filter(call => call.method === 'POST').length, 1);
});

test('job failure and missing verification are both actionable even when the verifier step ran', async () => {
  const { items, request } = fixture();
  await observe(request, 1, statuses('success', 'failure', 'pending'));
  assert.equal(items[1].state, 'open');
  await observe(request, 2, statuses('success', 'success', ''));
  assert.match(items[1].body, /did not supply a verified delivery receipt/);
  assert.equal(items[1].state, 'open');
});

test('finds a closed tracking issue on subsequent pages', async () => {
  const old = {
    number: 32, state: 'closed', user: { login: 'github-actions[bot]' },
    body: '<!-- router-schedule: delivery.yml -->\n<!-- run: 2.1 -->',
  };
  const calls = [];
  await observe(async (method, endpoint, body) => {
    calls.push({ method, endpoint, body });
    if (method === 'GET') return endpoint.endsWith('&page=1') ? Array.from({ length: 100 }, () => ({})) : [old];
    return old;
  }, 3, fail);
  assert.deepEqual(calls.map(({ method }) => method), ['GET', 'GET', 'PATCH']);
  assert.equal(calls.at(-1).endpoint, '/issues/32');
  assert.equal(calls.at(-1).body.state, 'open');
});

test('surfaces API failures instead of losing the result silently', async () => {
  await assert.rejects(observe(async () => { throw new Error('API outage'); }, 3, fail), /API outage/);
});
