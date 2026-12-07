import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { compareVersionTags, readReleasePages, selectStableRelease, stableVersionTag } from './select-stable-release.mjs';

// Recovery may publish an older exact version. It must not move consumer
// defaults backward. Call under the registry's serialized writer slot.
export function releaseChannels(version, pages, versionTags = []) {
  if (!stableVersionTag.test(`v${version}`)) throw new Error('Invalid release version');
  // Validate the inventory even for the first publication.
  if (!Array.isArray(pages) || pages.some(page => !Array.isArray(page))) throw new Error('Incomplete release inventory');
  if (pages.flat().some(row => !row || typeof row.tag_name !== 'string' ||
      typeof row.draft !== 'boolean' || typeof row.prerelease !== 'boolean')) {
    throw new Error('Incomplete release inventory row');
  }
  // Include unfinished published pages as a conservative channel ceiling.
  // Packaging creates the page before any channel writer. This prevents a
  // slower older run overtaking a newer run that is not stable yet.
  const published = pages.map(page => page.map(row => ({ ...row, prerelease: false })));
  // The GitHub release collection can briefly omit a newer release page.
  // Remote version tags reserve their version before publishing can begin.
  published.push(versionTags.map(tag_name => ({ tag_name, draft: false, prerelease: false })));
  const exists = published.flat().some(row => row?.draft === false && stableVersionTag.test(row.tag_name));
  const newest = exists ? selectStableRelease(published) : version;
  const latest = compareVersionTags(`v${version}`, `v${newest}`) >= 0;
  return { latest, npm_tag: latest ? 'latest' : `release-v${version}` };
}

export function versionTagsFromRemote(output) {
  return output.trim().split('\n').filter(Boolean).map(line => {
    const match = /^[0-9a-f]{40}\trefs\/tags\/(\S+)$/.exec(line);
    if (!match) throw new Error('Invalid remote tag in the consumer channel inventory');
    return match[1];
  }).filter(tag => stableVersionTag.test(tag));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const pages = readReleasePages(process.env.GITHUB_REPOSITORY);
  const remoteTags = execFileSync('git', ['ls-remote', '--tags', '--refs', 'origin', 'v*'], {
    encoding: 'utf8', timeout: 20_000, maxBuffer: 2 * 1024 * 1024,
  });
  const channels = releaseChannels(process.env.RELEASE_VERSION, pages, versionTagsFromRemote(remoteTags));
  const output = Object.entries(channels).map(([key, value]) => `${key}=${value}\n`).join('');
  console.log(output.trim());
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, output);
}
