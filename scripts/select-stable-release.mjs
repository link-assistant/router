import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const stableVersionTag = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function compareVersionTags(leftTag, rightTag) {
  const left = leftTag.slice(1).split('.').map(BigInt);
  const right = rightTag.slice(1).split('.').map(BigInt);
  for (let index = 0; index < 3; index++) {
    if (left[index] !== right[index]) return left[index] < right[index] ? -1 : 1;
  }
  return 0;
}

// Publication dates change when old release pages are repaired. Compare numeric
// version components without Number's precision limit, and exclude staging pages.
export function selectStableRelease(pages) {
  if (!Array.isArray(pages) || pages.some(page => !Array.isArray(page))) {
    throw new Error('Release inventory must contain complete API pages');
  }
  const releases = pages.flat().filter(release =>
    release?.draft === false && release.prerelease === false &&
    stableVersionTag.test(release.tag_name));
  releases.sort((a, b) => compareVersionTags(b.tag_name, a.tag_name));
  if (!releases.length) throw new Error('No stable published version found');
  return releases[0].tag_name.slice(1);
}

export function readReleasePages(repository, run = execFileSync) {
  if (!/^[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w.-]*$/.test(repository ?? '')) throw new Error('Invalid release repository');
  const output = run('gh', [
    'api', `repos/${repository}/releases?per_page=100`, '--paginate', '--slurp',
  ], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const pages = JSON.parse(output);
  if (!Array.isArray(pages) || pages.some(page => !Array.isArray(page))) {
    throw new Error('Release inventory must contain complete API pages');
  }
  return pages;
}

export function readLatestStableRelease(repository, run = execFileSync) {
  return selectStableRelease(readReleasePages(repository, run));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const version = readLatestStableRelease(process.env.GITHUB_REPOSITORY);
  console.log(`Resolved stable release v${version}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `Resolved stable release v${version}\n`);
}
