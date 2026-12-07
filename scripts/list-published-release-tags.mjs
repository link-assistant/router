import { pathToFileURL } from 'node:url';
import { waitForPublishedRelease } from './confirm-tagged-release.mjs';
import { readReleasePages } from './select-stable-release.mjs';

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
  repository, tag, stable, api, token, trace,
  verifyCurrent = waitForPublishedRelease, readPages = readReleasePages,
}) {
  if (tag) await verifyCurrent({ repository, tag, stable, api, token, trace });
  const tags = publishedReleaseTags(readPages(repository));
  // The list can lag a successful exact lookup, so retain the direct receipt.
  return tag && !tags.includes(tag) ? [...tags, tag] : tags;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [repository, tag, state] = process.argv.slice(2);
  try {
    const tags = await readPublishedReleaseTags({
      repository, tag, stable: state === 'stable',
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
