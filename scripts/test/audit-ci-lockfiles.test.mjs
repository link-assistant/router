import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../audit-ci-lockfiles.sh', import.meta.url));

test('Rust locks use the workflow audit policy and preserve every failing receipt', { timeout: 10_000 }, () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'router-audit-locks-'));
  try {
    const snapshot = path.join(directory, 'snapshot');
    const policy = path.join(directory, '.cargo', 'audit.toml');
    const calls = path.join(directory, 'calls');
    const bin = path.join(directory, 'bin');
    fs.mkdirSync(bin);
    fs.mkdirSync(path.dirname(policy));
    fs.writeFileSync(policy, '[output]\ndeny = ["warnings"]\n');
    fs.writeFileSync(path.join(bin, 'cargo'), `#!/bin/bash
[[ "$1" == audit && "$2" == --file && -f "$3" ]] || exit 2
grep -Fq 'deny = ["warnings"]' .cargo/audit.toml || exit 2
printf '%s\n' "$3" >> calls
[[ "$3" != "$ROUTER_AUDIT_INPUTS/Cargo.lock" ]]
`, { mode: 0o755 });
    const locks = [
      'Cargo.lock',
      'rust/fuzz/Cargo.lock',
      'experiments/issue-725/test-sharder/Cargo.lock',
      'scripts/ci/cargo-tools/cargo-audit/Cargo.lock',
      'scripts/ci/cargo-tools/rust-script/Cargo.lock',
    ].map(lock => path.join(snapshot, lock));
    for (const lock of locks) {
      fs.mkdirSync(path.dirname(lock), { recursive: true });
      fs.writeFileSync(lock, '');
    }
    const audit = () => spawnSync('bash', [script, 'rust'], {
      cwd: directory, encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, ROUTER_AUDIT_INPUTS: snapshot },
    });
    const result = audit();
    assert.equal(result.status, 1, result.stderr);
    assert.deepEqual(fs.readFileSync(calls, 'utf8').trim().split('\n'), locks);

    fs.rmSync(policy);
    fs.rmSync(calls);
    const missingPolicy = audit();
    assert.equal(missingPolicy.status, 1);
    assert.match(missingPolicy.stderr, /Missing required audit policy/);
    assert.equal(fs.existsSync(calls), false);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
