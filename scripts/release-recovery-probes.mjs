import { execFileSync } from 'node:child_process';
import { coreReleaseAssets, missingReleaseAssets, missingUploadedAssets } from './release-recovery-state.mjs';

const requestHeaders = { 'User-Agent': 'link-assistant/router publication recovery' };

export const runGit = args => execFileSync('git', args, { encoding: 'utf8', timeout: 15_000 }).trim();

export async function publicMetadata(url, fetchImpl = fetch) {
  const response = await fetchImpl(url, {
    headers: requestHeaders, redirect: 'error', signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}; absence was not established`);
  return response.json();
}

export function imagePlatforms(reference) {
  let manifest;
  try {
    manifest = JSON.parse(execFileSync('skopeo', ['inspect', '--raw', `docker://${reference}`], {
      encoding: 'utf8', timeout: 20_000, stdio: ['ignore', 'pipe', 'pipe'],
    }));
  } catch (error) {
    if (/manifest unknown/i.test(String(error.stderr))) return null;
    throw new Error(`Cannot inspect OCI index ${reference}: ${error.stderr?.toString().trim() || error.message}`);
  }
  const linux = manifest.manifests?.filter(entry => entry.platform?.os === 'linux') ?? [];
  const platforms = linux.map(({ platform, digest }) => [platform.architecture, digest]).sort();
  if (platforms.length !== 2 || platforms[0][0] !== 'amd64' || platforms[1][0] !== 'arm64' ||
      platforms.some(([, digest]) => !/^sha256:[0-9a-f]{64}$/.test(digest))) {
    throw new Error(`${reference} exists but requires a corrected amd64/arm64 manifest`);
  }
  return platforms;
}

export async function inspectPriorityPublication(release, version, metadata = publicMetadata) {
  const missingAssets = missingUploadedAssets(release.assets, coreReleaseAssets(version));
  const [npm, crates] = await Promise.all([
    metadata(`https://registry.npmjs.org/@link-assistant%2Frouter/${version}`),
    metadata(`https://crates.io/api/v1/crates/link-assistant-router/${version}`),
  ]);
  return [
    ...(npm?.version === version && npm.dist?.integrity ? [] : ['npm']),
    ...(crates?.version?.num === version && crates.version.yanked === false ? [] : ['crates.io']),
    ...(missingAssets.length ? [`GitHub assets (${missingAssets.join(', ')})`] : []),
  ];
}

export async function inspectCorePublication(repository, release, version, {
  metadata = publicMetadata, inspect = imagePlatforms, includeCrate = false,
} = {}) {
  const missingAssets = missingReleaseAssets(release.assets, version, includeCrate);
  const [npm, pypi, crates] = await Promise.all([
    metadata(`https://registry.npmjs.org/@link-assistant%2Frouter/${version}`),
    metadata(`https://pypi.org/pypi/link-assistant-router/${version}/json`),
    metadata(`https://crates.io/api/v1/crates/link-assistant-router/${version}`),
  ]);
  const ghcr = inspect(`ghcr.io/${repository.toLowerCase()}:${version}`);
  const files = new Set(pypi?.urls?.map(row => row.filename));
  const missing = [
    ...(npm?.version === version && npm.dist?.integrity ? [] : ['npm']),
    ...(pypi?.info?.version === version && files.has(`link_assistant_router-${version}-py3-none-any.whl`) &&
        files.has(`link_assistant_router-${version}.tar.gz`) ? [] : ['PyPI']),
    ...(crates?.version?.num === version && crates.version.yanked === false ? [] : ['crates.io']),
    ...(ghcr ? [] : ['GHCR']),
    ...(missingAssets.length ? [`GitHub assets (${missingAssets.join(', ')})`] : []),
    ...(release.prerelease === false ? [] : ['stable GitHub promotion']),
  ];
  return { missing, missingAssets, assetsComplete: missingAssets.length === 0, ghcr };
}

export async function dockerMirrorMissing(image, version, ghcr, latest, metadata = publicMetadata) {
  async function matching(tag) {
    const info = await metadata(`https://hub.docker.com/v2/repositories/${image}/tags/${tag}`);
    const linux = info?.images?.filter(entry => entry.os === 'linux') ?? [];
    const platforms = linux.map(row => [row.architecture, row.digest]).sort();
    return JSON.stringify(platforms) === JSON.stringify(ghcr);
  }
  return !await matching(version) || (latest && !await matching('latest'));
}
