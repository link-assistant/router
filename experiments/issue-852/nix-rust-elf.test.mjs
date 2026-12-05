import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { inspectElf } from './collect-nix-rust-elf.mjs';
import { isRelevant } from '../../scripts/ci-scope.mjs';

function fixture() {
  // An independently laid-out ELF64 object with four section headers and
  // symbols covering a real section, an invalid ordinary index and reservations.
  const bytes = Buffer.alloc(512);
  Buffer.from('7f454c4602010100', 'hex').copy(bytes);
  bytes.writeUInt16LE(1, 16); // ET_REL
  bytes.writeUInt16LE(62, 18); // EM_X86_64
  bytes.writeUInt32LE(1, 20);
  bytes.writeBigUInt64LE(256n, 40);
  bytes.writeUInt16LE(64, 52);
  bytes.writeUInt16LE(64, 58);
  bytes.writeUInt16LE(4, 60);
  bytes.writeUInt16LE(1, 62);
  const sections = Buffer.from('\0.symtab\0.strtab\0.shstrtab\0');
  sections.copy(bytes, 64);
  Buffer.from('\0fixture\0').copy(bytes, 96);
  const section = (index, name, type, offset, size, link = 0, stride = 0) => {
    const start = 256 + index * 64;
    bytes.writeUInt32LE(name, start);
    bytes.writeUInt32LE(type, start + 4);
    bytes.writeBigUInt64LE(BigInt(offset), start + 24);
    bytes.writeBigUInt64LE(BigInt(size), start + 32);
    bytes.writeUInt32LE(link, start + 40);
    bytes.writeBigUInt64LE(BigInt(stride), start + 56);
  };
  section(1, 17, 3, 64, sections.length);
  section(2, 9, 3, 96, 9);
  section(3, 1, 2, 128, 120, 2, 24);
  [0, 2, 48, 0xfff1, 0xffff].forEach((index, ordinal) => {
    bytes.writeUInt32LE(1, 128 + ordinal * 24);
    bytes.writeUInt16LE(index, 128 + ordinal * 24 + 6);
  });
  return bytes;
}

test('ELF evidence identifies the actual symbol ordinal separately from its invalid section index', () => {
  const directory = mkdtempSync(join(tmpdir(), 'router-elf-fixture-'));
  try {
    const path = join(directory, 'fixture.so');
    const bytes = fixture();
    writeFileSync(path, bytes);
    const report = inspectElf(path);
    assert.equal(report.sectionCount, 4);
    assert.equal(report.symbolCount, 5);
    assert.equal(report.sha256, createHash('sha256').update(bytes).digest('hex'));
    assert.deepEqual(report.invalidSymbols, [{ table: '.symtab', ordinal: 2, name: 'fixture', sectionIndex: 48 }]);
    assert.deepEqual(readFileSync(path), bytes, 'inspection must preserve every original byte');
    bytes.writeUInt16LE(0, 60); // The ELF extended-count form uses section zero.
    bytes.writeBigUInt64LE(4n, 256 + 32);
    writeFileSync(path, bytes);
    assert.equal(inspectElf(path).sectionCount, 4);
    bytes.writeBigUInt64LE(4096n, 40);
    writeFileSync(path, bytes);
    assert.throws(() => inspectElf(path), /extent/);
    assert.deepEqual(readFileSync(path), bytes);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('the evidence CLI refuses local collection before inspecting host files', () => {
  const directory = mkdtempSync(join(tmpdir(), 'router-elf-cli-'));
  try {
    const output = join(directory, 'nix-rust-elf.json');
    const result = spawnSync(process.execPath, [new URL('./collect-nix-rust-elf.mjs', import.meta.url).pathname, output],
      { encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: 'false', RUNNER_TEMP: directory } });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /limited to the x86_64 Linux CI/);
    assert.equal(existsSync(output), false);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('Nix retains its complete checks and adds Linux ELF metadata evidence afterward', () => {
  const source = readFileSync(new URL('../../.github/workflows/nix.yml', import.meta.url), 'utf8');
  assert.ok(source.indexOf('collect-nix-rust-elf.mjs') > source.indexOf('nix run --no-update-lock-file .#with-router -- --help'));
  assert.match(source, /if: runner.os == 'Linux' && runner.arch == 'X64'/);
  assert.match(source, /path: \$\{\{ runner.temp \}\}\/nix-rust-elf.json/);
  assert.match(source, /if-no-files-found: error/);
  for (const path of ['experiments/issue-852/collect-nix-rust-elf.mjs', 'experiments/issue-852/nix-rust-elf.test.mjs']) {
    assert.equal(isRelevant('nix.yml', [{ path }], 'pull_request'), true);
    assert.equal(isRelevant('workflows.yml', [{ path }], 'pull_request'), true);
  }
});
