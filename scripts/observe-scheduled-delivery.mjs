import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { githubReleaseApi, readReleaseCreationRun, readTaggedDeliveryRuns } from './release-run-receipts.mjs';

const activeStatuses = new Set(['queued', 'requested', 'waiting', 'pending', 'in_progress']);
const maximumPendingAge = 3 * 60 * 60 * 1000;
const failed = { state: 'failed' };

export function isActiveRun(run, sha, now = Date.now()) {
  const started = Date.parse(run.run_started_at ?? run.created_at);
  return run.head_sha === sha && activeStatuses.has(run.status) && run.conclusion === null &&
    started <= now && now - started < maximumPendingAge;
}

export function releaseCommitParent(description, version) {
  const [parent, author, subject] = description.trimEnd().split('\n');
  if (/^[0-9a-f]{40}$/.test(parent) && author === 'github-actions[bot]@users.noreply.github.com' &&
      subject === `chore: release v${version}`) return parent;
}

export function observeDelivery({ status, report, source, now, taggedRuns = () => [], activeCreation = () => undefined }) {
  if (report?.schema !== 'link-assistant-router/delivery/v1' || report.source_revision !== source) return failed;
  const stable = report.release_contains_source === true && report.release_stable === true;
  if (status === 0 && stable && report.state === 'delivered' && report.artifacts_verified === true) {
    return { state: 'delivered' };
  }
  if (status !== 1 || stable || report.workflow_state !== 'active' || report.artifacts_verified !== false || !Array.isArray(report.runs) ||
      !['merged', 'validated-candidate', 'partial-publication'].includes(report.state)) return failed;

  if (report.release_contains_source === true && report.state === 'partial-publication') {
    const [tagged] = taggedRuns(report.version, report.release_revision);
    if (tagged) {
      return isActiveRun(tagged, report.release_revision, now) ? { state: 'pending', run: tagged } : failed;
    }
    // The automatic version push does not start a main workflow at the new
    // SHA. Before the explicit tag dispatch, only its creator can prove work.
    if (report.runs.length === 0 && report.release_revision === source) {
      const creation = activeCreation(report.version, source);
      if (creation && isActiveRun(creation.run, creation.parent, now)) return { state: 'pending', run: creation.run };
    }
  }
  const [main] = report.runs;
  return main && isActiveRun(main, source, now) ? { state: 'pending', run: main } : failed;
}

function main(env, status) {
  const report = JSON.parse(readFileSync('target/verification/delivery.json', 'utf8'));
  const result = observeDelivery({
    status, report, source: env.GITHUB_SHA,
    taggedRuns: (version, revision) => readTaggedDeliveryRuns(githubReleaseApi, env.GITHUB_REPOSITORY, version, revision),
    activeCreation: (version, revision) => {
      const description = execFileSync('git', ['show', '-s', '--format=%P%n%ae%n%s', revision], { encoding: 'utf8' });
      const parent = releaseCommitParent(description, version);
      const run = parent && readReleaseCreationRun(githubReleaseApi, env.GITHUB_REPOSITORY, parent);
      if (run) return { parent, run };
    },
  });
  if (result.state === 'failed') {
    console.error('Scheduled delivery could neither verify the release nor establish active publication. See the delivery report.');
    process.exitCode = status || 1;
    return;
  }
  appendFileSync(env.GITHUB_OUTPUT, `observation=${result.state}\n`);
  if (result.state === 'pending') {
    const message = `Delivery pending for ${report.source_revision}. Release run #${result.run.id} is ${result.run.status}. The next schedule will check again.`;
    console.log(message);
    appendFileSync(env.GITHUB_STEP_SUMMARY, `${message} [Release run](${result.run.url}).\n\n`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.env, Number(process.argv[2]));
}
