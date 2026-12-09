import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { auditManualDevelopment, readWorkflowSources } from '../check-manual-development-workflows.mjs';
import { readFixedNineDraftWorkflowSources } from '../fixed-nine-draft-policy.mjs';
import { reviewedSupplementTrigger } from '../check-js-first-workflows.mjs';
import { isRelevant } from '../ci-scope.mjs';
import { GROUPED_PR_INPUT } from '../ci-scope-policy.mjs';
const require = createRequire(new URL('../ci/package.json', import.meta.url));
const { parse, stringify } = require('yaml');

test('mutation helper extends only the exact reviewed supplemental PR paths', { timeout: 30_000 }, () => {
  const archived = readFixedNineDraftWorkflowSources().files.find(row => row.path === '.github/workflows/mutants.yml');
  const original = parse(archived.after).on;
  const expected = structuredClone(original);
  const helper = 'scripts/prepare-mutation-target.py';
  const paths = expected.pull_request.paths;
  paths.splice(paths.indexOf('.github/workflows/mutants.yml'), 0, helper);
  assert.equal(reviewedSupplementTrigger('mutants.yml', { on: expected }, { on: original }, false), true);
  for (const change of [
    doc => { doc.on = original; },
    doc => { doc.on.pull_request.paths = doc.on.pull_request.paths.filter(value => value !== helper); },
    doc => { doc.on.pull_request.paths.push('scripts/unreviewed.py'); },
    doc => { doc.on.pull_request.paths[doc.on.pull_request.paths.indexOf(helper)] = 'scripts/*.py'; },
    doc => { doc.on.schedule[0].cron = '0 0 * * *'; },
    doc => { doc.on.workflow_dispatch.inputs.file.default = 'rust/src/admin_auth.rs'; },
  ]) {
    const altered = { on: structuredClone(expected) };
    change(altered);
    assert.equal(reviewedSupplementTrigger('mutants.yml', altered, { on: original }, false), false);
  }
});

test('scoped mutation triggers preserve schedules and dispatch while selecting the helper', () => {
  const sources = readWorkflowSources();
  const current = parse(sources['mutants.yml']);
  const archived = readFixedNineDraftWorkflowSources().files.find(row => row.path === '.github/workflows/mutants.yml');
  const expected = parse(archived.after).on;
  delete expected.pull_request;
  expected.workflow_call = GROUPED_PR_INPUT;
  assert.deepEqual(current.on, expected);
  assert.equal(isRelevant('mutants.yml', [{ path: 'scripts/prepare-mutation-target.py' }], 'pull_request'), true);
  assert.deepEqual(auditManualDevelopment(sources), []);
  for (const change of [
    doc => { doc.on.pull_request = { paths: ['scripts/*.py'] }; },
    doc => { doc.on.pull_request = { types: ['labeled'] }; },
    doc => { doc.on.schedule[0].cron = '0 0 * * *'; },
    doc => { doc.on.workflow_dispatch.inputs.file.default = 'rust/src/admin_auth.rs'; },
  ]) {
    const altered = structuredClone(current);
    change(altered);
    assert.ok(auditManualDevelopment({ ...sources, 'mutants.yml': stringify(altered) })
      .some(error => error.includes('reviewed PR activities/paths')));
  }
});

test('npm packaging and Docker Hub preserve exact-source and delivery checks', () => {
  const sources = readWorkflowSources();
  const release = parse(sources['release.yml']);
  const npmSource = release.jobs['publish-npm'].steps.find(step => step.with?.path === '.router-package-source');
  npmSource.with.ref = 'main';
  assert.ok(auditManualDevelopment({ ...sources, 'release.yml': stringify(release) })
    .includes('release.yml/publish-npm: checkout source lacks an exact-SHA JavaScript gate'));

  for (const change of [
    job => { job['continue-on-error'] = true; },
    job => { job.steps.at(-1).run = 'true'; },
    job => { job.steps.pop(); },
  ]) {
    const mirror = parse(sources['release-dockerhub.yml']);
    change(mirror.jobs.mirror);
    assert.ok(auditManualDevelopment({ ...sources, 'release-dockerhub.yml': stringify(mirror) })
      .includes('release-dockerhub.yml: reviewed release helper boundary changed'));
  }
});
