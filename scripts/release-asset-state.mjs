import { appendFileSync } from 'node:fs';
import { githubRecoveryApi } from './release-recovery-api.mjs';
import { requiredReleaseAssets } from './release-recovery-state.mjs';
import { stableVersionTag } from './select-stable-release.mjs';

const { RELEASE_VERSION: version, RELEASE_COMMIT: sha, GITHUB_OUTPUT: output } = process.env;
const tag = `v${version}`;
const [group] = process.argv.slice(2);
if (!stableVersionTag.test(tag) || !/^[0-9a-f]{40}$/.test(sha) ||
    !['linux-amd64', 'linux-arm64', 'darwin-amd64', 'darwin-arm64', 'integrations'].includes(group)) {
  throw new Error('Release asset discovery requires an exact tag, commit and packaging group');
}
const { api, pages, requireTag } = githubRecoveryApi();
await requireTag(tag, sha);
const release = await api(`releases/tags/${tag}`);
if (release?.tag_name !== tag || release.draft !== false || !Number.isSafeInteger(release.id)) {
  throw new Error(`The established release for ${tag} could not be resolved`);
}
const expected = requiredReleaseAssets(version).filter(name => {
  const native = /^link-assistant-router-.+-(linux|darwin)-(amd64|arm64)\./.test(name);
  return group === 'integrations' ? !native : native && name.includes(`-${group}.`);
});
if (group === 'integrations') expected.push(`link-assistant-router-${version}.crate`);
const assets = await pages(`releases/${release.id}/assets`);
const missing = expected.filter(name => !assets.some(asset => asset.name === name && asset.state === 'uploaded' && asset.size > 0));
appendFileSync(output, `complete=${missing.length === 0}\n`);
console.log(missing.length ? `Assets still required for ${tag}: ${missing.join(', ')}` : `Complete ${group} upload already exists for ${tag}. The provenance job revalidates it.`);
