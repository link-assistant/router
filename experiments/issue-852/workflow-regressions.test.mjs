import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';

const workflow = file => readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), 'utf8');

test('explicit benchmark steps preserve the complete original reusable workflow semantics', () => {
  // Frozen exact predecessor from 5e7799f26; Ruby's independent YAML parser
  // expands aliases before comparing every job, command, condition and bound.
  const original = gunzipSync(readFileSync(new URL('./manual-development-original.yml.gz', import.meta.url))).toString('utf8');
  const current = workflow('javascript-manual-development.yml');
  assert.doesNotMatch(current, /^\s+- [*&](?:prepare|apply)-benchmark-base-compiler/m);
  const receiptInput = `      evidence-scope:
        description: Optional workflow profile for distinct receipts in a shared PR run
        type: string
`;
  const receiptScope = "${{ inputs.evidence-scope && format('{0}-', inputs.evidence-scope) || '' }}";
  const receiptName = 'node-case-deadlines-${{ github.job }}-';
  assert.ok(current.includes(receiptInput));
  assert.ok(current.includes(`${receiptName}${receiptScope}`));
  const benchmarkWorkflow = current.replace(receiptInput, '').replace(`${receiptName}${receiptScope}`, receiptName);
  const result = spawnSync('ruby', ['-rjson', '-ryaml', '-e',
    'puts JSON.generate(JSON.parse(STDIN.read).map { |s| YAML.safe_load(s, aliases: true) })'], {
    input: JSON.stringify([original, benchmarkWorkflow]), encoding: 'utf8', timeout: 5000,
  });
  assert.equal(result.status, 0, result.stderr);
  const [before, after] = JSON.parse(result.stdout);
  // Superseded PR runs skip the aggregate. Compare every other field with
  // the frozen predecessor, including the aggregate's result checks.
  assert.equal(before.jobs.complete.if, '${{ always() }}');
  before.jobs.complete.if = "${{ always() && (github.event_name != 'pull_request' || !cancelled()) }}";
  assert.deepEqual(after, before);
});

