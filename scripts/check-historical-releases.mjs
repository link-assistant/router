import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isActiveRun, releaseCommitParent } from './observe-scheduled-delivery.mjs';
import { githubReleaseApi, readReleaseCreationRun, readTaggedDeliveryRuns } from './release-run-receipts.mjs';
import { compareVersionTags, readExactRelease, readReleasePages, refreshReleasePages, selectStableRelease, stableVersionTag } from './select-stable-release.mjs';

const releaseWorkflow = '.github/workflows/release.yml';

export function expectedReleaseAssets(tag, run = execFileSync) {
  const options = { encoding: 'utf8', timeout: 15_000 };
  const path = run('git', ['ls-tree', '--name-only', tag, '--', releaseWorkflow], options).trim();
  if (!path) return [];
  const workflow = run('git', ['show', `${tag}:${releaseWorkflow}`], options);
  const nativeJob = /^  publish-release-artifacts:[\t ]*\r?\n((?: +[^\n]*\n|\r?\n)*)/m.exec(workflow)?.[1];
  if (!nativeJob) return [];
  // The earlier matrix declared only an architecture and used Linux-specific
  // archive names. Its checksum and SBOM names had no operating-system suffix.
  const matrix = [...nativeJob.matchAll(/^          - (?:os: (linux|darwin)\r?\n            )?arch: (amd64|arm64)\r?$/gm)];
  if (!matrix.length) throw new Error(`Cannot determine the native release matrix for ${tag}`);
  const version = tag.slice(1);
  const assets = matrix.flatMap(([, os, arch]) => {
    const file = `link-assistant-router-${version}`;
    const platform = os ? `${os}-${arch}` : arch;
    return [`${file}-${os ?? 'linux'}-${arch}.tar.gz`, `${file}-${platform}.cdx.json`, `${file}-${platform}.sha256`];
  });
  if (/^  publish-integration-artifacts:[\t ]*\r?$/m.test(workflow)) {
    assets.push(
      `link-assistant-router-${version}.tgz`,
      `link_assistant_router-${version}-py3-none-any.whl`,
      `link_assistant_router-${version}.tar.gz`,
      `router-contracts-${version}.tar.gz`,
      `router-integrations-${version}.sha256`,
    );
  }
  return assets;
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
  // The merged-source checker handles the current and upcoming release. Here
  // a newer stable release proves the older version has been superseded.
  const superseded = mergedReleases.filter(release => compareVersionTags(release.tag_name, latest) < 0);
  const stable = new Set(mergedReleases.filter(release => !release.draft && !release.prerelease).map(release => release.tag_name));
  const markedSuperseded = release => {
    const marker = /^<!-- router-superseded:(v\d+\.\d+\.\d+) -->$/m.exec(release.body ?? '');
    return marker && stable.has(marker[1]) && compareVersionTags(marker[1], release.tag_name) > 0;
  };
  const pending = superseded.filter(release => release.draft || (release.prerelease && !markedSuperseded(release)))
    .map(release => ({ tag: release.tag_name, draft: release.draft, assetCount: release.assets.length }));
  const incompleteAssets = [];
  for (const release of superseded) {
    if (release.draft || release.prerelease) continue;
    const uploaded = new Set(release.assets.filter(asset => asset.state === 'uploaded').map(asset => asset.name));
    const missing = requiredAssets(release.tag_name).filter(name => !uploaded.has(name));
    if (missing.length) incompleteAssets.push({ tag: release.tag_name, missing });
  }
  return { pending, incompleteAssets };
}

export function observeReleaseInventory({ pages, tags, scheduled, now, revisionFor, taggedRuns, activeCreation, requiredAssets }) {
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
  return { outstanding, publication, ...historicalReleases(inventory, requiredAssets) };
}

async function main(env) {
  const repository = env.GITHUB_REPOSITORY;
  const git = args => execFileSync('git', args, { encoding: 'utf8', timeout: 15_000 }).trimEnd();
  const tags = git(['tag', '--merged', 'origin/main', '--list', 'v*']).split('\n');
  const pages = await refreshReleasePages({
    pages: readReleasePages(repository), tags, includeStaged: true,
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
    requiredAssets: expectedReleaseAssets,
  });
  const releaseUrl = tag => `https://github.com/${repository}/releases/tag/${tag}`;
  const runLink = run => `[run ${run.id}, attempt ${run.run_attempt}](https://github.com/${repository}/actions/runs/${run.id})`;
  const actionable = outstanding.length || pending.length || incompleteAssets.length;
  if (env.GITHUB_OUTPUT) {
    const observation = actionable ? 'failed' : publication ? 'pending' : 'verified';
    const allowance = publication ? `pending_tag=${publication.tag}\n` : '';
    appendFileSync(env.GITHUB_OUTPUT, `observation=${observation}\n${allowance}`);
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
        'The release reconciler retries eligible tagged runs and reports the first prerequisite that needs attention if recovery runs out of attempts.',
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
        'Known immutable source defects require a fix and a patch changelog fragment on main.',
      ] : []),
    ].join('\n');
    console.log(report);
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, report + '\n');
    if (actionable) {
      console.error('::error::Incomplete GitHub release publication. Review the affected tags and automatic recovery results.');
      process.exitCode = 1;
    }
  } else {
    console.log('Verified current GitHub release status and historical GitHub release inventory.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.env);
