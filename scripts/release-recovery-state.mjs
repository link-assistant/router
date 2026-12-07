import { compareVersionTags, stableVersionTag } from './select-stable-release.mjs';

export const finalJob = 'Publish complete stable release';
export const maximumAttempts = 3;
export const retryableRunResults = new Set(['failure', 'timed_out', 'cancelled', 'stale', 'startup_failure']);
export const defects = Object.freeze({
  'v1.31.0': '4ad843299fe8de652c28422bbbde1ac210eb43fc',
  'v1.31.1': 'f5333fd5e046f808a070ecdab43d8faddf958448',
});
export const installerFix = '8f82dd70eafef68f8e085f0d6c3dabb2a16349d9';
export const affectedSerdeRelease = '582cc91caca05060a022d0cee8122978d1d15c8d';
const nativePlatforms = ['linux-amd64', 'linux-arm64', 'darwin-amd64', 'darwin-arm64'];

export function hasPatchedSerdeJson(lock) {
  const packages = [...lock.matchAll(/^\[\[package\]\]\nname = "serde_json"\nversion = "([^"\n]+)"$/gm)];
  return packages.length > 0 && packages.every(([, version]) =>
    stableVersionTag.test(`v${version}`) && compareVersionTags(`v${version}`, 'v1.0.157') >= 0);
}

export function requiredReleaseAssets(version, includeCrate = false) {
  const native = nativePlatforms.flatMap(platform =>
    ['tar.gz', 'cdx.json', 'sha256'].map(ext => `link-assistant-router-${version}-${platform}.${ext}`));
  return [...native, `link-assistant-router-${version}.tgz`,
    `link_assistant_router-${version}-py3-none-any.whl`, `link_assistant_router-${version}.tar.gz`,
    `router-contracts-${version}.tar.gz`, `router-integrations-${version}.sha256`,
    ...(includeCrate ? [`link-assistant-router-${version}.crate`] : [])];
}

export function requiredAssetGroup(version, group) {
  const names = requiredReleaseAssets(version, true);
  const prefix = platform => `link-assistant-router-${version}-${platform}.`;
  if (group === 'integrations') {
    return names.filter(name => !nativePlatforms.some(platform => name.startsWith(prefix(platform))));
  }
  if (!nativePlatforms.includes(group)) throw new Error(`Unknown release asset group ${group}`);
  return names.filter(name => name.startsWith(prefix(group)));
}

export function missingReleaseAssets(assets, version, includeCrate) {
  if (!Array.isArray(assets)) throw new Error('GitHub omitted the release asset inventory');
  const complete = new Set(assets.filter(asset => asset.state === 'uploaded' && asset.size > 0).map(asset => asset.name));
  return requiredReleaseAssets(version, includeCrate).filter(asset => !complete.has(asset));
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

export function recoveryMode({ candidate, jobs = [], taggedRun, hasRegistryRun, now = Date.now() }) {
  if (!candidate.missing.length) return 'complete';
  if (taggedRun && taggedRun.status !== 'completed') return 'pending';
  if (hasRegistryRun) return 'pending';
  const finalized = completedEntry(jobs, finalJob)?.conclusion === 'success';
  if (taggedRun && retryableRunResults.has(taggedRun.conclusion) && !finalized) {
    if (taggedRun.run_attempt > maximumAttempts) return 'exhausted';
    // GitHub only keeps a run eligible for rerun for 30 days.
    const age = now - Date.parse(taggedRun.created_at);
    if (!Number.isFinite(age) || age < 30 * 24 * 60 * 60_000) return 'rerun';
  }
  if (candidate.assetsComplete && candidate.ghcr && taggedRun && verifiedArtifactReceipt(jobs)) {
    return 'retry-registries';
  }
  return 'publish';
}
