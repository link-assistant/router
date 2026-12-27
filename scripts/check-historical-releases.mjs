import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isActiveRun } from './observe-scheduled-delivery.mjs';
import { declaredReleaseAssets, missingUploadedAssets, publishesCoreFirst, releaseCommitParent, supersedingStableTag } from './release-recovery-state.mjs';
import { githubReleaseApi, readReleaseCreationRun, readTaggedDeliveryRuns } from './release-run-receipts.mjs';
import { compareVersionTags, readExactRelease, readReleasePages, refreshReleasePages, selectStableRelease, stableVersionTag } from './select-stable-release.mjs';

const releaseWorkflow = '.github/workflows/release.yml';

function readReleaseWorkflow(tag, run = execFileSync) {
  const options = { encoding: 'utf8', timeout: 15_000 };
  const path = run('git', ['ls-tree', '--name-only', tag, '--', releaseWorkflow], options).trim();
  return path ? run('git', ['show', `${tag}:${releaseWorkflow}`], options) : '';
}

export function expectedReleaseAssets(tag, run) {
  return declaredReleaseAssets(tag, readReleaseWorkflow(tag, run));
}

function mergedReleaseInventory(pages, mergedTags) {
  if (!Array.isArray(pages) || pages.some(page => !Array.isArray(page))) {
    throw new Error('Release inventory must contain complete API pages');
  }
  const byTag = new Map();
  for (const release of pages.flat()) {
    if (typeof release?.tag_name !== 'string' || typeof release.draft !== 'boolean' ||
        typeof release.prerelease !== 'boolean' || !Array.isArray(release.assets) || byTag.has(release.tag_name)) {
      throw new Error('Malformed or duplicate release inventory row');
    }
    byTag.set(release.tag_name, release);
  }
  const tags = [...new Set(mergedTags)].filter(tag => stableVersionTag.test(tag))
    .sort((left, right) => compareVersionTags(right, left));
  const mergedReleases = tags.map(tag => byTag.get(tag)).filter(Boolean);
  if (!mergedReleases.length) throw new Error('No versioned releases match the merged tags');
  const latest = `v${selectStableRelease([mergedReleases])}`;
  return { tags, byTag, mergedReleases, latest };
}

export function inspectHistoricalReleases(pages, mergedTags, requiredAssets) {
  return historicalReleases(mergedReleaseInventory(pages, mergedTags), requiredAssets);
}

function historicalReleases({ mergedReleases, latest }, requiredAssets) {
  // Only a recorded supersession pointing to a newer merged stable version
  // clears a historical prerelease. Historical stable asset checks still apply.
  const historical = mergedReleases.filter(release => compareVersionTags(release.tag_name, latest) < 0);
  const stable = new Set(mergedReleases.filter(release => !release.draft && !release.prerelease).map(release => release.tag_name));
  const pending = historical.filter(release => release.draft || (release.prerelease && !supersedingStableTag(release, stable)))
    .map(release => ({ tag: release.tag_name, draft: release.draft, assetCount: release.assets.length }));
  const incompleteAssets = [];
  for (const release of historical) {
    if (release.draft || release.prerelease) continue;
    const missing = missingUploadedAssets(release.assets, requiredAssets(release.tag_name));
    if (missing.length) incompleteAssets.push({ tag: release.tag_name, missing });
  }
  return { pending, incompleteAssets };
}

export function observeReleaseInventory({
  pages, tags, scheduled, now, revisionFor, taggedRuns, activeCreation, requiredAssets,
  coreFirst = () => false,
}) {
  const inventory = mergedReleaseInventory(pages, tags);
  const current = inventory.tags.filter(tag => compareVersionTags(tag, inventory.latest) > 0);
  const outstanding = current.map(tag => {
    const release = inventory.byTag.get(tag);
    return { tag, state: release ? (release.draft ? 'draft' : 'prerelease') : 'missing release' };
  });
  let publication;
  if (outstanding.length) {
    const [newest] = outstanding;
    const version = newest.tag.slice(1);
    const revision = revisionFor(newest.tag);
    const [tagged] = taggedRuns(version, revision);
    if (tagged) {
      newest.run = tagged;
      if (scheduled && isActiveRun(tagged, revision, now)) publication = newest;
    } else if (scheduled) {
      const creation = activeCreation(version, revision);
      if (creation && isActiveRun(creation.run, creation.parent, now)) {
        publication = { ...newest, run: creation.run };
      }
    }
    if (publication) outstanding.shift();
  }
  const { pending, incompleteAssets } = historicalReleases(inventory, requiredAssets);
  if (!outstanding.length && !publication && scheduled && coreFirst(inventory.latest)) {
    const tag = inventory.latest;
    const revision = revisionFor(tag);
    const [tagged] = taggedRuns(tag.slice(1), revision);
    if (tagged && isActiveRun(tagged, revision, now)) {
      // The exact stable page exists before package and supplemental delivery.
      // Supersession markers can be written only after its primary jobs pass.
      return { outstanding, publication: { tag, state: 'stable', run: tagged },
        pending: pending.filter(release => release.draft), incompleteAssets };
    }
  }
  return { outstanding, publication, pending, incompleteAssets };
}

