import path from 'node:path';
import { fileURLToPath } from 'node:url';

const bot = 'github-actions[bot]';
const workflowPaths = new Set(['delivery.yml', 'verify-releases.yml', 'fuzz.yml']);

export async function reportSchedule({ workflow, name, branch, runUrl, runNumber, attempt, results, request }) {
  if (!workflowPaths.has(workflow) || !Number.isSafeInteger(runNumber) || runNumber < 1 ||
      !Number.isSafeInteger(attempt) || attempt < 1 || !Object.keys(results).length) {
    throw new Error('Invalid scheduled workflow result');
  }
  const marker = `<!-- router-schedule: ${workflow} -->`;
  const healthy = Object.values(results).every(({ result }) => result === 'success');
  const body = [
    marker,
    `<!-- run: ${runNumber}.${attempt} -->`,
    '',
    `The latest observed scheduled run [${runNumber}, attempt ${attempt}](${runUrl}) ${healthy ? 'passed' : 'did not pass'}.`,
    '',
    ...Object.entries(results).map(([job, { result }]) => `- \`${job}\` — \`${result}\``),
    '',
    'GitHub Actions updates this issue after each scheduled run.',
  ].join('\n');

  let issue;
  for (let page = 1; ; page += 1) {
    const issues = await request('GET', `/issues?creator=${encodeURIComponent(bot)}&state=all&per_page=100&page=${page}`);
    issue = issues.find(row => row.user?.login === bot && !row.pull_request && row.body?.startsWith(`${marker}\n`));
    if (issue || issues.length < 100) break;
  }

  if (!issue) {
    if (healthy) return 'No open incident';
    if (attempt > 1) {
      const query = new URLSearchParams({ branch, event: 'schedule', status: 'success', per_page: '1' });
      const { workflow_runs: runs } = await request('GET', `/actions/workflows/${workflow}/runs?${query}`);
      if (runs.some(run => run.run_number > runNumber)) return 'A newer scheduled run already passed';
    }
    const created = await request('POST', '/issues', { title: `Scheduled workflow failing: ${name}`, body });
    return `Opened #${created.number}`;
  }

  const previous = /^<!-- run: (\d+)\.(\d+) -->$/m.exec(issue.body);
  if (previous && (+previous[1] > runNumber || (+previous[1] === runNumber && +previous[2] >= attempt))) {
    return `#${issue.number} already reflects this run or a newer one`;
  }
  // Keep the last observed success even while closed so an older rerun
  // cannot reopen an incident after recovery.
  const state = healthy && issue.state === 'closed' ? {}
    : healthy ? { state: 'closed', state_reason: 'completed' } : { state: 'open' };
  await request('PATCH', `/issues/${issue.number}`, { body, ...state });
  return `${state.state === 'closed' ? 'Closed' : 'Updated'} #${issue.number}`;
}

async function main(env) {
  if (env.GITHUB_EVENT_NAME !== 'schedule') throw new Error('Expected a scheduled workflow run');
  const workflow = path.basename(env.GITHUB_WORKFLOW_REF.split('@')[0]);
  const api = `${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}`;
  const request = async (method, endpoint, body) => {
    const response = await fetch(`${api}${endpoint}`, {
      method,
      headers: {
        authorization: `Bearer ${env.GH_TOKEN}`,
        accept: 'application/vnd.github+json',
        'content-type': 'application/json',
        'x-github-api-version': '2022-11-28',
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`GitHub ${method} ${endpoint} returned HTTP ${response.status}`);
    return response.json();
  };
  console.log(await reportSchedule({
    workflow,
    name: env.GITHUB_WORKFLOW,
    branch: env.GITHUB_REF_NAME,
    runUrl: `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`,
    runNumber: Number(env.GITHUB_RUN_NUMBER),
    attempt: Number(env.GITHUB_RUN_ATTEMPT),
    results: JSON.parse(env.CHECK_RESULTS),
    request,
  }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(process.env);
}
