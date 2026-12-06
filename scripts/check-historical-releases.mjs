import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { compareVersionTags, readReleasePages, selectStableRelease, stableVersionTag } from './select-stable-release.mjs';

const releaseWorkflow = '.github/workflows/release.yml';

export function tagPublishesNativeAssets(tag, run = execFileSync) {
  const options = { encoding: 'utf8', timeout: 15_000 };
  const path = run('git', ['ls-tree', '--name-only', tag, '--', releaseWorkflow], options).trim();
  if (!path) return false;
  const workflow = run('git', ['show', `${tag}:${releaseWorkflow}`], options);
  return /^  publish-release-artifacts:[\t ]*\r?$/m.test(workflow);
}

export function inspectHistoricalReleases(pages, mergedTags, publishesNativeAssets) {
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
  const mergedReleases = [...new Set(mergedTags)].filter(tag => stableVersionTag.test(tag))
    .map(tag => byTag.get(tag)).filter(Boolean);
  if (!mergedReleases.length) throw new Error('No versioned releases match the merged tags');
  const latest = `v${selectStableRelease([mergedReleases])}`;
  // The merged-source checker handles the current and upcoming release. Here
  // a newer stable release proves the older version has been superseded.
  const superseded = mergedReleases.filter(release => compareVersionTags(release.tag_name, latest) < 0)
    .sort((left, right) => compareVersionTags(right.tag_name, left.tag_name));
  const pending = superseded.filter(release => release.draft || release.prerelease)
    .map(release => ({ tag: release.tag_name, draft: release.draft, assetCount: release.assets.length }));
  const missingNativeAssets = superseded.filter(release =>
    !release.draft && !release.prerelease && !release.assets.length && publishesNativeAssets(release.tag_name))
    .map(release => release.tag_name);
  return { pending, missingNativeAssets };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repository = process.env.GITHUB_REPOSITORY;
  const pages = readReleasePages(repository);
  const tags = execFileSync('git', ['tag', '--merged', 'origin/main', '--list', 'v*'], {
    encoding: 'utf8', timeout: 15_000,
  }).trim().split('\n');
  const { pending, missingNativeAssets } = inspectHistoricalReleases(pages, tags, tagPublishesNativeAssets);
  if (pending.length || missingNativeAssets.length) {
    const report = [
      ...(pending.length ? [
        '### Historical releases still staged',
        '',
        ...pending.map(({ tag, draft, assetCount }) =>
          `- [${tag}](https://github.com/${repository}/releases/tag/${tag}) (${draft ? 'draft' : 'prerelease'}, ${assetCount} uploaded assets)`),
        '',
      ] : []),
      ...(missingNativeAssets.length ? [
        '### Historical stable releases with no uploaded native assets',
        '',
        ...missingNativeAssets.map(tag => `- [${tag}](https://github.com/${repository}/releases/tag/${tag})`),
        '',
      ] : []),
      'A release maintainer must review each immutable tag and its publication receipts.',
      'For eligible versions, run the tagged release workflow in publish mode after the tag audit and registry preflight pass.',
      'Protect newer default channels during recovery. For abandoned versions, record a maintainer decision before changing any tag or release.',
    ].join('\n');
    console.log(report);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n');
    console.error('::error::Historical GitHub releases are still staged or lack expected native assets. Review the affected tags and maintainer actions in the summary.');
    process.exitCode = 1;
  } else {
    console.log('No superseded release is staged or has an empty asset list despite a tagged native publication job.');
  }
}
