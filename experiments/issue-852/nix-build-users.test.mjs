import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { selectBuildUserRange } from '../../scripts/prepare-nix-build-users.mjs';

const account = (name, uid) => `${name}:x:${uid}:100:fixture:/nonexistent:/usr/sbin/nologin`;
const inventory = ['root:x:0:0:root:/root:/bin/bash', account('service', 101), account('runner', 1001)].join('\n');

test('builders use unused system IDs instead of the installer default above SYS_UID_MAX', () => {
  const policy = '# SYS_UID_MIN 100\n# SYS_UID_MAX 999\nUID_MIN 1000\n';
  assert.ok(30001 > 999, 'the original installer default reproduces the policy mismatch');
  assert.deepEqual(selectBuildUserRange(policy, inventory, 4), { first: 102, count: 8, last: 109 });
  assert.deepEqual(selectBuildUserRange('SYS_UID_MIN 200\nSYS_UID_MAX 220\nUID_MIN 1000', inventory, 8),
    { first: 200, count: 16, last: 215 });
});

test('a range containing an occupied UID is skipped in full', () => {
  const policy = 'SYS_UID_MIN 101\nSYS_UID_MAX 120\nUID_MIN 1000';
  const users = `${inventory}\n${account('other-service', 106)}`;
  assert.deepEqual(selectBuildUserRange(policy, users, 4), { first: 107, count: 8, last: 114 });
});

test('invalid policy, incomplete inventory, existing builders and insufficient space fail closed', () => {
  for (const policy of ['SYS_UID_MIN 0', 'SYS_UID_MAX 1000', 'UID_MIN 999',
    'SYS_UID_MAX 90', 'SYS_UID_MAX 110\nSYS_UID_MAX 120', 'SYS_UID_MIN nope']) {
    assert.throws(() => selectBuildUserRange(policy, inventory, 4));
  }
  for (const cores of [0, -1, 1.5, NaN, Infinity, 1000]) {
    assert.throws(() => selectBuildUserRange('', inventory, cores));
  }
  assert.throws(() => selectBuildUserRange('', '', 4), /inventory/);
  assert.throws(() => selectBuildUserRange('', 'incomplete:x:100', 4), /inventory/);
  assert.throws(() => selectBuildUserRange('', `${inventory}\n${account('nixbld1', 30001)}`, 4), /already exist/);
  assert.throws(() => selectBuildUserRange('SYS_UID_MIN 101\nSYS_UID_MAX 109',
    `${inventory}\n${account('occupied', 105)}`, 4), /No unused contiguous/);
});

test('workflow retains the verified installer, daemon, host policy and all four systems', () => {
  const source = readFileSync(new URL('../../.github/workflows/nix.yml', import.meta.url), 'utf8');
  const parsed = spawnSync('ruby', ['-rjson', '-ryaml', '-e', 'puts JSON.generate(YAML.safe_load(STDIN.read))'],
    { input: source, encoding: 'utf8' });
  assert.equal(parsed.status, 0, parsed.stderr);
  const job = JSON.parse(parsed.stdout).jobs.package;
  assert.equal(job.strategy['fail-fast'], false);
  assert.deepEqual(job.strategy.matrix.include.map(row => row.system),
    ['x86_64-linux', 'aarch64-linux', 'x86_64-darwin', 'aarch64-darwin']);
  const prepare = job.steps.findIndex(step => step.run === 'node scripts/prepare-nix-build-users.mjs');
  const installers = job.steps.filter(step => step.uses?.startsWith('cachix/install-nix-action@'));
  assert.ok(prepare >= 0 && prepare < job.steps.indexOf(installers[0]));
  assert.equal(job.steps[prepare].if, "runner.os == 'Linux'");
  assert.equal(installers.length, 2);
  for (const installer of installers) {
    assert.equal(installer.with.enable_kvm, false);
    assert.equal(installer.with.set_as_trusted_user, false);
    assert.equal(installer.with.install_options, undefined, 'preserve the complete daemon builder count');
  }
  assert.equal(installers[1].with.install_sha256,
    '6f7bf206efb54cd4941fb274930dbc74fdfc16fcb06757ef261c8d7d69cfd60e');
});
