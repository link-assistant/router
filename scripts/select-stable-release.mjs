import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

export const stableVersionTag = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
export class RetryableReleaseRead extends Error {}

export async function readReleaseJson(url, label, headers, { missing, request = fetch } = {}) {
  let response;
  try {
    response = await request(url, { headers, redirect: 'error', signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new RetryableReleaseRead(`${label} is temporarily unreachable`);
  }
  if (missing === 'absent' && response.status === 404) return null;
  if ((missing === 'retry' && response.status === 404) || response.status === 429 || response.status >= 500 ||
      (response.status === 403 && (response.headers.has('retry-after') || response.headers.get('x-ratelimit-remaining') === '0'))) {
    throw new RetryableReleaseRead(`${label} returned HTTP ${response.status}`);
  }
  if (!response.ok) throw new Error(`${label} returned HTTP ${response.status}`);
  try {
    return await response.json();
  } catch {
    throw new RetryableReleaseRead(`${label} returned incomplete JSON`);
  }
}

export function readExactRelease({
  repository, tag, api = 'https://api.github.com', token, request, missing,
}) {
  if (!/^[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w.-]*$/.test(repository) || !stableVersionTag.test(tag)) {
    throw new Error('Expected the release owner/repository and exact numeric version tag');
  }
  const headers = { Accept: 'application/vnd.github+json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return readReleaseJson(`${api}/repos/${repository}/releases/tags/${tag}`, `GitHub release ${tag}`, headers, { missing, request });
}

export function hasReleaseIdentity(release, tag) {
  return release?.tag_name === tag && typeof release.draft === 'boolean' && typeof release.prerelease === 'boolean';
}

export async function refreshReleasePages({ pages, tags, includeStaged = false, needsRefresh = () => false, lookup, wait = sleep }) {
  const listed = new Map(pages.flat().map(release => [release?.tag_name, release]));
  const candidates = [...new Set(tags)].filter(tag => {
    const release = listed.get(tag);
    return stableVersionTag.test(tag) && (!release || release.draft || (includeStaged && release.prerelease) || needsRefresh(release));
  });
  const current = new Map();
  const lookupTag = async tag => {
    for (const delay of [1_000, 2_000, null]) {
      try {
        const release = await lookup(tag);
        if (release === null) return;
        if (!hasReleaseIdentity(release, tag)) {
          throw new Error(`GitHub release ${tag} returned invalid exact-tag metadata`);
        }
        current.set(tag, release);
        return;
      } catch (error) {
        if (!(error instanceof RetryableReleaseRead) || delay === null) throw error;
        await wait(delay);
      }
    }
  };
  for (let index = 0; index < candidates.length; index += 4) {
    await Promise.all(candidates.slice(index, index + 4).map(lookupTag));
  }
  return [
    ...pages.map(page => page.map(release => current.get(release?.tag_name) ?? release)),
    [...current.values()].filter(release => !listed.has(release.tag_name)),
  ];
}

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
  ], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 30_000 });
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
  const repository = process.env.GITHUB_REPOSITORY;
  let pages = readReleasePages(repository);
  if (process.argv.includes('--refresh-tagged-releases')) {
    const tags = new Set(execFileSync('git', ['tag', '--merged', 'origin/main', '--list', 'v*'], {
      encoding: 'utf8', timeout: 15_000,
    }).trimEnd().split('\n').filter(tag => stableVersionTag.test(tag)));
    pages = pages.map(page => page.filter(release => tags.has(release?.tag_name)));
    pages = await refreshReleasePages({
      pages, tags, includeStaged: true,
      lookup: tag => readExactRelease({
        repository, tag, api: process.env.GITHUB_API_URL, token: process.env.GH_TOKEN, missing: 'absent',
      }),
    });
  }
  const version = selectStableRelease(pages);
  console.log(`Resolved stable release v${version}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `Resolved stable release v${version}\n`);
}
