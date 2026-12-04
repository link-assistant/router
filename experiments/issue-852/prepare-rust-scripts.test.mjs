import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { prepareRustScriptProjects } from '../../scripts/prepare-codeql-rust-scripts.mjs';

function fixture(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'router-codeql-scripts-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'scripts'));
  for (const [file, text] of Object.entries(files)) writeFileSync(join(root, 'scripts', file), text);
  return root;
}

test('script analysis uses package-only generation and retains original source bindings', { timeout: 5000 }, t => {
  const source = '#!/usr/bin/env rust-script\n//! ```cargo\n//! [dependencies]\n//! original = "1"\n//! ```\nfn main() {}\n';
  const root = fixture(t, { 'tool.rs': source, 'release-status.rs': '// shared by the actual caller\n' });
  const calls = [];
  const count = prepareRustScriptProjects(root, (binary, args) => {
    calls.push([binary, ...args]);
    writeFileSync(join(args[2], 'Cargo.toml'), '[dependencies]\noriginal = "1"\n');
  });
  assert.equal(count, 1);
  assert.deepEqual(calls, [['rust-script', '--package', '--pkg-path',
    join(root, 'scripts/.router-codeql-manifests/tool'), join(root, 'scripts/tool.rs')]]);
  assert.equal(readFileSync(join(root, 'scripts/tool.rs'), 'utf8'), source);
  assert.match(readFileSync(join(root, 'scripts/Cargo.toml'), 'utf8'), /members = \[\n  ".router-codeql-manifests\/tool",\n\]/);
  assert.match(readFileSync(join(root, 'scripts/.router-codeql-manifests/tool/Cargo.toml'), 'utf8'), /original = "1"/);
  assert.throws(() => prepareRustScriptProjects(root), /overwrite/);
});

test('a failed generator never publishes a partial analysis workspace', { timeout: 5000 }, t => {
  const root = fixture(t, { 'tool.rs': '#!/usr/bin/env rust-script\nfn main() {}\n' });
  assert.throws(() => prepareRustScriptProjects(root, () => { throw new Error('generation failed'); }), /generation failed/);
  assert.equal(existsSync(join(root, 'scripts/Cargo.toml')), false);
});

test('only the reviewed dependency-free library utility may lack main', { timeout: 5000 }, t => {
  const root = fixture(t, { 'rust-paths.rs': '#!/usr/bin/env rust-script\npub fn root() {}\n' });
  assert.equal(prepareRustScriptProjects(root, () => assert.fail('library must use its original source')), 1);
  const manifest = readFileSync(join(root, 'scripts/.router-codeql-manifests/rust-paths/Cargo.toml'), 'utf8');
  assert.ok(manifest.includes(`[lib]\npath = ${JSON.stringify(join(root, 'scripts/rust-paths.rs'))}`));
  const other = fixture(t, { 'unknown.rs': '#!/usr/bin/env rust-script\npub fn root() {}\n' });
  assert.throws(() => prepareRustScriptProjects(other), /Unreviewed/);
});

test('analysis generation refuses source symlinks', { timeout: 5000 }, t => {
  const root = fixture(t, { 'real.txt': '#!/usr/bin/env rust-script\nfn main() {}\n' });
  symlinkSync(join(root, 'scripts/real.txt'), join(root, 'scripts/tool.rs'));
  assert.throws(() => prepareRustScriptProjects(root), /ordinary Rust script/);
});
