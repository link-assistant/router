import { pathToFileURL } from 'node:url';
import { githubRecoveryApi, reportReleaseLine } from './release-recovery-api.mjs';
import { dockerMirrorMissing, imagePlatforms, inspectCorePublication, inspectPriorityPublication, runGit } from './release-recovery-probes.mjs';
import {
  declaredReleaseAssets, defects, finalJob, hasImageIndexArgumentDefect, hasPatchedSerdeJson, installerFix, maximumAttempts,
  missingUploadedAssets, publicationCandidates, publishesCoreFirst, publishesCrateAsset, recoveryMode, releaseCommitParent,
  serdeJsonReleaseDefect, supersededReleaseBody, supersedingStableTag,
} from './release-recovery-state.mjs';
import { compareVersionTags, refreshReleasePages, stableVersionTag } from './select-stable-release.mjs';

const workflow = '.github/workflows/release.yml';
const dockerAuthSteps = new Set(['Resolve and prove Docker Hub publishing credentials', 'Log in to Docker Hub']);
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

function failedPrerequisite(jobs) {
  const prerequisites = jobs.filter(job => job.name !== 'Report pipeline outcome and prerequisites');
  const first = prerequisites.find(job => job.conclusion === 'failure') ??
    prerequisites.find(job => ['cancelled', 'timed_out'].includes(job.conclusion));
  if (!first) return '';
  const step = first.steps?.find(item => item.conclusion === first.conclusion);
  const interruption = first.conclusion === 'failure' ? '' : ` (${first.conclusion})`;
  const hint = first.steps?.length === 0 && !first.runner_name && !first.runner_id
    ? '. No steps or runner recorded. Check job annotations for runner availability before retrying the original tagged run'
    : '';
  return `; first failed prerequisite: ${first.name}${interruption}${step ? ` / ${step.name}` : ''}${hint}`;
}

// Only transfer failures that the independent historical inventory observes.
// A registry gap, an undeclared file or a direct tag trigger stays fatal.
function historicalAssetsOnly(current, candidate) {
  if (candidate.missing.length !== 1 || !candidate.missingAssets?.length) return false;
  const declared = new Set(declaredReleaseAssets(current.tag, current.definition));
  return candidate.missingAssets.every(name => declared.has(name));
}

// GitHub can retain job conclusions after it drops the version step records.
// This is a lead for investigating missing files, never a publication receipt.
function interruptedParentJob(run, jobs) {
  if (run.event !== 'push' || run.status !== 'completed' || !['failure', 'cancelled'].includes(run.conclusion)) return;
  if (!jobs.some(job => job.name === 'Auto Release' && job.status === 'completed' &&
    job.conclusion === 'success' && Array.isArray(job.steps) && job.steps.length === 0)) return;
  return jobs.find(job => job.status === 'completed' && ['failure', 'cancelled'].includes(job.conclusion) &&
    (job.name === 'Create GitHub Release' || job.name?.startsWith('Publish attested binaries (')));
}