// A list page can lag a completed upload. Confirm only suspect rows with
// the same bounded exact-tag reads used for absent and staged pages.
export async function refreshInventory({ pages, tags, lookup, expected = expectedReleaseAssets }) {
  const cache = new Map();
  function requiredAssets(tag) {
    if (!cache.has(tag)) cache.set(tag, expected(tag));
    return cache.get(tag);
  }
  const refreshed = await refreshReleasePages({
    pages, tags, lookup, includeStaged: true,
    needsRefresh: release => missingUploadedAssets(release.assets, requiredAssets(release.tag_name)).length > 0,
  });
  return { pages: refreshed, requiredAssets };
}

async function main(env) {
  const repository = env.GITHUB_REPOSITORY;
  const git = args => execFileSync('git', args, { encoding: 'utf8', timeout: 15_000 }).trimEnd();
  const tags = git(['tag', '--merged', 'origin/main', '--list', 'v*']).split('\n');
  const { pages, requiredAssets } = await refreshInventory({
    pages: readReleasePages(repository), tags,
    lookup: tag => readExactRelease({
      repository, tag, api: env.GITHUB_API_URL, token: env.GH_TOKEN, missing: 'absent',
    }),
  });
  const { outstanding, publication, pending, incompleteAssets } = observeReleaseInventory({
    pages, tags, scheduled: env.GITHUB_EVENT_NAME === 'schedule',
    revisionFor: tag => git(['rev-parse', `refs/tags/${tag}^{commit}`]),
    taggedRuns: (version, revision) => readTaggedDeliveryRuns(githubReleaseApi, repository, version, revision),
    activeCreation: (version, revision) => {
      const parent = releaseCommitParent(git(['show', '-s', '--format=%P%n%ae%n%s', revision]), version);
      const run = parent && readReleaseCreationRun(githubReleaseApi, repository, parent);
      if (run) return { run, parent };
    },
    requiredAssets,
    coreFirst: tag => publishesCoreFirst(readReleaseWorkflow(tag)),
  });
  const releaseUrl = tag => `https://github.com/${repository}/releases/tag/${tag}`;
  const runLink = run => `[run ${run.id}, attempt ${run.run_attempt}](https://github.com/${repository}/actions/runs/${run.id})`;
  const actionable = outstanding.length || pending.length || incompleteAssets.length;
  if (env.GITHUB_OUTPUT) {
    const observation = actionable ? 'failed' : publication ? 'pending' : 'verified';
    const allowance = publication ? `pending_tag=${publication.tag}\n` : '';
    const incomplete = incompleteAssets.map(row => row.tag).join(',');
    appendFileSync(env.GITHUB_OUTPUT, `observation=${observation}\nincomplete_tags=${incomplete}\n${allowance}`);
  }
  if (publication || actionable) {
    const report = [
      ...(publication ? [
        `Publication of ${publication.tag} is pending in ${runLink(publication.run)} (${publication.run.status}). The next schedule will check again.`,
        '',
      ] : []),
      ...(outstanding.length ? [
        '### Versions newer than the latest stable GitHub release',
        '',
        ...outstanding.map(({ tag, state, run }) =>
          `- [${tag}](${releaseUrl(tag)}) (${state})` +
          (run ? ` — ${runLink(run)} (${run.conclusion ?? run.status})` : ' — no tagged publication run found')),
        '',
        'The release reconciler retries eligible tagged runs or selects a corrected patch for an immutable defect.',
        '',
      ] : []),
      ...(pending.length ? [
        '### Historical releases still staged',
        '',
        ...pending.map(({ tag, draft, assetCount }) =>
          `- [${tag}](${releaseUrl(tag)}) (${draft ? 'draft' : 'prerelease'}, ${assetCount} uploaded assets)`),
        '',
      ] : []),
      ...(incompleteAssets.length ? [
        '### Historical stable releases with missing uploaded assets',
        '',
        ...incompleteAssets.flatMap(({ tag, missing }) => [
          `- [${tag}](${releaseUrl(tag)})`,
          ...missing.map(name => `  - \`${name}\``),
        ]),
        '',
      ] : []),
      ...(pending.length || incompleteAssets.length ? [
        'The release reconciler checks the exact tag and publication receipts before recovering eligible versions.',
        'Older prereleases are marked superseded after a newer stable release passes the core publication checks.',
      ] : []),
    ].join('\n');
    console.log(report);
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, report + '\n');
    if (actionable) {
      const recovery = incompleteAssets.length
        ? ' Check the original tagged run in #865. Retry failed jobs when runner capacity returns, or restore only verifiable original files for immutable tags.'
        : '';
      console.error(`::error::Incomplete GitHub release publication. Review the affected tags and automatic recovery results.${recovery}`);
      process.exitCode = 1;
    }
  } else {
    console.log('Verified current GitHub release status and historical GitHub release inventory.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.env);
