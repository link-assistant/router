import { pathToFileURL } from 'node:url';
import { waitForPublishedRelease } from './confirm-tagged-release.mjs';
import { readExactRelease, readReleasePages, refreshReleasePages } from './select-stable-release.mjs';

// Draft pages are invisible to consumers. Published prereleases still document
// historical tags, but never qualify as the newest stable release.
export function publishedReleaseTags(pages) {
  if (!Array.isArray(pages) || pages.some(page => !Array.isArray(page))) {
    throw new Error('Release inventory must contain complete API pages');
  }
  return [...new Set(pages.flat().filter(release => release?.draft === false &&
    typeof release.tag_name === 'string' && /^v[^\s]+$/.test(release.tag_name))
    .map(release => release.tag_name))];
}

export async function readPublishedReleaseTags({
  repository, tag, stable, api, token, trace, mergedTags = [],
  verifyCurrent = waitForPublishedRelease, readPages = readReleasePages, lookup = readExactRelease,
}) {
  if (tag) await verifyCurrent({ repository, tag, stable, api, token, trace });
  let pages = readPages(repository);
  if (mergedTags.length) {
    pages = await refreshReleasePages({
      pages, tags: mergedTags,
      lookup: tag => lookup({ repository, tag, api, token, missing: 'absent' }),
    });
  }
  const tags = publishedReleaseTags(pages);
  // The list can lag a successful exact lookup, so retain the direct receipt.
  return tag && !tags.includes(tag) ? [...tags, tag] : tags;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [repository, argument, state] = process.argv.slice(2);
  const mergedTags = argument === '--merged-tags' ? (state ?? '').split(',').filter(Boolean) : [];
  const tag = argument === '--merged-tags' ? undefined : argument;
  try {
    const tags = await readPublishedReleaseTags({
      repository, tag, stable: state === 'stable', mergedTags,
      api: process.env.GITHUB_API_URL,
      token: process.env.GH_TOKEN || process.env.GITHUB_TOKEN,
      trace: process.env.RUNNER_DEBUG === '1' || process.env.ROUTER_RELEASE_TRACE === '1',
    });
    process.stdout.write(tags.map(releaseTag => `${releaseTag}\n`).join(''));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
