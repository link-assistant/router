import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = file => readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), 'utf8');

test('Cargo archive caches exclude target and cannot restore oversized legacy keys', () => {
  const source = workflow('release.yml');
  const blocks = [...source.matchAll(/uses: actions\/cache\/(?:restore|save)@[^\n]+\n\s+with:\n([\s\S]*?)(?=\n      [#-]|\n  \S)/g)].map(match => match[1]);
  assert.ok(blocks.length >= 5, 'retain the Cargo source caches');
  for (const block of blocks) {
    assert.doesNotMatch(block, /^\s+target\/?$/m);
    assert.doesNotMatch(block, /\$\{\{ runner.os \}\}-cargo-(?:build-)?(?:\$|\n)/);
  }
  assert.match(source, /cargo-sources-v2-/);
  assert.match(source, /cargo-build-sources-v2-/);
  assert.match(source, /cargo test --locked --all-features --verbose --no-fail-fast/);
});

test('release verification uses the stable paginated selector', () => {
  const source = workflow('verify-releases.yml');
  assert.match(source, /run: node scripts\/select-stable-release.mjs/);
  assert.doesNotMatch(source, /gh release list[^\n]*--limit 1000/);
});

test('Rust security extraction loads the sibling fixtures used by native oracles', () => {
  const source = workflow('security.yml');
  assert.match(source, /CODEQL_EXTRACTOR_RUST_OPTION_EXTRA_INCLUDES: \$\{\{ github.workspace \}\}\/tools\/translation\/test\/fixtures/);
  assert.match(source, /language: \[rust, python, javascript-typescript, actions\]/);
  assert.match(source, /node scripts\/check-codeql-results.mjs codeql-reviewed/);
});

test('only the first normal main test attempt writes the shared compiler cache', () => {
  const source = workflow('release.yml');
  const defaultEnvironment = source.slice(source.indexOf('\nenv:\n'), source.indexOf('\njobs:\n'));
  assert.match(defaultEnvironment, /SCCACHE_GHA_RW_MODE: READ_ONLY/);
  assert.match(defaultEnvironment, /SCCACHE_MULTILEVEL_CHAIN: disk,gha/);
  assert.match(defaultEnvironment, /SCCACHE_MULTILEVEL_WRITE_ERROR_POLICY: all/);
  assert.match(defaultEnvironment, /SCCACHE_LOCAL_RW_MODE: READ_WRITE/);
  assert.match(defaultEnvironment, /SCCACHE_CACHE_SIZE: 512M/);
  const testJob = source.split('\n  test:\n')[1].split('\n  coverage:\n')[0];
  assert.match(testJob, /SCCACHE_GHA_RW_MODE: \$\{\{ github.event_name == 'push' && github.ref == 'refs\/heads\/main' && github.run_attempt == 1 && 'READ_WRITE' \|\| 'READ_ONLY' \}\}/);
  assert.equal((source.match(/SCCACHE_GHA_RW_MODE:/g) || []).length, 2);
});


test('all mutable release defaults have serialized, version-aware writers', () => {
  const source = readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8');
  for (const group of ['release-docker-channels', 'release-npm-channel', 'release-github-channel']) {
    assert.ok(source.includes(`group: ${group}\n      cancel-in-progress: false\n      queue: max`));
  }
  assert.ok(source.includes('PROMOTE_LATEST: ${{ steps.channel.outputs.latest }}'));
  assert.ok(source.includes('--provenance --tag "$NPM_RELEASE_TAG"'));
  assert.ok(source.includes('--prerelease=false --latest=false'));
  assert.ok(source.includes('ref: ${{ github.sha }}\n          path: .router-ci-tools'));
});


test('release audit installs tools in the workflow checkout before reading a tag', () => {
  const source = workflow('release.yml').split('\n  release-audit:\n')[1].split('\n  release-preflight:\n')[0];
  const install = source.indexOf('name: Install audit tools before checking out the release source');
  const checkout = source.indexOf('name: Check out the separately gated release source');
  assert.ok(install > 0 && install < checkout);
  assert.match(source.slice(install, checkout), /working-directory: \.router-ci-tools/);
  assert.match(source.slice(checkout), /path: \.router-release-source/);
  const audit = source.slice(source.indexOf("name: Audit the release's committed locks"));
  assert.match(audit, /working-directory: \.router-release-source/);
  for (const ecosystem of ['rust', 'npm', 'python']) {
    assert.ok(audit.includes(`bash ../.router-ci-tools/scripts/audit-ci-lockfiles.sh ${ecosystem} || status=1`));
  }
  assert.doesNotMatch(audit, /cargo install|npm install|pip install/);
});
