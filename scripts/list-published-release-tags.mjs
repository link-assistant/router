import { pathToFileURL } from 'node:url';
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const tags = publishedReleaseTags(readReleasePages(process.argv[2]));
  process.stdout.write(tags.map(tag => `${tag}\n`).join(''));
}
