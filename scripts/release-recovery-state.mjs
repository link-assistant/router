import { compareVersionTags, stableVersionTag } from './select-stable-release.mjs';

export const finalJob = 'Publish complete stable release';
export const maximumAttempts = 3;
export const retryableRunResults = new Set(['failure', 'timed_out', 'cancelled', 'stale', 'startup_failure']);
export const defects = Object.freeze({
  'v1.31.0': '4ad843299fe8de652c28422bbbde1ac210eb43fc',
  'v1.31.1': 'f5333fd5e046f808a070ecdab43d8faddf958448',
});
export const installerFix = '8f82dd70eafef68f8e085f0d6c3dabb2a16349d9';
const nativePlatforms = ['linux-amd64', 'linux-arm64', 'darwin-amd64', 'darwin-arm64'];

export function hasImageIndexArgumentDefect(workflow) {
  const command = /^[\t ]*(?:(?:-[\t ]+)?run:[\t ]+)?rust-script[\t ]+(?:\.\/)?(?:\.router-ci-tools\/)?scripts\/check-release-provenance\.rs[\t ]+([^\r\n]*)/gm;
  for (const [, args] of workflow.replace(/\\\r?\n/g, '').matchAll(command)) {
    // The release workflow uses literal command options. Keep quoted values
    // together and stop at the end of this shell command.
    const words = [];
    for (const [word] of args.matchAll(/(?:"[^"]*"|'[^']*'|[^\s"';&|<>])+|[;&|<>]/g)) {
      if (/^[#;&|<>]/.test(word)) break;
      words.push(word.replace(/^(?:"(.*)"|'(.*)')$/, '$1$2'));
    }
    let comparing = false;
    let imageCount = 0;
    for (let index = 0; index < words.length; index++) {
      switch (words[index]) {
        case '--match-image-indexes': comparing = true; break;
        case '--image': {
          const value = words[++index];
          if (value && !value.startsWith('--')) imageCount++;
          break;
        }
        case '--asset-dir':
        case '--expected-commit':
        case '--release-version':
        case '--repository': index++; break;
      }
    }
    if (comparing && imageCount < 2) return true;
  }
  return false;
}

export function supersedingStableTag(release, stableTags) {
  const markers = String(release.body ?? '').matchAll(/^<!-- router-superseded:(v\d+\.\d+\.\d+) -->$/gm);
  for (const [, tag] of markers) {
    if (stableTags.has(tag) && compareVersionTags(tag, release.tag_name) > 0) return tag;
  }
}

export function supersededReleaseBody(body, note, changelogUrl) {
  const limit = 125_000;
  const prefix = `${note}\n\n`;
  const original = Buffer.from(body ?? '');
  if (Buffer.byteLength(prefix) + original.length <= limit) return prefix + original.toString();

  const suffix = `\n\n[Read the complete changelog at this tag](${changelogUrl}).`;
  let end = limit - Buffer.byteLength(prefix + suffix);
  while ((original[end] & 0xc0) === 0x80) end--;
  return prefix + original.subarray(0, end).toString().trimEnd() + suffix;
}

function serdeJsonVersions(lock) {
  return [...lock.matchAll(/^\[\[package\]\]\r?\nname = "serde_json"\r?\nversion = "([^"\n]+)"\r?$/gm)].map(([, version]) => `v${version}`);
}

export function hasPatchedSerdeJson(lock) {
  const versions = serdeJsonVersions(lock);
  return versions.length > 0 && versions.every(version =>
    stableVersionTag.test(version) && compareVersionTags(version, 'v1.0.157') >= 0);
}

export function serdeJsonReleaseDefect(lock) {
  const affected = serdeJsonVersions(lock).filter(version => stableVersionTag.test(version) &&
    compareVersionTags(version, 'v1.0.29') >= 0 && compareVersionTags(version, 'v1.0.157') < 0);
  if (!affected.length) return null;
  const advisories = affected.some(version => compareVersionTags(version, 'v1.0.131') >= 0)
    ? 'RUSTSEC-2026-0649 and RUSTSEC-2026-0650' : 'RUSTSEC-2026-0650';
  return `Immutable serde_json pin ${[...new Set(affected)].map(version => version.slice(1)).join(', ')} fails ${advisories} (fixed in 1.0.157)`;
}

export function releaseCommitParent(description, version) {
  const [parent, author, subject] = description.trimEnd().split('\n');
  if (/^[0-9a-f]{40}$/.test(parent) && author === 'github-actions[bot]@users.noreply.github.com' &&
      subject === `chore: release v${version}`) return parent;
}

export const publishesCrateAsset = source => source.includes('name: Package the exact crates.io source archive');
export const publishesCoreFirst = source => /^  publish-crate:[\t ]*\r?$/m.test(source);

export function coreReleaseAssets(version) {
  return [`link-assistant-router-${version}.crate`, `link-assistant-router-${version}.tgz`];
}

function integrationAssets(version, includeCrate) {
  return [`link-assistant-router-${version}.tgz`,
    `link_assistant_router-${version}-py3-none-any.whl`, `link_assistant_router-${version}.tar.gz`,
    `router-contracts-${version}.tar.gz`, `router-integrations-${version}.sha256`,
    ...(includeCrate ? [`link-assistant-router-${version}.crate`] : [])];
}

export function declaredReleaseAssets(tag, workflow) {
  const nativeJob = /^  publish-release-artifacts:[\t ]*\r?\n((?: +[^\n]*\n|\r?\n)*)/m.exec(workflow)?.[1];
  if (!nativeJob) return [];
  // The earlier matrix declared only an architecture. The archive had a
  // Linux suffix while its checksum and SBOM had no operating-system suffix.
  const matrix = [...nativeJob.matchAll(/^          - (?:os: (linux|darwin)\r?\n            )?arch: (amd64|arm64)\r?$/gm)];
  if (!matrix.length) throw new Error(`Cannot determine the native release matrix for ${tag}`);
  const version = tag.slice(1);
  const prefix = `link-assistant-router-${version}`;
  const assets = matrix.flatMap(([, os, arch]) => {
    const platform = os ? `${os}-${arch}` : arch;
    return [`${prefix}-${os ?? 'linux'}-${arch}.tar.gz`, `${prefix}-${platform}.cdx.json`, `${prefix}-${platform}.sha256`];
  });
  if (/^  publish-integration-artifacts:[\t ]*\r?$/m.test(workflow)) {
    assets.push(...integrationAssets(version, publishesCrateAsset(workflow)));
  }
  return assets;
}

export function requiredReleaseAssets(version, includeCrate = false) {
  const native = nativePlatforms.flatMap(platform =>
    ['tar.gz', 'cdx.json', 'sha256'].map(ext => `link-assistant-router-${version}-${platform}.${ext}`));
  return [...native, ...integrationAssets(version, includeCrate)];
}

export function requiredAssetGroup(version, group) {
  if (group === 'crate') return [coreReleaseAssets(version)[0]];
  if (group === 'npm') return [coreReleaseAssets(version)[1]];
  const names = requiredReleaseAssets(version, true);
  const prefix = platform => `link-assistant-router-${version}-${platform}.`;
  if (group === 'integrations') {
    return names.filter(name => !nativePlatforms.some(platform => name.startsWith(prefix(platform))));
  }
  if (!nativePlatforms.includes(group)) throw new Error(`Unknown release asset group ${group}`);
  return names.filter(name => name.startsWith(prefix(group)));
}

export function missingReleaseAssets(assets, version, includeCrate) {
  return missingUploadedAssets(assets, requiredReleaseAssets(version, includeCrate));
}

export function completeUpload(asset) {
  return asset?.state === 'uploaded' && Number.isSafeInteger(asset.size) && asset.size > 0;
}

export function missingUploadedAssets(assets, required) {
  if (!Array.isArray(assets)) throw new Error('GitHub omitted the release asset inventory');
  const complete = new Set(assets.filter(completeUpload).map(asset => asset.name));
  return required.filter(asset => !complete.has(asset));
}

export function publicationCandidates(releases, mergedTags, exactTag) {
  const candidates = new Map();
  for (const release of releases) {
    const tag = release?.tag_name;
    if (release?.draft !== false || !stableVersionTag.test(tag) || !mergedTags.has(tag)) continue;
    if (candidates.has(tag)) throw new Error(`Duplicate GitHub release for ${tag}`);
    candidates.set(tag, release);
  }
  return [...candidates.values()].filter(release => !exactTag || release.tag_name === exactTag)
    .sort((left, right) => compareVersionTags(right.tag_name, left.tag_name));
}

function completedEntry(entries, name) {
  const matching = entries.filter(entry => entry.name === name);
  return matching.length === 1 && matching[0].status === 'completed' ? matching[0] : undefined;
}

function verifiedArtifactReceipt(jobs) {
  const provenance = completedEntry(jobs, 'Verify published release provenance');
  const lifecycle = completedEntry(jobs, 'Verify macOS client lifecycle');
  if (provenance?.conclusion !== 'success') return false;
  const policy = 'Record disabled macOS lifecycle policy';
  const provenanceSteps = provenance.steps ?? [];
  if (provenanceSteps.some(step => step.name === policy)) {
    return completedEntry(provenanceSteps, policy)?.conclusion === 'success' && lifecycle?.conclusion === 'skipped';
  }
  if (lifecycle?.conclusion !== 'success') return false;
  const steps = lifecycle.steps ?? [];
  const result = name => completedEntry(steps, name)?.conclusion;
  const remote = 'Exercise shipped host CLI against the forwarded router';
  const configuration = 'Check remote macOS lifecycle configuration';
  if (!steps.some(step => step.name === configuration)) return result(remote) === 'success';
  const remoteResult = result(remote);
  return result('Download and verify the published darwin-arm64 asset') === 'success' &&
    result('Exercise shipped host CLI against the local fixture') === 'success' &&
    result(configuration) === 'success' &&
    (remoteResult === 'success' || remoteResult === 'skipped') &&
    result('Forward the remote router to a localhost port') === remoteResult;
}

export function recoveryMode({ candidate, jobs = [], taggedRun, hasRegistryRun, coreFirst = false, now = Date.now() }) {
  if (!candidate.missing.length) return 'complete';
  if (taggedRun && taggedRun.status !== 'completed') return 'pending';
  if (hasRegistryRun) return 'pending';
  const finalized = completedEntry(jobs, finalJob)?.conclusion === 'success';
  if (taggedRun && retryableRunResults.has(taggedRun.conclusion) && (!finalized || coreFirst)) {
    if (taggedRun.run_attempt > maximumAttempts) return 'exhausted';
    // GitHub only keeps a run eligible for rerun for 30 days.
    const age = now - Date.parse(taggedRun.created_at);
    if (!Number.isFinite(age) || age < 30 * 24 * 60 * 60_000) return 'rerun';
  }
  if (!coreFirst && candidate.assetsComplete && candidate.ghcr && taggedRun && verifiedArtifactReceipt(jobs)) {
    return 'retry-registries';
  }
  return 'publish';
}
