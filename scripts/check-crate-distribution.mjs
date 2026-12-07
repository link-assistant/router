import { createHash } from 'node:crypto';
import { appendFileSync, createReadStream } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { publicMetadata } from './release-recovery-probes.mjs';
import { stableVersionTag } from './select-stable-release.mjs';

const crateName = 'link-assistant-router';

export async function checkCrateDistribution(version, hash, metadata = publicMetadata) {
  if (!stableVersionTag.test(`v${version}`) || !/^[0-9a-f]{64}$/.test(hash)) {
    throw new Error('Expected the exact crate version and source archive SHA-256');
  }
  const url = `https://crates.io/api/v1/crates/${crateName}/${version}`;
  const record = await metadata(url);
  if (record === null) return false;
  const published = record?.version;
  if (published?.crate !== crateName || published.num !== version || published.yanked !== false ||
      published.checksum !== hash) {
    throw new Error(`crates.io ${crateName}@${version} exists but does not match the verified source archive SHA-256 ${hash}`);
  }
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, archive] = process.argv.slice(2);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(archive)) hash.update(chunk);
  const present = await checkCrateDistribution(process.env.RELEASE_VERSION, hash.digest('hex'));
  if (mode === 'probe') {
    appendFileSync(process.env.GITHUB_OUTPUT, `present=${present}\n`);
  } else if (mode !== 'require' || !present) {
    throw new Error(`crates.io does not have the verified archive for ${process.env.RELEASE_VERSION}`);
  }
}
