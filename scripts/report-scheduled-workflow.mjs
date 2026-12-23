import path from 'node:path';
import { stableVersionTag } from './select-stable-release.mjs';
import { fileURLToPath } from 'node:url';

const bot = 'github-actions[bot]';
const workflowPaths = new Set(['delivery.yml', 'verify-releases.yml', 'fuzz.yml']);
const observationPolicies = {
  'delivery.yml': {
    jobId: 'delivery', jobName: 'delivery', verified: 'delivered',
    proof: 'Confirm verified delivery', legacyProof: 'Verify exact merged source and complete delivery',
    missing: 'The delivery job did not supply a verified delivery receipt.',
    pending: 'Delivery is pending. The next schedule will check again.',
    footer: 'GitHub Actions updates this issue after a failed or verified delivery observation.',
  },
  'verify-releases.yml': {
    jobId: 'verify-github-releases', jobName: 'Every Tag Has a GitHub Release', verified: 'verified',
    proof: 'Confirm verified GitHub releases', legacyProof: 'Verify GitHub Releases',
    missing: 'The GitHub release job did not supply a verified release inventory.',
    pending: 'Release publication is pending. The next schedule will check again.',
    footer: 'GitHub Actions updates this issue after a failed or verified release observation.',
  },
};

async function newerHealthyRun({ workflow, branch, runNumber, request }) {
  const policy = observationPolicies[workflow];
  const perPage = policy ? 20 : 1;
  for (let page = 1; ; page += 1) {
    const query = new URLSearchParams({ branch, event: 'schedule', status: 'success', per_page: perPage, page });
    const { workflow_runs: runs } = await request('GET', `/actions/workflows/${workflow}/runs?${query}`);
    for (const run of runs) {
      if (run.run_number <= runNumber) return false;
      if (!policy) return true;
      const { jobs } = await request('GET', `/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`);
      // Pending schedules also conclude successfully. Only an explicit proof
      // step, or a successful verifier from before that step existed, counts.
      const steps = jobs.find(job => job.name === policy.jobName && job.conclusion === 'success')?.steps ?? [];
      const proof = steps.find(step => step.name === policy.proof);
      if (proof ? proof.conclusion === 'success' :
        steps.some(step => step.name === policy.legacyProof && step.conclusion === 'success')) return true;
    }
    if (runs.length < perPage) return false;
  }
}

// A cancelled job alone cannot distinguish a superseded run from a hosted
// capacity incident. Attribute only an explicit annotation on an unstarted job.
export async function unacquiredJobs(request, runId, attempt) {
  const ids = [];
  for (let page = 1; ; page++) {
    const { jobs } = await request('GET', `/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=100&page=${page}`);
    for (const job of jobs) {
      if (!Number.isSafeInteger(job.id) || !['cancelled', 'failure', 'timed_out'].includes(job.conclusion) ||
          job.runner_name || !Array.isArray(job.steps) || job.steps.length) continue;
      for (let index = 1; ; index++) {
        const notes = await request('GET', `/check-runs/${job.id}/annotations?per_page=100&page=${index}`);
        if (notes.some(note => note.annotation_level === 'failure' &&
            note.message === 'The job was not acquired by Runner of type hosted even after multiple attempts')) {
          ids.push(job.id);
          break;
        }
        if (notes.length < 100) break;
      }
    }
    if (jobs.length < 100) return ids;
  }
}

export async function reportSchedule({ workflow, name, branch, runUrl, runId, runNumber, attempt, results, request }) {
  if (!workflowPaths.has(workflow) || !Number.isSafeInteger(runNumber) || runNumber < 1 ||
      !Number.isSafeInteger(attempt) || attempt < 1 || !Object.keys(results).length) {
    throw new Error('Invalid scheduled workflow result');
  }
  const marker = `<!-- router-schedule: ${workflow} -->`;
  const jobsPassed = Object.values(results).every(({ result }) => result === 'success');
  const policy = observationPolicies[workflow];
  const observation = policy && results[policy.jobId]?.outputs?.observation;
  const tags = workflow === 'verify-releases.yml' && results[policy.jobId]?.outputs?.incomplete_tags;
  const incomplete = tags ? tags.split(',') : [];
  if (!incomplete.every(tag => stableVersionTag.test(tag))) throw new Error('Invalid incomplete release tags');
  const prerequisitesReported = results.javascript &&
    (workflow !== 'verify-releases.yml' || results['verify-release-provenance']);
  if (!incomplete.length && policy && jobsPassed && prerequisitesReported && observation === 'pending') {
    return policy.pending;
  }
  const healthy = !incomplete.length && jobsPassed && (!policy || Boolean(prerequisitesReported && observation === policy.verified));
  let unacquired = [];
  if (!jobsPassed && runId) {
    try {
      unacquired = await unacquiredJobs(request, runId, attempt);
    } catch {
      // Supplementary diagnostics must never prevent reporting the failure.
      console.warn('Could not read runner acquisition evidence for this attempt.');
    }
  }
  const body = [
    marker,
    `<!-- run: ${runNumber}.${attempt} -->`,
    '',
    `The latest observed scheduled run [${runNumber}, attempt ${attempt}](${runUrl}) ${healthy ? 'passed' : 'did not pass'}.`,
    '',
    ...Object.entries(results).map(([job, { result }]) => `- \`${job}\` — \`${result}\``),
    ...unacquired.map(id => `- [Job ${id}](${runUrl}/job/${id}) could not acquire a hosted runner. No steps ran. Retry the job when capacity returns.`),
    ...(incomplete.length ? [
      '',
      'Historical releases with missing uploads',
      ...incomplete.map(tag => `- [${tag}](${new URL(`../../releases/tag/${tag}`, runUrl)})`),
      '',
      'See the run summary for filenames and reconciliation results. For blocked versions, verify the original artifacts against the tagged source and provenance before restoring them. Keep tags unchanged.',
    ] : []),
    ...(policy && jobsPassed && !healthy && !incomplete.length ? ['', policy.missing] : []),
    '',
    policy?.footer ?? 'GitHub Actions updates this issue after each scheduled run.',
  ].join('\n');

  let issue;
  for (let page = 1; ; page += 1) {
    const issues = await request('GET', `/issues?creator=${encodeURIComponent(bot)}&state=all&per_page=100&page=${page}`);
    issue = issues.find(row => row.user?.login === bot && !row.pull_request && row.body?.startsWith(`${marker}\n`));
    if (issue || issues.length < 100) break;
  }

  if (!issue) {
    if (healthy) return 'No open incident';
    if (attempt > 1 && await newerHealthyRun({ workflow, branch, runNumber, request })) {
      return 'A newer scheduled run already passed';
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
    runId: env.GITHUB_RUN_ID,
    runNumber: Number(env.GITHUB_RUN_NUMBER),
    attempt: Number(env.GITHUB_RUN_ATTEMPT),
    results: JSON.parse(env.CHECK_RESULTS),
    request,
  }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(process.env);
}
