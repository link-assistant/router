import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { readReleasePages, selectStableRelease } from './select-stable-release.mjs';

// Recovery may publish an older exact version. It must not move consumer
// defaults backward. Call under the registry's serialized writer slot.
export function releaseChannels(version, pages) {
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version ?? '')) throw new Error('Invalid release version');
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
  const exists = published.flat().some(row => row?.draft === false &&
    /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(row.tag_name));
  const newest = exists ? selectStableRelease(published) : version;
  const candidate = version.split('.').map(BigInt), current = newest.split('.').map(BigInt);
  let latest = true;
  for (let index = 0; index < 3; index++) {
    if (candidate[index] !== current[index]) { latest = candidate[index] > current[index]; break; }
  }
  return { latest, npm_tag: latest ? 'latest' : `release-v${version}` };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const channels = releaseChannels(process.env.RELEASE_VERSION, readReleasePages(process.env.GITHUB_REPOSITORY));
  const output = Object.entries(channels).map(([key, value]) => `${key}=${value}\n`).join('');
  console.log(output.trim());
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, output);
}