test('single-file mutation dispatch replaces the configured file list while retaining policy', () => {
  const result = spawnSync('python3', ['-W', 'error::ResourceWarning', 'experiments/issue-852/test-mutation-target.py'], {
    cwd: new URL('../..', import.meta.url), encoding: 'utf8', timeout: 10000,
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const source = workflow('mutants.yml');
  assert.match(source, /python3 scripts\/prepare-mutation-target.py "\$ONLY_FILE" "\$RUNNER_TEMP\/only-file-mutants.toml"/);
  assert.match(source, /args\+=\(--config "\$RUNNER_TEMP\/only-file-mutants.toml"\)/);
  assert.doesNotMatch(source, /args\+=\(--file|--no-config/);
  assert.match(source, /args\+=\(--in-diff "\$RUNNER_TEMP\/pr.diff"\)/);
  assert.match(source, /fail-fast: false/);
});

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

test('Rust security extraction loads the complete sibling translation source closure', () => {
  const source = workflow('security.yml');
  assert.match(source, /CODEQL_EXTRACTOR_RUST_OPTION_EXTRA_INCLUDES: \$\{\{ github.workspace \}\}\/tools\/translation\n/);
  assert.match(source, /language: \[rust, python, javascript-typescript, actions\]/);
  assert.match(source, /node scripts\/check-codeql-results.mjs codeql-results/);
});

test('the actual CodeQL gate rejects original findings omitted from a PR upload', { timeout: 10000 }, () => {
  const parsed = spawnSync('ruby', ['-rjson', '-ryaml', '-e', 'puts JSON.generate(YAML.safe_load(STDIN.read))'], {
    input: workflow('security.yml'), encoding: 'utf8', timeout: 5000,
  });
  assert.equal(parsed.status, 0, parsed.stderr);
  const job = JSON.parse(parsed.stdout).jobs.codeql;
  assert.equal(job.env.CODEQL_ACTION_DIFF_INFORMED_QUERIES, 'false');
  assert.equal(job.env.CODEQL_EXTRACTOR_JAVASCRIPT_ALLOW_MINIFIED_FILES, 'true');
  const command = job.steps.find(step => step.id === 'result-gate').run;
  const root = mkdtempSync(join(tmpdir(), 'codeql-original-gate-'));
  const report = results => JSON.stringify({ version: '2.1.0', runs: [{
    tool: { driver: { name: 'CodeQL' } }, invocations: [{ executionSuccessful: true }], results,
  }] });
  try {
    for (const dir of ['scripts', '.github/codeql', 'codeql-results', 'codeql-reviewed', 'router-codeql-interpretation']) {
      mkdirSync(join(root, dir), { recursive: true });
    }
    copyFileSync(new URL('../../scripts/check-codeql-results.mjs', import.meta.url), join(root, 'scripts/check-codeql-results.mjs'));
    writeFileSync(join(root, '.github/codeql/accepted-findings.json'), '[]');
    writeFileSync(join(root, 'router-codeql-interpretation/interpret.log'),
      '[2026-12-04 22:37:49] [DETAILS] database interpret-results> Exported results to SARIF.\n');
    writeFileSync(join(root, 'codeql-reviewed/upload.sarif'), report([]));
    const original = join(root, 'codeql-results/actions.sarif');
    writeFileSync(original, report([{ ruleId: 'fixture/outside-pr-diff', message: { text: 'Original finding removed from upload' } }]));
    const gate = (runCommand = command) => spawnSync('bash', ['-eu', '-c', runCommand], {
      cwd: root, env: { ...process.env, RUNNER_TEMP: root }, encoding: 'utf8', timeout: 5000,
    });
    // Exact 26e666dc8 predecessor: an empty filtered upload hid this finding.
    const predecessor = gate('node scripts/check-codeql-results.mjs codeql-reviewed .github/codeql/accepted-findings.json "$RUNNER_TEMP/router-codeql-interpretation"');
    assert.equal(predecessor.status, 0, predecessor.stdout + predecessor.stderr);
    const refused = gate();
    assert.equal(refused.status, 1, refused.stdout + refused.stderr);
    assert.match(refused.stderr, /fixture\/outside-pr-diff/);
    writeFileSync(original, report([]));
    const clean = gate();
    assert.equal(clean.status, 0, clean.stdout + clean.stderr);
  } finally { rmSync(root, { recursive: true, force: true }); }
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
  const source = workflow('release.yml');
  for (const group of ['release-docker-channels', 'release-npm-channel', 'release-crates-channel', 'release-github-channel']) {
    assert.ok(source.includes(`group: ${group}\n      cancel-in-progress: false\n      queue: max`));
  }
  const manifests = source.split('\n  publish-docker-manifests:\n')[1].split('\n  resolve-release-source:\n')[0];
  assert.match(manifests, /name: Advance latest to the verified version index\n\s+if: steps\.channel\.outputs\.latest == 'true'/);
  assert.match(manifests, /name: Verify published image provenance\n\s+if: steps\.channel\.outputs\.latest == 'true'/);
  assert.ok(source.includes('--provenance --tag "$NPM_RELEASE_TAG"'));
  assert.ok(source.includes('--prerelease=false --latest=false'));
  assert.ok(source.includes('ref: ${{ github.sha }}\n          path: .router-ci-tools'));
});

test('the immutable GHCR manifest checkout retains its channel helper imports', () => {
  const parsed = spawnSync('ruby', ['-rjson', '-ryaml', '-e', 'puts JSON.generate(YAML.safe_load(STDIN.read))'], {
    input: workflow('release.yml'), encoding: 'utf8', timeout: 5000,
  });
  assert.equal(parsed.status, 0, parsed.stderr);
  const steps = JSON.parse(parsed.stdout).jobs['publish-docker-manifests'].steps;
  const checkout = steps.find(step => step.with?.path === '.router-ci-tools');
  assert.equal(checkout.with.ref, '${{ github.sha }}');
  const required = new Set();
  for (const step of steps) {
    for (const match of (step.run || '').matchAll(/node \.router-ci-tools\/(scripts\/[^\s]+\.mjs)/g)) {
      required.add(match[1]);
      const source = readFileSync(new URL(`../../${match[1]}`, import.meta.url), 'utf8');
      for (const imported of source.matchAll(/from ['"]\.\/([^'"]+\.mjs)['"]/g)) required.add(`scripts/${imported[1]}`);
    }
  }
  const missing = selection => [...required].filter(path => !selection.includes(path));
  const selection = checkout.with['sparse-checkout'].trim().split(/\s+/);
  assert.deepEqual(missing(selection), []);
  const omitted = ['scripts/release-channels.mjs', 'scripts/select-stable-release.mjs'];
  assert.ok(omitted.every(path => required.has(path)));
  assert.deepEqual(missing(selection.filter(path => !omitted.includes(path))), omitted);
});


test('release audit installs workflow tooling and reads only immutable dependency declarations', () => {
  const source = workflow('release.yml').split('\n  release-audit:\n')[1].split('\n  release-preflight:\n')[0];
  assert.match(source, /name: Install audit tools from the workflow checkout/);
  assert.match(source, /sparse-checkout: \|\n\s+\.cargo\/audit\.toml/);
  assert.match(source, /working-directory: \.router-ci-tools/);
  assert.match(source, /bash scripts\/audit-ci-lockfiles\.sh snapshot "\$RELEASE_SHA" "\$inputs"/);
  assert.doesNotMatch(source, /path: \.router-release-source/);
  const audit = source.slice(source.indexOf("name: Audit the release's committed locks"));
  for (const ecosystem of ['rust', 'npm', 'python']) {
    assert.ok(audit.includes(`bash scripts/audit-ci-lockfiles.sh ${ecosystem} || status=1`));
  }
  assert.doesNotMatch(audit, /cargo install|npm install|pip install/);
});

test('the native release guard accepts the integrated immutable-snapshot workflow', () => {
  // Read its declaration as data: no Rust compiler or rust-script runs here.
  // This catches a stale native guard before native CI admission, including
  // the old ../.router-ci-tools commands left over from a second checkout.
  const guard = readFileSync(new URL('../../scripts/check-release-workflow.rs', import.meta.url), 'utf8');
  const declaration = guard.split('let required_snippets = [')[1].split('\n    ];')[0];
  const snippets = [...declaration.matchAll(/^\s*("(?:\\.|[^"\\])*"),?\s*$/gm)].map(match => JSON.parse(match[1]));
  assert.ok(snippets.length > 70, 'retain the complete native required-snippet inventory');
  const source = workflow('release.yml');
  assert.deepEqual(snippets.filter(snippet => !source.includes(snippet)), []);
  assert.ok(snippets.includes('bash scripts/audit-ci-lockfiles.sh snapshot "$RELEASE_SHA" "$inputs"'));
  assert.ok(snippets.includes('test "$(git rev-parse HEAD)" = "$GITHUB_SHA"'));
  assert.ok(snippets.includes('working-directory: .router-ci-tools'));
  for (const ecosystem of ['rust', 'npm', 'python']) {
    assert.ok(snippets.includes(`bash scripts/audit-ci-lockfiles.sh ${ecosystem}`));
    assert.ok(!snippets.includes(`bash ../.router-ci-tools/scripts/audit-ci-lockfiles.sh ${ecosystem}`));
  }
});


test('Cargo tool installation preserves checksum and lock refusals with an explicit toolchain', () => {
  // The existing harness replaces Cargo and curl with local stand-ins; no
  // compiler, package installation or network operation runs in this check.
  const result = spawnSync('bash', ['experiments/issue-810/check-cargo-tool-install.sh'], {
    cwd: new URL('../..', import.meta.url), encoding: 'utf8', timeout: 10000,
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(workflow('fuzz.yml'), /ROUTER_CARGO_TOOLCHAIN=1\.100\.1 bash scripts\/install-ci-cargo-tool\.sh cargo-fuzz/);
});

test('the fuzz-only license exception cannot become a root-wide license allowance', () => {
  const result = spawnSync('python3', ['-c', `
import json, tomllib
from pathlib import Path
print(json.dumps([tomllib.loads(Path(p).read_text()) for p in ['deny.toml', 'rust/fuzz/deny.toml']]))
`], { cwd: new URL('../..', import.meta.url), encoding: 'utf8', timeout: 5000 });
  assert.equal(result.status, 0, result.stderr);
  const [root, fuzz] = JSON.parse(result.stdout);
  const special = { crate: 'libfuzzer-sys', allow: ['NCSA'] };
  assert.equal(root.licenses.exceptions.some(row => row.crate === special.crate), false);
  assert.deepEqual(fuzz.licenses.exceptions.filter(row => row.crate === special.crate), [special]);
  fuzz.licenses.exceptions = fuzz.licenses.exceptions.filter(row => row.crate !== special.crate);
  assert.deepEqual(root, fuzz, 'all other license and source restrictions remain identical');
  assert.match(workflow('security.yml'), /manifest: rust\/fuzz\/Cargo\.toml\n\s+config: rust\/fuzz\/deny\.toml/);
});
