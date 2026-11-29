import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import TOML from '@iarna/toml';

const root = fileURLToPath(new URL('../../', import.meta.url));
const firstPatchedRelease = '2.5.9';
const minimum = firstPatchedRelease.split('.').map(Number);

function isPatchedRelease(version) {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(version);
  if (!match) return false;

  const components = match.slice(1).map(Number);
  for (const [index, lowerBound] of minimum.entries()) {
    if (components[index] !== lowerBound) return components[index] > lowerBound;
  }
  return true;
}

function unpatchedUrlVersions(packages) {
  return packages
    .filter(({ name, version }) => name === 'url' && !isPatchedRelease(version))
    .map(({ version }) => version);
}

test('the RUSTSEC-2026-0592 check catches vulnerable url versions alongside patched ones', { timeout: 1000 }, () => {
  const packages = [
    { name: 'url', version: '2.5.8' },
    { name: 'url', version: '2.5.9-alpha.1' },
    { name: 'url', version: firstPatchedRelease },
    { name: 'url', version: '2.5.10+build.1' },
    { name: 'url', version: '2.6.0' },
    { name: 'url', version: '3.0.0' },
    { name: 'form_urlencoded', version: '1.2.2' },
  ];
  assert.deepEqual(unpatchedUrlVersions(packages), ['2.5.8', '2.5.9-alpha.1']);
});

test('tracked Cargo lockfiles use patched url releases', { timeout: 10000 }, () => {
  // Historical lockfiles under docs are snapshots of earlier repository states.
  const lockfiles = execFileSync('git', [
    'ls-files', '-z', '--', ':(glob)**/Cargo.lock', ':(exclude,glob)docs/**',
  ], { cwd: root, encoding: 'utf8', timeout: 5000 }).split('\0').filter(Boolean);
  assert.ok(lockfiles.includes('Cargo.lock'), 'expected the workspace Cargo.lock');

  const affected = [];
  for (const lockfile of lockfiles) {
    const { package: packages = [] } = TOML.parse(readFileSync(join(root, lockfile), 'utf8'));
    for (const version of unpatchedUrlVersions(packages)) {
      affected.push(`${lockfile} resolves url ${version}`);
    }
  }
  assert.equal(affected.length, 0, [
    `RUSTSEC-2026-0592 requires url ${firstPatchedRelease} or newer`,
    ...affected,
  ].join('\n'));
});
