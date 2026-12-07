import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { requiredCodeJobNames } from './ci-previous-head.mjs';

const requiredJobs = [
  'scope / Select checks from the event diff',
  'Tunnel Image Smoke Test',
  'Dependency Audit',
];
const releaseDecisions = ['Auto Release', 'Instant Release'];
const unsuccessful = result => result !== 'success' && result !== 'skipped';
const releaseWorkflowPath = '.github/workflows/release.yml';

function readPages(api, endpoint, key) {
  const pages = api(endpoint);
  if (!Array.isArray(pages) || !pages.length || pages.some(page => !Array.isArray(page?.[key]))) {
    throw new Error(`Invalid GitHub ${key} response for ${endpoint}`);
  }
  return pages.flatMap(page => page[key]);
}

function successfulJob(jobs, name, sha) {
  const matches = jobs.filter(job => job.name === name);
  return matches.length === 1 && matches[0].head_sha === sha &&
    matches[0].status === 'completed' && matches[0].conclusion === 'success';
}

function latestJobs(jobs, run) {
  const byName = new Map();
  for (const job of jobs) {
    if (job.run_id !== run.id || job.head_sha !== run.head_sha || !Number.isSafeInteger(job.run_attempt) ||
        job.run_attempt < 1 || job.run_attempt > run.run_attempt) continue;
    const matches = byName.get(job.name);
    if (!matches || matches[0].run_attempt < job.run_attempt) byName.set(job.name, [job]);
    else if (matches[0].run_attempt === job.run_attempt) matches.push(job);
  }
  return [...byName.values()].flat();
}

function matchingRuns(api, repository, source, ref, events) {
  if (!/^[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w.-]*$/.test(repository) || !/^[0-9a-f]{40}$/.test(source)) {
    throw new Error('Expected a GitHub owner/repository and a full source SHA');
  }
  const endpoint = `repos/${repository}/actions/workflows/release.yml/runs?head_sha=${source}&branch=${ref}&per_page=100`;
  return readPages(api, endpoint, 'workflow_runs').filter(run =>
    run.head_sha === source && run.head_branch === ref && run.path === releaseWorkflowPath && events.includes(run.event))
    .sort((left, right) => right.id - left.id);
}

function runIdentity(run) {
  if (!Number.isSafeInteger(run.id) || run.id < 1 || !Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1) {
    throw new Error('Missing GitHub release run or attempt identity');
  }
  return {
    id: run.id, run_attempt: run.run_attempt, head_sha: run.head_sha,
    created_at: run.created_at, run_started_at: run.run_started_at,
    event: run.event, status: run.status, conclusion: run.conclusion, url: run.html_url,
  };
}

export function readTaggedDeliveryRuns(api, repository, version, revision) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Expected a stable release version');
  return matchingRuns(api, repository, revision, `v${version}`, ['workflow_dispatch']).map(runIdentity);
}

export function readReleaseCreationRun(api, repository, parent) {
  const [run] = matchingRuns(api, repository, parent, 'main', ['push', 'workflow_dispatch']);
  if (!run || run.status === 'completed') return;
  const receipt = runIdentity(run);
  const jobs = latestJobs(readPages(api, `repos/${repository}/actions/runs/${run.id}/jobs?filter=all&per_page=100`, 'jobs'), run);
  if (jobs.some(job => job.steps?.some(step => step.conclusion === 'success' && (
    job.name === 'Auto Release' && step.name === 'Collect changelog and bump version' ||
    job.name === 'Instant Release' && step.name === 'Version and commit'
  )))) return receipt;
}

export function readDeliveryRuns(api, repository, source) {
  const actions = `repos/${repository}/actions`;
  return matchingRuns(api, repository, source, 'main', ['push', 'workflow_dispatch']).map(run => {
    const receipt = {
      ...runIdentity(run),
      validation_complete: false, without_successful_jobs: [], failed_jobs: [],
    };
    if (run.status !== 'completed') return receipt;
    // Rerunning failed jobs carries successful siblings forward. Keep one
    // generation per job and never borrow records from a later run attempt.
    const jobs = latestJobs(readPages(api, `${actions}/runs/${run.id}/jobs?filter=all&per_page=100`, 'jobs'), run);
    const required = [...requiredCodeJobNames(jobs), ...requiredJobs];
    if (run.event === 'push') required.push('Detect Changes');
    receipt.without_successful_jobs = required.filter(name => !successfulJob(jobs, name, source));
    if (!releaseDecisions.some(name => successfulJob(jobs, name, source))) {
      receipt.without_successful_jobs.push('Auto Release or Instant Release');
    }
    receipt.validation_complete = run.conclusion === 'success' && !receipt.without_successful_jobs.length;
    receipt.failed_jobs = jobs.filter(job => job.head_sha === source && unsuccessful(job.conclusion)).map(job => ({
      name: job.name, conclusion: job.conclusion, url: job.html_url,
      steps: (job.steps ?? []).filter(step => unsuccessful(step.conclusion)).map(step => step.name),
    }));
    return receipt;
  });
}

export const githubReleaseApi = endpoint => JSON.parse(execFileSync('gh', ['api', '--paginate', '--slurp', endpoint], {
  encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 30_000,
}));

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.stdout.write(JSON.stringify(readDeliveryRuns(githubReleaseApi, process.argv[2] ?? '', process.argv[3] ?? '')));
  } catch (error) {
    console.error(`Cannot read delivery job receipts. ${error.message}`);
    process.exitCode = 1;
  }
}
