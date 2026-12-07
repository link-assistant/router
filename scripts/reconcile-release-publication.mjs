import { pathToFileURL } from 'node:url';
import { githubRecoveryApi, reportReleaseLine } from './release-recovery-api.mjs';
import { dockerMirrorMissing, inspectCorePublication, runGit } from './release-recovery-probes.mjs';
import {
  defects, installerFix, maximumAttempts, publicationCandidates, recoveryMode,
} from './release-recovery-state.mjs';
import { compareVersionTags, stableVersionTag } from './select-stable-release.mjs';

const workflow = '.github/workflows/release.yml';
const ledger = 'issues/865/comments';
const dockerImage = 'konard/link-assistant-router';
const runningGraceMs = 20 * 60_000;

class RecoveryExhausted extends Error {}

function parseAttempt(comment) {
  if (comment.user?.login !== 'github-actions[bot]') return null;
  const marker = /^<!-- router-publication (\{[^\n]+\}) -->/m.exec(comment.body ?? '');
  return marker ? JSON.parse(marker[1]) : null;
}

function sourceJobs(rows, taggedRun) {
  return rows.filter(job => job.run_id === taggedRun.id && job.head_sha === taggedRun.head_sha);
}

export async function reconcilePublications({
  service, repository, server, ownRun, exactRun,
  git = runGit, inspectCore = inspectCorePublication, inspectDocker = dockerMirrorMissing,
  report = reportReleaseLine, now = Date.now,
}) {
  const { api, pages, requireTag } = service;
  const ownLink = `${server}/${repository}/actions/runs/${ownRun}`;
  const runLink = id => `${server}/${repository}/actions/runs/${id}`;
  const tagLink = tag => `${server}/${repository}/releases/tag/${tag}`;
  const tags = new Set(git(['tag', '--merged', 'origin/main', '--list', 'v*']).split('\n'));
  let trigger;
  if (exactRun) {
    if (!/^[1-9]\d*$/.test(exactRun)) throw new Error('Invalid triggering release run ID');
    trigger = await api(`actions/runs/${exactRun}`);
    if (trigger?.path !== workflow || trigger.repository?.full_name !== repository ||
        trigger.event !== 'workflow_dispatch' || !stableVersionTag.test(trigger.head_branch) ||
        !tags.has(trigger.head_branch)) return;
    if (trigger.status !== 'completed') return;
  }

  const releaseRows = trigger && !Object.hasOwn(defects, trigger.head_branch)
    ? [await api(`releases/tags/${trigger.head_branch}`, { allowMissing: true })]
    : await pages('releases');
  const candidates = publicationCandidates(releaseRows, tags, trigger?.head_branch);
  if (!candidates.length) return;
  const receipts = (await pages(ledger)).map(parseAttempt).filter(Boolean);
  const runId = run => run?.id ?? null;
  const post = (body, method = 'POST', endpoint = ledger) => api(endpoint, { method, body: { body } });

  async function getTaggedRuns(tag, sha) {
    const rows = await pages(`actions/workflows/release.yml/runs?event=workflow_dispatch&branch=${tag}&head_sha=${sha}`, 'workflow_runs');
    return rows.filter(run => run.head_branch === tag && run.head_sha === sha && run.path === workflow &&
      run.event === 'workflow_dispatch' && run.repository?.full_name === repository)
      .sort((left, right) => right.id - left.id);
  }

  async function dispatch(file, ref, inputs) {
    const receipt = await api(`actions/workflows/${file}/dispatches`, {
      method: 'POST', body: { ref, inputs, return_run_details: true },
    });
    if (!Number.isSafeInteger(receipt?.workflow_run_id) || receipt.workflow_run_id < 1) {
      throw new Error(`${file} for ${ref} did not return a workflow run ID`);
    }
    return receipt.workflow_run_id;
  }

  function recordsFor(tag, sha, mode) {
    return receipts.filter(record => record.tag === tag && record.sha === sha && (mode
      ? record.mode === mode : ['publish', 'retry-registries', 'rerun', 'patch'].includes(record.mode)));
  }

  async function isPending(record) {
    if (record.id) {
      const current = await api(`actions/runs/${record.id}`, { allowMissing: true });
      if (current?.status !== 'completed' && current) return true;
      if (record.mode === 'rerun' && current?.run_attempt > record.sourceAttempt) return false;
      if (current && record.mode !== 'rerun') return false;
    }
    return now() - record.started < runningGraceMs;
  }

  async function tryRecovery(tag, sha, mode, description, taggedRun, action) {
    const records = recordsFor(tag, sha, mode === 'docker' ? 'docker' : undefined);
    // A rerun carries Github's own attempt counter. Repeated discovery does
    // not reset it or dispatch a fresh replacement run after exhaustion.
    const currentAttempt = mode === 'rerun' ? taggedRun.run_attempt - 1 : 0;
    const used = Math.max(records.length, currentAttempt);
    const previous = records.at(-1);
    if (previous && await isPending(previous)) {
      report(`Recovery for ${tag} is already pending${previous.id ? ` in [run ${previous.id}](${runLink(previous.id)})` : ''}.`);
      return;
    }
    if (used >= maximumAttempts || mode === 'exhausted') {
      const firstRun = runId(taggedRun) ?? previous?.id;
      const message = `${tag} at ${sha}: ${description}. Automatic attempts exhausted. ${firstRun ? `Run ${runLink(firstRun)}. ` : ''}Correct the named registry, artifact, or release workflow prerequisite. Source defects require the fix and a patch fragment on main.`;
      if (mode !== 'docker' && !receipts.some(record => record.mode === 'terminal' && record.tag === tag && record.sha === sha)) {
        await post(`<!-- router-publication ${JSON.stringify({ tag, sha, mode: 'terminal' })} -->\n${message}`);
      }
      throw new RecoveryExhausted(message);
    }

    await requireTag(tag, sha);
    const record = { tag, sha, mode, started: now(), sourceAttempt: taggedRun?.run_attempt };
    const message = `Recovery attempt ${used + 1}/${maximumAttempts} for [${tag}](${tagLink(tag)}) at \`${sha}\` — ${mode}. ${description}. [Selecting run](${ownLink})`;
    const body = () => `<!-- router-publication ${JSON.stringify(record)} -->\n${message}`;
    // Reserve durably before any publish/rerun mutation. An uncertain API
    // receipt consumes the attempt and gives any accepted dispatch time to appear.
    const comment = await post(body());
    report(message);
    const id = await action();
    record.id = id;
    await post(`${body()} · [Recovery run ${id}](${runLink(id)})`, 'PATCH', `issues/comments/${comment.id}`);
    report(`[Recovery run ${id}](${runLink(id)})`);
  }

  const stable = candidates.find(release => release.prerelease === false);
  let coreAction;
  const mirrors = [];
  const failures = [];
  let pendingCandidate;
  for (const listRow of candidates) {
    const tag = listRow.tag_name;
    const version = tag.slice(1);
    const sha = git(['rev-parse', `refs/tags/${tag}^{commit}`]);
    if (trigger && trigger.head_sha !== sha) throw new Error(`The triggering run audited ${trigger.head_sha}, but ${tag} resolves to ${sha}`);
    const scope = git(['ls-tree', '--name-only', sha, '--', workflow]);
    if (!scope) continue;
    const definition = git(['show', `${sha}:${workflow}`]);
    if (!/^\s+- publish\s*$/m.test(definition) || !/^  publish-integration-artifacts:\s*$/m.test(definition)) continue;
    const release = trigger && !Object.hasOwn(defects, tag) ? listRow :
      await api(`releases/tags/${tag}`, { allowMissing: true });
    if (release?.tag_name !== tag || release.draft !== false) continue;
    await requireTag(tag, sha);

    if (Object.hasOwn(defects, tag)) {
      if (defects[tag] !== sha) throw new Error(`Known irrecoverable tag ${tag} moved from ${defects[tag]} to ${sha}`);
      const fixOn = ref => git(['branch', '-r', '--contains', installerFix, '--list', ref]).length > 0;
      const successor = publicationCandidates(releaseRows, tags)
        .find(row => row.prerelease === false && compareVersionTags(row.tag_name, tag) > 0);
      if (successor) {
        const successorSha = git(['rev-parse', `refs/tags/${successor.tag_name}^{commit}`]);
        const ancestor = git(['merge-base', installerFix, successorSha]) === installerFix;
        const verified = ancestor && (await inspectCore(repository, successor, successor.tag_name.slice(1))).missing.length === 0;
        if (verified) {
          if (!String(release.body).includes(`<!-- router-superseded:${successor.tag_name} -->`)) {
            await requireTag(successor.tag_name, successorSha);
            const note = `<!-- router-superseded:${successor.tag_name} -->\n**Superseded by [${successor.tag_name}](${tagLink(successor.tag_name)})**. This immutable tag contains the macOS packaging installer defect fixed in \`${installerFix}\`.`;
            await api(`releases/${release.id}`, { method: 'PATCH', body: { body: `${note}\n\n${release.body ?? ''}` } });
            report(`Marked [${tag}](${tagLink(tag)}) superseded by ${successor.tag_name}.`);
          }
          continue;
        }
      }
      if (!coreAction && !pendingCandidate) {
        coreAction = async () => {
          const fragments = git(['ls-tree', '--name-only', 'origin/main:changelog.d']);
          if (!fixOn('origin/main') || !fragments.split('\n').some(name => /^\d{8}_\d{6}_.+\.md$/.test(name))) {
            throw new Error(`${tag}: macOS packaging needs installer fix ${installerFix} and a patch changelog fragment on main before tagged publication can be replaced.`);
          }
          await tryRecovery(tag, sha, 'patch', `Immutable macOS tool installer defect (fixed in ${installerFix})`, null,
            () => dispatch('release.yml', 'main', { release_mode: 'recover', bump_type: 'patch', automatic_patch: 'true' }));
        };
      }
      continue;
    }

    if ((coreAction || pendingCandidate) && release.prerelease !== false) continue;
    let candidate;
    try {
      candidate = await inspectCore(repository, release, version);
    } catch (error) {
      if (!coreAction && !pendingCandidate) throw error;
      failures.push(`${tag} at ${sha}: ${error.message}`);
      continue;
    }
    if (candidate.missing.length && !coreAction && !pendingCandidate) {
      const runs = await getTaggedRuns(tag, sha);
      const taggedRun = runs[0];
      if (trigger && taggedRun?.id !== trigger.id) continue;
      const jobs = taggedRun?.status === 'completed'
        ? sourceJobs(await pages(`actions/runs/${taggedRun.id}/jobs?filter=latest`, 'jobs'), taggedRun) : [];
      const active = await Promise.all(recordsFor(tag, sha).slice(-1).map(isPending));
      const mode = recoveryMode({ candidate, jobs, taggedRun, hasRegistryRun: active.includes(true), now: now() });
      const firstFailed = jobs.find(job => job.conclusion === 'failure' && job.name !== 'Report pipeline outcome and prerequisites');
      const step = firstFailed?.steps?.find(item => item.conclusion === 'failure');
      const failedPrerequisite = firstFailed ? `; first failed prerequisite: ${firstFailed.name}${step ? ` / ${step.name}` : ''}` : '';
      const description = `Missing ${candidate.missing.join(', ')}${failedPrerequisite}`;
      if (mode === 'pending') {
        pendingCandidate = tag;
        report(`Recovery for ${tag} is pending. ${description}.`);
        continue;
      }
      if (mode === 'exhausted' || recordsFor(tag, sha).length >= maximumAttempts) {
        try {
          await tryRecovery(tag, sha, 'exhausted', description, taggedRun);
        } catch (error) {
          if (!(error instanceof RecoveryExhausted)) throw error;
          failures.push(error.message);
        }
        continue;
      }
      coreAction = () => tryRecovery(tag, sha, mode, description, taggedRun, async () => {
        if (mode === 'rerun') {
          const current = await api(`actions/runs/${taggedRun.id}`);
          if (current.status !== 'completed' || current.run_attempt !== taggedRun.run_attempt) {
            throw new Error(`Tagged run ${taggedRun.id} changed during recovery selection`);
          }
          await api(`actions/runs/${taggedRun.id}/rerun-failed-jobs`, { method: 'POST' });
          return taggedRun.id;
        }
        if (mode === 'retry-registries') {
          return dispatch('release.yml', 'main', { release_mode: mode, release_version: version, source_run: String(taggedRun.id), bump_type: 'patch' });
        }
        return dispatch('release.yml', tag, { release_mode: 'publish', bump_type: 'patch' });
      });
    } else if (!candidate.missing.length && release.prerelease === false && !trigger) {
      mirrors.push({ tag, sha, version, ghcr: candidate.ghcr });
    }
  }

  try {
    if (coreAction) await coreAction();
    else if (!pendingCandidate && !failures.length) report('No eligible incomplete core release requires recovery.');
    if (failures.length) throw new Error(failures.join('\n'));
  } finally {
    for (const { tag, sha, version, ghcr } of mirrors) {
      try {
        const latest = tag === stable?.tag_name;
        if (!await inspectDocker(dockerImage, version, ghcr, latest)) continue;
        await tryRecovery(tag, sha, 'docker', `Docker Hub ${dockerImage}:${version}${latest ? ' or latest' : ''} is pending`, null,
          () => dispatch('release-dockerhub.yml', 'main', { version, sha }));
      } catch (error) {
        report(`Docker Hub mirror failed/pending independently: ${error.message}`);
        if (error instanceof RecoveryExhausted) continue;
      }
      break;
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GITHUB_REPOSITORY: repository, GITHUB_SERVER_URL: server, GITHUB_RUN_ID: ownRun, TRIGGER_RUN: exactRun } = process.env;
  try {
    await reconcilePublications({ service: githubRecoveryApi(), repository, server, ownRun, exactRun });
  } catch (error) {
    reportReleaseLine(`Release recovery failed. ${error.message}`);
    process.exitCode = 1;
  }
}
