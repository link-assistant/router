import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { githubRecoveryApi } from './release-recovery-api.mjs';
import { requiredAssetGroup } from './release-recovery-state.mjs';
import { stableVersionTag } from './select-stable-release.mjs';

const { RELEASE_VERSION: version, RELEASE_COMMIT: sha, GITHUB_REPOSITORY: repository } = process.env;
const [mode, dir, group] = process.argv.slice(2);
const tag = `v${version}`;
const { api, pages, requireTag } = githubRecoveryApi();
if (!stableVersionTag.test(tag) || !/^[0-9a-f]{40}$/.test(sha) ||
    !['dist', 'dist-integrations', 'dist-crate', 'dist-npm'].includes(dir)) {
  throw new Error('Expected the immutable tagged release and its packaging directory');
}
await requireTag(tag, sha);
const release = await api(`releases/tags/${tag}`);
if (release?.tag_name !== tag || release.draft !== false || !Number.isSafeInteger(release.id)) {
  throw new Error(`The established release for ${tag} could not be resolved`);
}
const assets = await pages(`releases/${release.id}/assets`);
const gh = args => execFileSync('gh', args, { stdio: 'inherit', timeout: 240_000 });
const complete = asset => asset?.state === 'uploaded' && asset.size > 0;
const recognizedIncomplete = asset => asset?.state === 'starter' || (asset?.state === 'uploaded' && asset.size === 0);
const existing = name => assets.find(asset => asset.name === name);

async function sha256(name) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(join(dir, name))) hash.update(chunk);
  return hash.digest('hex');
}

if (mode === 'prepare') {
  if (dir !== (group === 'integrations' ? 'dist-integrations' : 'dist')) {
    throw new Error('Asset group does not match the packaging directory');
  }
  const expected = requiredAssetGroup(version, group).sort();
  const checksum = expected.find(name => name.endsWith('.sha256'));
  mkdirSync(dir, { recursive: true });
  const download = mkdtempSync(join(tmpdir(), 'router-release-assets-'));
  try {
    for (const name of expected.filter(name => complete(existing(name)))) {
      gh(['release', 'download', tag, '--repo', repository, '--pattern', name, '--dir', download]);
      const retained = join(download, name);
      gh(['attestation', 'verify', retained, '--repo', repository, '--source-ref', `refs/tags/${tag}`, '--source-digest', sha]);
      copyFileSync(retained, join(dir, name));
    }
  } finally {
    rmSync(download, { recursive: true, force: true });
  }
  if (complete(existing(checksum))) {
    for (const line of readFileSync(join(dir, checksum), 'utf8').trimEnd().split('\n')) {
      const match = /^([0-9a-f]{64})  ([a-zA-Z0-9_.-]+)$/.exec(line);
      if (!match || match[2] === checksum || !expected.includes(match[2]) || await sha256(match[2]) !== match[1]) {
        throw new Error(`Cannot reproduce bytes described by the attested ${checksum}: ${line}`);
      }
    }
  } else {
    const rows = await Promise.all(expected.filter(name => name !== checksum).map(async name => `${await sha256(name)}  ${name}\n`));
    writeFileSync(join(dir, checksum), rows.join(''));
  }
} else if (mode === 'upload') {
  const local = readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isFile() && /^[a-zA-Z0-9_.-]+$/.test(entry.name)).map(entry => entry.name).sort();
  if (dir === 'dist-crate' || dir === 'dist-npm') {
    const [expected] = requiredAssetGroup(version, dir.slice('dist-'.length));
    if (local.length !== 1 || local[0] !== expected) throw new Error(`Expected exactly ${expected} in ${dir}`);
  }
  for (const name of [...local.filter(file => !file.endsWith('.sha256')), ...local.filter(file => file.endsWith('.sha256'))]) {
    const asset = existing(name);
    if (complete(asset)) continue;
    if (asset) {
      if (!recognizedIncomplete(asset) || !Number.isSafeInteger(asset.id)) throw new Error(`Cannot replace ${tag} asset ${name} in state ${asset.state}`);
      const endpoint = `releases/assets/${asset.id}`;
      const current = await api(endpoint, { allowMissing: true });
      if (current) {
        if (current.name !== name || !recognizedIncomplete(current)) throw new Error(`Release asset ${name} changed during recovery`);
        await api(endpoint, { method: 'DELETE' });
      }
    }
    gh(['release', 'upload', tag, '--repo', repository, join(dir, name)]);
  }
} else {
  throw new Error('Expected the prepare or upload asset phase');
}
