import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { analysisViews, prepareAnalysisView, restoreAnalysisView } from '../../scripts/codeql-rust-analysis-view.mjs';
import { verifyAnalysisView } from './verify-codeql-analysis-view.mjs';

function fixture(run) {
  const root = mkdtempSync(join(tmpdir(), 'router-codeql-view-'));
  mkdirSync(join(root, 'rust/tests'), { recursive: true });
  for (const view of analysisViews) copyFileSync(new URL(`../../${view.path}`, import.meta.url), join(root, view.path));
  try { run(root, join(root, 'receipt.json')); }
  finally { rmSync(root, { recursive: true, force: true }); }
}
const source = (root, index) => readFileSync(join(root, analysisViews[index].path), 'utf8');

test('analysis keeps both original regression assertions and restores every byte', () => fixture((root, receipt) => {
  const originals = analysisViews.map((_, index) => source(root, index));
  const evidence = prepareAnalysisView(root, receipt);
  assert.equal(evidence.length, 2);
  const conditional = source(root, 0), block = source(root, 1);
  assert.match(conditional, /#\[cfg\(any\(\)\)\]\s*\ncompile_error!\("inactive conditional item must not expand"\);/);
  assert.match(conditional, /cfg_attr\(any\(\), unknown_attribute\)/);
  assert.ok(!block.includes('const EXPORTED_OBSERVATION: u8 = {'));
  assert.match(block, /#\[macro_export\]\n    macro_rules! scope_exported_bang/);
  assert.match(block, /const EXPORTED_OBSERVATION: u8 = scope_exported_bang!\(\);/);
  assert.match(block, /assert_eq!\(scope_exported_bang!\(\), 11\);/);
  for (let index = 0; index < originals.length; index++) {
    assert.equal(source(root, index).split('\n').length, originals[index].split('\n').length);
    assert.equal(source(root, index).split('#[test]')[1], originals[index].split('#[test]')[1]);
    assert.notEqual(evidence[index].analysisSha256, evidence[index].originalSha256);
  }
  assert.throws(() => prepareAnalysisView(root, receipt), /Unreviewed/);
  assert.equal(restoreAnalysisView(root, receipt), 2);
  assert.deepEqual(analysisViews.map((_, index) => source(root, index)), originals);
  assert.throws(() => prepareAnalysisView(root, receipt), /EEXIST/);
}));

test('an unreviewed second source prevents every source mutation', () => fixture((root, receipt) => {
  const first = source(root, 0);
  writeFileSync(join(root, analysisViews[1].path), source(root, 1) + '// changed\n');
  assert.throws(() => prepareAnalysisView(root, receipt), /Unreviewed/);
  assert.equal(source(root, 0), first);
}));

test('restoration refuses changed source or receipt without partially restoring', () => fixture((root, receipt) => {
  prepareAnalysisView(root, receipt);
  const first = source(root, 0), second = source(root, 1);
  writeFileSync(join(root, analysisViews[1].path), second + '// concurrent\n');
  assert.throws(() => restoreAnalysisView(root, receipt), /Concurrent/);
  assert.equal(source(root, 0), first);
  writeFileSync(join(root, analysisViews[1].path), second);
  const originalReceipt = readFileSync(receipt, 'utf8');
  const changed = JSON.parse(originalReceipt);
  changed.files[1].path = '../unreviewed.rs';
  writeFileSync(receipt, JSON.stringify(changed));
  assert.throws(() => restoreAnalysisView(root, receipt), /Unreviewed/);
  assert.equal(source(root, 0), first);
  writeFileSync(receipt, originalReceipt);
  restoreAnalysisView(root, receipt);
}));

test('symlink sources cannot redirect analysis writes', { skip: process.platform === 'win32' }, () => fixture((root, receipt) => {
  const path = join(root, analysisViews[1].path), target = join(root, 'target.rs');
  writeFileSync(target, source(root, 1));
  rmSync(path);
  symlinkSync(target, path);
  assert.throws(() => prepareAnalysisView(root, receipt), /ordinary file/);
}));

test('native verification preserves the exact targets and restores after compiler failure', () => fixture((root, receipt) => {
  const originals = analysisViews.map((_, index) => source(root, index));
  let called = false;
  assert.throws(() => verifyAnalysisView(root, receipt, (command, args, options) => {
    called = true;
    assert.equal(command, 'cargo');
    assert.deepEqual(args, ['test', '--locked', '--all-features',
      '--test', 'translation_active_conditional_source_draft', '--test', 'translation_expression_block_scopes']);
    assert.equal(options.cwd, root);
    assert.notEqual(source(root, 0), originals[0]);
    throw new Error('independent compiler failure');
  }), /independent compiler failure/);
  assert.equal(called, true);
  assert.deepEqual(analysisViews.map((_, index) => source(root, index)), originals);
}));

test('CI keeps full analysis, the fatal result gate, original native tests and view verification', () => {
  const workflows = ['security', 'release'].map(name =>
    readFileSync(new URL(`../../.github/workflows/${name}.yml`, import.meta.url), 'utf8'));
  const parsed = spawnSync('ruby', ['-rjson', '-ryaml', '-e',
    'puts JSON.generate(JSON.parse(STDIN.read).map { |s| YAML.safe_load(s, aliases: true) })'], {
    input: JSON.stringify(workflows), encoding: 'utf8',
  });
  assert.equal(parsed.status, 0, parsed.stderr);
  const [security, release] = JSON.parse(parsed.stdout);
  const steps = security.jobs.codeql.steps;
  const prepare = steps.findIndex(step => step.run?.startsWith('node scripts/codeql-rust-analysis-view.mjs prepare'));
  const initialize = steps.findIndex(step => step.uses?.startsWith('github/codeql-action/init@'));
  const analyze = steps.findIndex(step => step.uses?.startsWith('github/codeql-action/analyze@'));
  const gate = steps.findIndex(step => step.id === 'result-gate');
  const restore = steps.findIndex(step => step.run?.startsWith('node scripts/codeql-rust-analysis-view.mjs restore'));
  assert.ok(prepare >= 0 && prepare < initialize && initialize < analyze && analyze < gate && gate < restore);
  assert.equal(steps[prepare].if, "matrix.language == 'rust'");
  assert.equal(steps[restore].if, "${{ !cancelled() && matrix.language == 'rust' }}");
  assert.match(steps[gate].run, /node scripts\/check-codeql-results.mjs codeql-results/);
  assert.equal(steps[gate]['continue-on-error'], undefined);
  assert.ok(steps.some(step => step.with?.path?.includes('${{ runner.temp }}/router-codeql-analysis-view.json')));
  const native = release.jobs.test;
  assert.deepEqual(native.strategy.matrix.os, ['ubuntu-24.04', 'macos-26', 'windows-latest']);
  const complete = native.steps.findIndex(step => step.run === 'cargo test --locked --all-features --verbose --no-fail-fast');
  const views = native.steps.findIndex(step => step.run === 'node experiments/issue-852/verify-codeql-analysis-view.mjs');
  assert.ok(complete >= 0 && views > complete);
  assert.equal(native.steps[views].if, undefined);
  assert.equal(native.steps[views]['continue-on-error'], undefined);
});
