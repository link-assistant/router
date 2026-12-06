import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { compareVersionTags, readReleasePages, selectStableRelease, stableVersionTag } from './select-stable-release.mjs';

export function historicalPendingReleases(pages, mergedTags) {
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
  const releases = [...new Set(mergedTags)].filter(tag => stableVersionTag.test(tag)).map(tag => byTag.get(tag));
  const mergedReleases = releases.filter(Boolean);
  if (!mergedReleases.length) throw new Error('No versioned releases match the merged tags');
  const latest = `v${selectStableRelease([mergedReleases])}`;
  // The merged-source checker handles the current and upcoming release. Here
  // a newer stable release proves the older version has been superseded.
  return mergedReleases.filter(release =>
    (release.draft || release.prerelease) && compareVersionTags(release.tag_name, latest) < 0)
    .sort((left, right) => compareVersionTags(right.tag_name, left.tag_name))
    .map(release => ({ tag: release.tag_name, draft: release.draft, assetCount: release.assets.length }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repository = process.env.GITHUB_REPOSITORY;
  const pages = readReleasePages(repository);
  const tags = execFileSync('git', ['tag', '--merged', 'origin/main', '--list', 'v*'], {
    encoding: 'utf8', timeout: 15_000,
  }).trim().split('\n');
  const pending = historicalPendingReleases(pages, tags);
  if (pending.length) {
    const report = [
      '### Historical releases still staged',
      '',
      ...pending.map(({ tag, draft, assetCount }) =>
        `- [${tag}](https://github.com/${repository}/releases/tag/${tag}) (${draft ? 'draft' : 'prerelease'}, ${assetCount} uploaded assets)`),
      '',
      'A release maintainer must review each immutable tag and its publication receipts.',
      'For eligible versions, run the tagged release workflow in publish mode after the tag audit and registry preflight pass.',
      'Protect newer default channels during recovery. For abandoned versions, record a maintainer decision before changing any tag or release.',
    ].join('\n');
    console.log(report);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n');
    console.error('::error::Historical stable-version tags still have staged GitHub releases. Review the versions, release gates, and maintainer actions in the summary.');
    process.exitCode = 1;
  } else {
    console.log('No superseded stable-version tags have staged GitHub releases.');
  }
}
