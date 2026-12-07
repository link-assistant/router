import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const script = fileURLToPath(new URL('../../scripts/upload-release-asset-group.mjs', import.meta.url));
const repository = 'link-assistant/router';
const version = '1.31.2';
const sha = 'a'.repeat(40);
const tag = `v${version}`;
const prefix = `link-assistant-router-${version}-linux-amd64`;
const archive = `${prefix}.tar.gz`;
const sbom = `${prefix}.cdx.json`;
const checksum = `${prefix}.sha256`;
const digest = value => createHash('sha256').update(value).digest('hex');

test('a retried asset group preserves attested bytes and uploads the checksum last', { timeout: 10_000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'router-release-assets-test-'));
  const calls = join(directory, 'calls');
  const stored = join(directory, 'stored');
  const local = join(directory, 'dist');
  const retained = 'previously published archive';
  const newSbom = 'recovered CycloneDX document';
  mkdirSync(stored);
  mkdirSync(local);
  writeFileSync(join(stored, archive), retained);
  writeFileSync(join(local, archive), 'rebuilt archive with different bytes');
  writeFileSync(join(local, sbom), newSbom);
  writeFileSync(join(local, checksum), 'rebuilt checksum');
  writeFileSync(join(directory, 'gh'), `#!/usr/bin/env bash
set -euo pipefail
case "$1 $2" in
  'release download') cp -- "stored/$7" "$9/$7" ;;
  'attestation verify')
    [[ "$7" == refs/tags/${tag} && "$9" == ${sha} ]]
    cmp -- "$3" "stored/\${3##*/}"
    printf 'verify %s\n' "\${3##*/}" >> calls ;;
  'release upload')
    cp -- "$6" "stored/\${6##*/}"
    printf 'upload %s\n' "\${6##*/}" >> calls ;;
  *) exit 99 ;;
esac
`, { mode: 0o700 });

  const incomplete = { id: 2, name: sbom, state: 'starter', size: 0 };
  let deleted = false;
  const server = createServer((request, response) => {
    const root = `/repos/${repository}`;
    const path = new URL(request.url, 'http://127.0.0.1').pathname;
    let result;
    if (path === `${root}/commits/refs/tags/${tag}`) result = { sha };
    if (path === `${root}/releases/tags/${tag}`) result = { tag_name: tag, id: 8, draft: false };
    if (path === `${root}/releases/8/assets`) {
      result = [archive, sbom, checksum].flatMap((name, index) => {
        if (existsSync(join(stored, name))) return [{ id: index + 1, name, state: 'uploaded', size: 1 }];
        return name === sbom && !deleted ? [incomplete] : [];
      });
    }
    if (path === `${root}/releases/assets/2` && !deleted) {
      if (request.method === 'DELETE') {
        deleted = true;
        appendFileSync(calls, `delete ${sbom}\n`);
        response.writeHead(204).end();
        return;
      }
      result = incomplete;
    }
    response.writeHead(result === undefined ? 404 : 200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(result ?? {}));
  });

  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const command = (...args) => execute(process.execPath, [script, ...args], {
      cwd: directory,
      timeout: 3000,
      env: {
        PATH: [directory, process.env.PATH].join(delimiter),
        GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`, GITHUB_REPOSITORY: repository, GH_TOKEN: 'fixture',
        RELEASE_VERSION: version, RELEASE_COMMIT: sha,
      },
    });
    await command('prepare', 'dist', checksum);
    assert.equal(readFileSync(join(local, archive), 'utf8'), retained);
    assert.equal(readFileSync(join(local, checksum), 'utf8'), `${digest(newSbom)}  ${sbom}\n${digest(retained)}  ${archive}\n`);

    await command('upload', 'dist');
    await command('upload', 'dist');
    assert.equal(readFileSync(join(stored, archive), 'utf8'), retained);
    assert.equal(readFileSync(calls, 'utf8'), `verify ${archive}\ndelete ${sbom}\nupload ${sbom}\nupload ${checksum}\n`);
  } finally {
    await new Promise(resolve => server.close(resolve));
    rmSync(directory, { recursive: true, force: true });
  }
});
