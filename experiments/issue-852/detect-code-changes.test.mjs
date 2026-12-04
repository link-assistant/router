import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { changedFiles } from '../../scripts/ci-changed-files.mjs';
import { classifyChanges } from '../../scripts/detect-code-changes.mjs';

const base = 'a'.repeat(40);
const head = 'b'.repeat(40);
const merge = 'c'.repeat(40);
const pr = { GITHUB_EVENT_NAME: 'pull_request', GITHUB_SHA: merge, GITHUB_HEAD_SHA: head };
const push = { GITHUB_EVENT_NAME: 'push', GITHUB_SHA: head, GITHUB_BEFORE_SHA: base };

test('real multi-commit Git history retains earlier code through a docs-only final commit', { timeout: 10000 }, () => {
  const cwd = mkdtempSync(join(tmpdir(), 'router-change-range-'));
  const run = (command, args, options = {}) => execFileSync(command, args, { ...options, cwd, encoding: 'utf8' });
  const git = (...args) => run('git', args).trim();
  try {
    git('init', '--quiet', '--initial-branch=main');
    git('config', 'commit.gpgsign', 'false'); git('config', 'core.hooksPath', '/dev/null');
    git('config', 'user.name', 'CI regression'); git('config', 'user.email', 'ci@example.invalid');
    writeFileSync(join(cwd, 'Cargo.toml'), '[package]\nname="fixture"\n');
    git('add', '.'); git('commit', '--quiet', '-m', 'base');
    const before = git('rev-parse', 'HEAD');
    git('checkout', '--quiet', '-b', 'feature');
    writeFileSync(join(cwd, 'lib.rs'), 'pub fn changed() {}\n');
    git('add', '.'); git('commit', '--quiet', '-m', 'code');
    writeFileSync(join(cwd, 'README.md'), 'Later documentation\n');
    git('add', '.'); git('commit', '--quiet', '-m', 'docs');
    const feature = git('rev-parse', 'HEAD');
    const pushed = changedFiles({ ...push, GITHUB_BEFORE_SHA: before, GITHUB_SHA: feature }, run, () => true);
    assert.equal(classifyChanges(pushed.files)['rs-changed'], true);
    git('checkout', '--quiet', 'main');
    git('merge', '--quiet', '--no-ff', 'feature', '-m', 'tested merge');
    const merged = changedFiles({ ...pr, GITHUB_SHA: git('rev-parse', 'HEAD'), GITHUB_HEAD_SHA: feature }, run);
    assert.deepEqual(merged.files, ['README.md', 'lib.rs']);
    assert.equal(classifyChanges(merged.files)['rs-changed'], true);
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});
const runner = ({ parents = `${merge} ${base} ${head}`, files = 'src/lib.rs\0', tree = 'Cargo.toml\0README.md\0', fail = [] } = {}) =>
  (command, args) => {
    assert.equal(command, 'git');
    if (fail.includes(args[0])) throw new Error('Git range unavailable');
    if (args[0] === 'rev-list') return parents;
    if (args[0] === 'ls-tree') return tree;
    if (args[0] === 'merge-base') return '';
    assert.deepEqual(args, ['diff', '--name-only', '--no-renames', '-z', base, args.at(-2), '--']);
    return files;
  };

test('PRs always inspect the tested merge, even after a docs-only synchronize', () => {
  const output = changedFiles({ ...pr, GITHUB_EVENT_ACTION: 'synchronize', GITHUB_BEFORE_SHA: base }, runner(), () => { throw new Error('PR history must not be used'); });
  assert.deepEqual(output, { files: ['src/lib.rs'], checkAll: false });
  assert.equal(classifyChanges(output.files)['any-code-changed'], true);
  const docs = changedFiles(pr, runner({ files: 'README.md\0' }));
  assert.equal(classifyChanges(docs.files)['any-code-changed'], false);
});

test('pushes include every commit in the event range after complete previous code checks', () => {
  const output = changedFiles(push, runner({ files: 'src/earlier.rs\0README.md\0' }), (env, sha) => {
    assert.equal(env, push); assert.equal(sha, base); return true;
  });
  assert.deepEqual(output, { files: ['src/earlier.rs', 'README.md'], checkAll: false });
  const docs = changedFiles(push, runner({ files: 'README.md\0' }), () => true);
  assert.equal(classifyChanges(docs.files)['any-code-changed'], false);
});

test('manual, scheduled and unknown events require the complete source tree', () => {
  for (const event of ['workflow_dispatch', 'schedule', 'release', undefined]) {
    const calls = [];
    const output = changedFiles({ GITHUB_EVENT_NAME: event }, (command, args) => {
      assert.equal(command, 'git');
      calls.push(args);
      return args[0] === 'ls-tree' ? 'Cargo.toml\0lib.rs\0README.md\0' : 'README.md\0';
    });
    assert.deepEqual(calls, [['ls-tree', '-r', '--name-only', '-z', 'HEAD']]);
    assert.deepEqual(output, { files: ['Cargo.toml', 'lib.rs', 'README.md'], checkAll: true });
  }
});

test('failed or unknown baseline, missing history and force pushes conservatively check everything', () => {
  for (const [env, run, passed] of [
    [push, runner(), () => false],
    [{ ...push, GITHUB_BEFORE_SHA: '0'.repeat(40) }, runner(), () => true],
    [push, runner({ fail: ['merge-base'] }), () => true],
    [pr, runner({ parents: `${merge} ${base}` }), () => true],
    [pr, runner({ fail: ['diff'] }), () => true],
    [pr, runner({ parents: `${head} ${base} ${merge}` }), () => true],
  ]) {
    const output = changedFiles(env, run, passed);
    assert.equal(output.checkAll, true);
    const flags = classifyChanges([], output.checkAll);
    for (const [name, value] of Object.entries(flags)) if (name !== 'docs-changed') assert.equal(value, true, name);
  }
  assert.throws(() => changedFiles(pr, runner({ fail: ['diff', 'ls-tree'] })), /unavailable/);
});

test('NUL paths retain newlines and tabs; renames include deleted build inputs', () => {
  const output = changedFiles(pr, runner({ files: 'old.rs\0docs/renamed.md\0src/line\nbreak.rs\0tab\tfile\0' }));
  assert.deepEqual(output.files, ['old.rs', 'docs/renamed.md', 'src/line\nbreak.rs', 'tab\tfile']);
  assert.equal(classifyChanges(output.files)['rs-changed'], true);
  assert.equal(changedFiles(pr, runner({ files: 'truncated' })).checkAll, true);
});

test('classification preserves extensionless inputs and audited experiment dependencies', () => {
  for (const file of ['Cargo.lock', 'Dockerfile', 'scripts/check.sh', 'ui/package-lock.json', '.github/actions/tool/action.yml']) {
    assert.equal(classifyChanges([file])['any-code-changed'], true, file);
  }
  assert.equal(classifyChanges(['Cargo.lock'])['toml-changed'], true);
  for (const file of ['README.md', 'docs/design.md', 'dev/log/run.json', 'changelog.d/fix.md', 'examples/demo.rs', 'experiments/repro.sh', '.gitkeep']) {
    assert.equal(classifyChanges([file])['any-code-changed'], false, file);
  }
  for (const file of ['experiments/issue-725/test-sharder/Cargo.toml', 'experiments/issue-725/test-sharder/Cargo.lock', 'experiments/issue-781/package.json', 'experiments/issue-781/package-lock.json']) {
    assert.equal(classifyChanges([file])['audit-input-changed'], true, file);
  }
  assert.equal(classifyChanges(['experiments/issue-999/package-lock.json'])['audit-input-changed'], false);
});