export async function reconcilePublications({
  service, repository, server, ownRun, exactRun,
  git = runGit, inspectCore = inspectCorePublication, inspectDocker = dockerMirrorMissing,
  inspectPriority = inspectPriorityPublication, inspectImage = imagePlatforms,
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
    const sha = git(['rev-parse', `refs/tags/${trigger.head_branch}^{commit}`]);
    if (trigger.head_sha !== sha) throw new Error(`The triggering run audited ${trigger.head_sha}, but ${trigger.head_branch} resolves to ${sha}`);
  }

  const readRelease = tag => api(`releases/tags/${tag}`, { allowMissing: true });
  const releaseRows = (await refreshReleasePages({
    pages: [await pages('releases')], tags, includeStaged: true, lookup: readRelease,
  })).flat();
  const ranked = publicationCandidates(releaseRows, tags);
  const candidates = trigger ? ranked.filter(release => release.tag_name === trigger.head_branch) : ranked;
  if (!candidates.length) return;
  const stable = ranked.filter(release => release.prerelease === false);
  const stableTags = new Set(stable.map(release => release.tag_name));
  const newestStable = stable[0]?.tag_name;
  const newestTag = [...tags].filter(tag => stableVersionTag.test(tag)).sort(compareVersionTags).at(-1);
  const historical = tag => newestStable && compareVersionTags(tag, newestStable) < 0;
  const isObsolete = release => release.prerelease === true && historical(release.tag_name);
  const receipts = (await pages(ledger)).map(parseAttempt).filter(Boolean);
  const runId = run => run?.id ?? null;
  const post = (body, method = 'POST', endpoint = ledger) => api(endpoint, { method, body: { body } });
  const releaseRuns = 'actions/workflows/release.yml/runs';
  const matchesRun = (run, ref, sha) => run.head_branch === ref && run.head_sha === sha &&
    run.path === workflow && run.repository?.full_name === repository;
  const readLock = ref => git(['ls-tree', '--name-only', ref, '--', 'Cargo.lock']) ? git(['show', `${ref}:Cargo.lock`]) : '';
  const coreState = new Map();
  const inspect = ({ tag, release, version, definition }) => {
    if (!coreState.has(tag)) coreState.set(tag, inspectCore(repository, release, version, { includeCrate: publishesCrateAsset(definition) }));
    return coreState.get(tag);
  };

  async function getTaggedRuns(tag, sha) {
    const rows = await pages(`${releaseRuns}?event=workflow_dispatch&branch=${tag}&head_sha=${sha}`, 'workflow_runs');
    return rows.filter(run => matchesRun(run, tag, sha) && run.event === 'workflow_dispatch')
      .sort((left, right) => right.id - left.id);
  }

  async function getJobs(run) {
    return sourceJobs(await pages(`actions/runs/${run.id}/jobs?filter=latest`, 'jobs'), run);
  }

  async function hasTaggedReceipts(tag, sha, names, { completedRun = false } = {}) {
    const [run] = await getTaggedRuns(tag, sha);
    if (!run || (completedRun && run.status !== 'completed')) return false;
    const jobs = await getJobs(run);
    return names.every(name => jobs.some(job =>
      job.name === name && job.status === 'completed' && job.conclusion === 'success'));
  }

  async function originalPublication({ version, sha }, taggedRun) {
    if (taggedRun) return { run: taggedRun, jobs: await getJobs(taggedRun) };
    // Older workflows published from the version-creation run on main.
    // Its receipt can explain the interruption, but cannot authorize a replay.
    const parent = releaseCommitParent(git(['show', '-s', '--format=%P%n%ae%n%s', sha]), version);
    if (parent) {
      const rows = await pages(`${releaseRuns}?branch=main&head_sha=${parent}`, 'workflow_runs');
      const candidates = rows.filter(run => matchesRun(run, 'main', parent) && ['push', 'workflow_dispatch'].includes(run.event));
      for (const run of candidates) {
        const jobs = await getJobs(run);
        if (jobs.some(job => job.steps?.some(step => step.conclusion === 'success' && (
          job.name === 'Auto Release' && step.name === 'Collect changelog and bump version' ||
          job.name === 'Instant Release' && step.name === 'Version and commit'
        )))) return { run, jobs };
        const interrupted = candidates.length === 1 && interruptedParentJob(run, jobs);
        if (interrupted) return { jobs: [], related: { id: run.id, job: interrupted } };
      }
    }
    return { jobs: [] };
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

  async function reportTerminal(tag, sha, message) {
    if (receipts.some(record => record.mode === 'terminal' && record.tag === tag && record.sha === sha)) return;
    await requireTag(tag, sha);
    await post(`<!-- router-publication ${JSON.stringify({ tag, sha, mode: 'terminal' })} -->\n${message}`);
  }

  async function tryRecovery(tag, sha, mode, description, taggedRun, action) {
    const records = recordsFor(tag, sha, ['docker', 'patch'].includes(mode) ? mode : undefined);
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
      if (mode !== 'docker') await reportTerminal(tag, sha, message);
      throw new RecoveryExhausted(message);
    }

    await requireTag(tag, sha);
    const record = { tag, sha, mode, started: now(), sourceAttempt: taggedRun?.run_attempt };
    const sourceLink = taggedRun ? ` [Interrupted run ${taggedRun.id}](${runLink(taggedRun.id)}).` : '';
    const message = `Recovery attempt ${used + 1}/${maximumAttempts} for [${tag}](${tagLink(tag)}) at \`${sha}\` — ${mode}. ${description}.${sourceLink} [Selecting run](${ownLink})`;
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

  async function recordSupersessions() {
    const scope = trigger?.head_branch === newestStable ? ranked : candidates;
    const pending = scope.filter(release => isObsolete(release) && !supersedingStableTag(release, stableTags));
    if (!pending.length) return;

    const successorSha = git(['rev-parse', `refs/tags/${newestStable}^{commit}`]);
    const successor = await readRelease(newestStable);
    if (successor?.tag_name !== newestStable || successor.draft !== false || successor.prerelease !== false) {
      report(`Supersession awaits stable promotion of ${newestStable}.`);
      return;
    }
    const version = newestStable.slice(1);
    const definition = git(['show', `${successorSha}:${workflow}`]);
    let missing;
    if (publishesCoreFirst(definition)) {
      if (!await hasTaggedReceipts(newestStable, successorSha, [finalJob])) {
        report(`Supersession awaits successful registry finalization of ${newestStable}.`);
        return;
      }
      missing = await inspectPriority(successor, version);
    } else {
      ({ missing } = await inspect({ tag: newestStable, release: successor, version, definition }));
    }
    if (missing.length) {
      report(`Supersession awaits complete publication of ${newestStable}: ${missing.join(', ')}.`);
      return;
    }

    await requireTag(newestStable, successorSha);
    for (const release of pending) {
      const tag = release.tag_name;
      const sha = git(['rev-parse', `refs/tags/${tag}^{commit}`]);
      if (Object.hasOwn(defects, tag) && defects[tag] !== sha) {
        throw new Error(`Known irrecoverable tag ${tag} moved from ${defects[tag]} to ${sha}`);
      }
      const current = await readRelease(tag);
      if (current?.tag_name !== tag || current.draft !== false || current.prerelease !== true ||
          supersedingStableTag(current, stableTags)) continue;
      await requireTag(tag, sha);
      const note = `<!-- router-superseded:${newestStable} -->\n**Superseded by [${newestStable}](${tagLink(newestStable)})**. Install that stable release.`;
      const body = supersededReleaseBody(current.body, note, `${server}/${repository}/blob/${tag}/CHANGELOG.md`);
      try {
        await api(`releases/${current.id}`, { method: 'PATCH', body: { body } });
      } catch (error) {
        failures.push(`Supersession of ${tag} by ${newestStable} failed: ${error.message}`);
        continue;
      }
      report(`Marked [${tag}](${tagLink(tag)}) superseded by ${newestStable}.`);
    }
  }

  async function recoverWithPatch(tag, sha, description, isFixed, taggedRun) {
    // Let a patch already in progress finish before consuming another fragment.
    const previousPatch = receipts.findLast(record => record.mode === 'patch');
    if (previousPatch && await isPending(previousPatch)) {
      const link = previousPatch.id ? ` in [run ${previousPatch.id}](${runLink(previousPatch.id)})` : '';
      report(`Patch recovery for ${tag} is already pending for ${previousPatch.tag}${link}.`);
      return;
    }
    const fragments = git(['ls-tree', '--name-only', 'origin/main:changelog.d']);
    if (!isFixed('origin/main') || !fragments.split('\n').some(name => /^\d{8}_\d{6}_.+\.md$/.test(name))) {
      throw new Error(`${tag} at ${sha}: ${description}. The fix and a patch changelog fragment must be present on main.${taggedRun ? ` Source run ${runLink(taggedRun.id)}.` : ''}`);
    }
    await tryRecovery(tag, sha, 'patch', description, taggedRun,
      () => dispatch('release.yml', 'main', { release_mode: 'recover', bump_type: 'patch', automatic_patch: 'true' }));
  }

  async function auditRelease(listRow) {
    const tag = listRow.tag_name;
    const version = tag.slice(1);
    const sha = git(['rev-parse', `refs/tags/${tag}^{commit}`]);
    const scope = git(['ls-tree', '--name-only', sha, '--', workflow]);
    const definition = scope ? git(['show', `${sha}:${workflow}`]) : '';
    const taggedPublish = /^\s+- publish\s*$/m.test(definition) && /^  publish-integration-artifacts:\s*$/m.test(definition);
    const legacyAssets = taggedPublish ? [] : declaredReleaseAssets(tag, definition);
    if (!taggedPublish && !listRow.prerelease && !missingUploadedAssets(listRow.assets, legacyAssets).length) return null;
    const release = await readRelease(tag);
    if (release?.tag_name !== tag || release.draft !== false) return null;
    await requireTag(tag, sha);
    return { tag, version, sha, definition, release, taggedPublish, legacyAssets };
  }

  const audited = new Map();
  const failures = [];
  async function reportBlocked(current, missing, defect, taggedRun, assetsOnly = true) {
    const { run, jobs, related } = await originalPublication(current, taggedRun);
    const { tag, sha } = current;
    const source = run ? ` [Source run ${run.id}](${runLink(run.id)}).` : ' No verified original publication run found.';
    const lead = related
      ? ` [Related parent run ${related.id}](${runLink(related.id)}) had no version step records. ${related.job.name} ${related.job.conclusion === 'cancelled' ? 'was cancelled' : 'failed'}.`
      : '';
    const historicalAssets = !current.taggedPublish && current.release.prerelease === false
      ? ' Restoring the historical files requires the original verifiable payloads.' : '';
    const change = defect
      ? `${defect}. Upgrade the lock in a new patch on main. The immutable tag cannot pass today's source audit.${historicalAssets}`
      : 'The immutable workflow has no tagged publication mode. An assets-only recovery path must verify the exact tag and artifact provenance.';
    const message = `${tag} at ${sha}: missing ${missing.join(', ')}${failedPrerequisite(jobs)}.${source}${lead} ${change}`;
    await reportTerminal(tag, sha, message);
    report(message);
    // The historical verifier owns asset completeness for superseded stable
    // versions. Keep the missing files visible while current delivery proceeds.
    if (trigger || current.release.prerelease || !historical(tag) || !assetsOnly) failures.push(message);
  }

  async function recoverCore() {
    try {
      await recordSupersessions();
    } catch (error) {
      failures.push(`Release supersession failed: ${error.message}`);
    }
    for (const listRow of candidates) {
      if (isObsolete(listRow)) continue;
      if (listRow.prerelease && newestTag && compareVersionTags(listRow.tag_name, newestTag) < 0) continue;
      const current = await auditRelease(listRow);
      audited.set(listRow.tag_name, current);
      if (!current) continue;
      const { tag, version, sha, definition, release, taggedPublish, legacyAssets } = current;

      if (Object.hasOwn(defects, tag)) {
        if (defects[tag] !== sha) throw new Error(`Known irrecoverable tag ${tag} moved from ${defects[tag]} to ${sha}`);
        await recoverWithPatch(tag, sha, `Immutable macOS tool installer defect (fixed in \`${installerFix}\`)`,
          ref => git(['merge-base', installerFix, ref]) === installerFix);
        return;
      }

      if (release.prerelease && hasImageIndexArgumentDefect(definition)) {
        const [taggedRun] = await getTaggedRuns(tag, sha);
        if (trigger && taggedRun?.id !== trigger.id) continue;
        await recoverWithPatch(tag, sha, 'Immutable release workflow requests index comparison with fewer than two images',
          ref => !hasImageIndexArgumentDefect(git(['show', `${ref}:${workflow}`])), taggedRun);
        return;
      }

      const defect = release.prerelease ? serdeJsonReleaseDefect(readLock(sha)) : null;
      if (defect) {
        // A successful historical audit predates the advisories. A fresh
        // replay or registry retry cannot publish this immutable source today.
        const [taggedRun] = await getTaggedRuns(tag, sha);
        if (trigger && taggedRun?.id !== trigger.id) continue;
        const source = await originalPublication(current, taggedRun);
        const description = `${defect}${failedPrerequisite(source.jobs)}`;
        await recoverWithPatch(tag, sha, description, ref => hasPatchedSerdeJson(readLock(ref)), source.run);
        return;
      }

      if (!taggedPublish) {
        const missing = missingUploadedAssets(release.assets, legacyAssets);
        if (release.prerelease) missing.push('stable GitHub promotion');
        if (!missing.length) continue;
        const [taggedRun] = await getTaggedRuns(tag, sha);
        await reportBlocked(current, missing, serdeJsonReleaseDefect(readLock(sha)), taggedRun);
        continue;
      }

      const candidate = await inspect(current);
      if (!candidate.missing.length) continue;
      const runs = await getTaggedRuns(tag, sha);
      const taggedRun = runs[0];
      if (trigger && taggedRun?.id !== trigger.id) continue;
      const stableDefect = !release.prerelease && serdeJsonReleaseDefect(readLock(sha));
      if (stableDefect) {
        await reportBlocked(current, candidate.missing, stableDefect, taggedRun, historicalAssetsOnly(current, candidate));
        continue;
      }
      const jobs = taggedRun?.status === 'completed' ? await getJobs(taggedRun) : [];
      const active = await Promise.all(recordsFor(tag, sha).slice(-1).map(isPending));
      const mode = recoveryMode({
        candidate, jobs, taggedRun, coreFirst: publishesCoreFirst(definition),
        hasRegistryRun: active.includes(true), now: now(),
      });
      const description = `Missing ${candidate.missing.join(', ')}${failedPrerequisite(jobs)}`;
      if (mode === 'pending') {
        const pendingRun = recordsFor(tag, sha).at(-1)?.id ?? taggedRun?.id;
        report(`Recovery for ${tag} is already pending${pendingRun ? ` in [run ${pendingRun}](${runLink(pendingRun)})` : ''}. ${description}.`);
        return;
      }
      const independentDocker = source => /^  publish-dockerhub:\s*$/m.test(source);
      const legacyDockerFailure = release.prerelease && !independentDocker(definition) && jobs.some(job =>
        job.conclusion === 'failure' && job.steps?.some(item => item.conclusion === 'failure' && dockerAuthSteps.has(item.name)));
      if (legacyDockerFailure) {
        // The workflow definition comes from the immutable tag. Running it
        // again would put Docker Hub in the core release dependency chain.
        await recoverWithPatch(tag, sha, 'Immutable release workflow requires Docker Hub to publish core assets',
          ref => independentDocker(git(['show', `${ref}:${workflow}`])), taggedRun);
        return;
      }
      if (mode === 'exhausted' || recordsFor(tag, sha).length >= maximumAttempts) {
        try {
          await tryRecovery(tag, sha, 'exhausted', description, taggedRun);
        } catch (error) {
          if (!(error instanceof RecoveryExhausted)) throw error;
          if (!trigger && release.prerelease === false && historical(tag) && historicalAssetsOnly(current, candidate)) {
            report(`Historical release inventory remains incomplete. ${error.message}`);
          } else {
            failures.push(error.message);
          }
        }
        continue;
      }
      await tryRecovery(tag, sha, mode, description, taggedRun, async () => {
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
      return;
    }
    if (!failures.length) report('No eligible incomplete core release requires recovery.');
  }

  async function recoverDockerMirror() {
    for (const listRow of stable) {
      const tag = listRow.tag_name;
      try {
        const current = audited.has(tag) ? audited.get(tag) : await auditRelease(listRow);
        if (!current?.taggedPublish || current.release.prerelease !== false) continue;
        const { sha, version, definition } = current;
        let ghcr;
        if (publishesCoreFirst(definition)) {
          if (!await hasTaggedReceipts(tag, sha, [finalJob, 'Publish Multi-Platform Docker Manifests'], { completedRun: true })) continue;
          ghcr = await inspectImage(`ghcr.io/${repository.toLowerCase()}:${version}`);
        } else {
          const publication = await inspect(current);
          if (publication.missing.length) continue;
          ghcr = publication.ghcr;
        }
        if (!ghcr) continue;
        const latest = tag === newestStable;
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

  try {
    await recoverCore();
    if (failures.length) throw new Error(failures.join('\n'));
  } finally {
    // Independent mirror discovery cannot delay dispatch of the selected core recovery.
    if (!trigger) await recoverDockerMirror();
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
