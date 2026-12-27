import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { readWorkflowSources } from '../check-manual-development-workflows.mjs';

const require = createRequire(new URL('../ci/package.json', import.meta.url));
const { parse } = require('yaml');
const workflows = Object.fromEntries(Object.entries(readWorkflowSources())
  .map(([name, source]) => [name, parse(source)]));

test('active GitHub Actions runners are Linux except protected Darwin release packaging', () => {
  const nonLinuxJobs = [];
  for (const [file, workflow] of Object.entries(workflows)) {
    for (const [id, job] of Object.entries(workflow.jobs ?? {})) {
      const runner = job['runs-on'];
      if (!runner) continue;
      const field = /^\$\{\{ matrix\.(os|runner) \}\}$/.exec(runner)?.[1];
      const matrix = job.strategy?.matrix;
      const runners = field ? [...(matrix[field] ?? []), ...(matrix.include ?? []).map(row => row[field])] : [runner];
      assert.ok(runners.length, `${file}/${id} must declare its runner labels`);
      if (runners.some(label => typeof label !== 'string' || !/^ubuntu-/.test(label))) {
        nonLinuxJobs.push(`${file}/${id}`);
      }
    }
  }
  assert.deepEqual(nonLinuxJobs.sort(), [
    'macos-keychain.yml/keychain', 'release.yml/publish-release-artifacts', 'release.yml/verify-macos-client-lifecycle',
  ]);
  const { jobs } = workflows['release.yml'];
  const packaging = jobs['publish-release-artifacts'];
  assert.match(packaging.if, /github\.ref == format\('refs\/tags\/v\{0\}', needs\.create-github-release\.outputs\.release-version\)/);
  assert.match(packaging.if, /needs\.release-javascript\.result == 'success'/);
  assert.deepEqual(packaging.strategy.matrix.include.filter(row => row.os === 'darwin').map(row => row.target),
    ['aarch64-apple-darwin', 'x86_64-apple-darwin']);
  assert.ok(packaging.steps.some(step => step.run?.startsWith('cargo build --locked --release --bins')));
  assert.ok(packaging.steps.every(step => !/cargo test|node --test|dist\/package\/router --version/.test(step.run ?? '')));
  assert.match(jobs['verify-macos-client-lifecycle'].if, / && false\)\)\)$/);
});

test('Windows and macOS tests are retained with no CI trigger or matrix entry', () => {
  const keychain = workflows['macos-keychain.yml'];
  assert.deepEqual(Object.keys(keychain.on), ['workflow_call']);
  assert.equal(workflows['workflows.yml'].jobs['pr-macos-keychain'].if, [
    "${{ false && github.event_name == 'pull_request' && toJSON(github.event.pull_request.draft) == 'false'",
    "&& needs.scope.result == 'success' && fromJSON(needs.scope.outputs.profiles)['macos-keychain.yml'] == true }}",
  ].join(' '));
  assert.match(keychain.jobs.keychain.if, / && \(false\)\)$/);
  assert.ok(keychain.jobs.keychain.steps.some(step => step.run?.includes('--test macos_keychain_test')));
  const testJob = workflows['release.yml'].jobs.test;
  assert.deepEqual(testJob.strategy.matrix.os, ['ubuntu-24.04']);
  for (const platform of ['macOS', 'Windows']) {
    assert.ok(testJob.steps.some(step => step.if?.includes(`runner.os == '${platform}'`)));
  }
  assert.ok(testJob.steps.find(step => step.name === 'Run Windows integration tests with bounded targets'));
  const receipts = testJob.steps.filter(step => step.name === 'Record Linux-only CI test policy');
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].if, undefined);
  assert.equal(testJob.steps[0], receipts[0], 'early failures must retain the platform policy');
  assert.equal(testJob.steps.at(-1).name, 'Report compiler cache statistics');
  assert.deepEqual(workflows['bindings.yml'].jobs.bindings.strategy.matrix.os, ['ubuntu-24.04']);
  assert.deepEqual(workflows['soak.yml'].jobs.soak.strategy.matrix.os, ['ubuntu-24.04']);
});

test('downstream and mutation jobs fetch the merge parents without fetching every branch and tag', () => {
  for (const [file, id] of [['bindings.yml', 'bindings'], ['bindings.yml', 'semver'], ['mutants.yml', 'mutants']]) {
    const { steps } = workflows[file].jobs[id];
    const checkout = steps.find(step => step.uses?.startsWith('actions/checkout@'));
    assert.equal(checkout.with['fetch-depth'], 2, id);
    assert.equal(checkout.with.ref, undefined, 'use the default synthetic merge commit on pull requests');
    assert.ok(steps.some(step => step.env?.BASE_SHA === '${{ github.event.pull_request.base.sha }}'));
  }
});
