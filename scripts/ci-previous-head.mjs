import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const REQUIRED_CODE_JOBS = Object.freeze([
  'JavaScript first (same commit) / lint',
  'JavaScript first (same commit) / node-tests',
  'JavaScript first (same commit) / bun-tests',
  'JavaScript first (same commit) / typescript',
  'JavaScript first (same commit) / JavaScript fully green',
  'Lint and Format Check', 'Test (ubuntu-24.04)', 'Test Coverage', 'Build Package',
]);
const legacyPlatformTestJobs = ['Test (macos-26)', 'Test (windows-latest)'];

export function requiredCodeJobNames(jobs) {
  const linuxTests = jobs.filter(job => job.name === 'Test (ubuntu-24.04)');
  const steps = linuxTests[0]?.steps ?? [];
  const receipts = steps.filter(step => step.name === 'Record Linux-only CI test policy');
  // Use the effective policy proven by that run. Older runs still owe the
  // native checks that their own workflow scheduled.
  const linuxOnly = linuxTests.length === 1 && receipts.length === 1 &&
    receipts[0].conclusion === 'success' && !jobs.some(job => legacyPlatformTestJobs.includes(job.name));
  return linuxOnly ? REQUIRED_CODE_JOBS : [...REQUIRED_CODE_JOBS, ...legacyPlatformTestJobs];
}

export function completeCodeJobs(jobs) {
  return Array.isArray(jobs) && requiredCodeJobNames(jobs).every(name => {
    const matches = jobs.filter(job => job.name === name);
    return matches.length === 1 && matches[0].status === 'completed' && matches[0].conclusion === 'success';
  });
}

// A successful workflow can have skipped every code job. Require actual job
// evidence for the exact prior head, PR and base before using a smaller delta.
export function previousCodeChecksPassed(env, sha, run = execFileSync) {
  const repository = env.GITHUB_REPOSITORY;
  const event = env.GITHUB_EVENT_NAME;
  if (!/^[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w.-]*$/.test(repository ?? '') || !/^[a-f0-9]{40}$/.test(sha ?? '')) return false;
  if (!['push', 'pull_request'].includes(event)) return false;
  const read = endpoint => JSON.parse(run('gh', ['api', endpoint, '--paginate', '--slurp'], {
    encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  }));
  try {
    const pages = read(`repos/${repository}/actions/workflows/release.yml/runs?head_sha=${sha}&event=${event}&per_page=100`);
    if (!Array.isArray(pages) || pages.some(page => !Array.isArray(page.workflow_runs))) return false;
    const runs = pages.flatMap(page => page.workflow_runs).filter(candidate => {
      if (candidate.head_sha !== sha || candidate.event !== event) return false;
      if (event === 'push') return candidate.head_branch === env.GITHUB_REF_NAME;
      return /^\d+$/.test(env.GITHUB_PR_NUMBER ?? '') && /^[a-f0-9]{40}$/.test(env.GITHUB_BASE_SHA ?? '') &&
        candidate.pull_requests?.some(pr => String(pr.number) === env.GITHUB_PR_NUMBER && pr.base?.sha === env.GITHUB_BASE_SHA);
    }).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    // Only the latest qualifying run is evidence, never a partial rerun or
    // an older attempt that the latest attempt has invalidated.
    const candidate = runs[0];
    if (candidate?.status !== 'completed' || candidate.conclusion !== 'success' ||
        !Number.isSafeInteger(candidate.id) || !Number.isSafeInteger(candidate.run_attempt)) return false;
    const jobPages = read(`repos/${repository}/actions/runs/${candidate.id}/attempts/${candidate.run_attempt}/jobs?per_page=100`);
    if (!Array.isArray(jobPages) || jobPages.some(page => !Array.isArray(page.jobs))) return false;
    return completeCodeJobs(jobPages.flatMap(page => page.jobs));
  } catch {
    // API failures are uncertainty, so retain the cumulative code checks.
    return false;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const passed = previousCodeChecksPassed(process.env, process.argv[2]);
  console.log(passed ? 'Previous head has complete successful code-check evidence' :
    'Complete previous-head evidence unavailable; retain cumulative code checks');
  process.exitCode = passed ? 0 : 1;
}
