import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { auditManualDevelopment, readWorkflowSources } from '../check-manual-development-workflows.mjs';
import {
  APPLY_BENCHMARK_BASE_COMPILER, PREPARE_BENCHMARK_BASE_COMPILER,
  MANUAL_STAGES, MANUAL_WORKFLOW, MANUAL_AGGREGATE, RUST_BLOCK, LANE_FILES,
} from '../manual-development-policy.mjs';
import { runManualDevelopment } from '../check-manual-development-local.mjs';
import { auditWorkflows, STAGES } from '../check-js-first-workflows.mjs';
import './supplemental-trigger.test.mjs';
import { isCiObserverJob } from '../ci-observer-jobs.mjs';
import { formatCompilerCacheStats } from '../ci-sccache-stats.mjs';
import { isPrProfileJob, SECRET_SCAN_WORKFLOW, SCOPE_WORKFLOW, usesScope } from '../ci-scope-policy.mjs';
import './ci-scope.test.mjs';
import { validateRegistryCredentials } from '../release-preflight.mjs';
import './release-macos-lifecycle.test.mjs';
import './release-macos-lifecycle-workflow.test.mjs';
import './release-pipeline-summary.test.mjs';
import './check-native-profile-oracle-sources.test.mjs';
const require = createRequire(new URL('../ci/package.json', import.meta.url));
const { parse, stringify } = require('yaml');
const sources = readWorkflowSources();

function mutation(file, change) {
  const next = { ...sources }, doc = parse(next[file]);
  change(doc);
  next[file] = stringify(doc);
  return auditManualDevelopment(next);
}

test('all CodeQL languages select full analysis at every pull request size', () => {
  const { codeql } = parse(sources['security.yml']).jobs;
  assert.deepEqual(codeql.strategy.matrix.language, ['rust', 'python', 'javascript-typescript', 'actions']);
  assert.equal(codeql.env.CODEQL_ACTION_DIFF_INFORMED_QUERIES, 'false');
});

test('documentation checks terminology through the same-commit gate', () => {
  const { documentation } = parse(sources['documentation.yml']).jobs;
  assert.deepEqual(documentation.needs, ['javascript']);
  assert.ok(documentation.if.includes(RUST_BLOCK));
  const check = documentation.steps.find(step => step.name === 'Check terminology');
  assert.equal(check.run.trim(), 'bash scripts/install-ci-cargo-tool.sh rust-script\nrust-script scripts/check-terminology.rs');
  assert.equal(check.if, undefined);
});

test('actual manual workflow is SHA-pinned, fail-closed, and preserves the complete strict source policy', { timeout: 30_000 }, () => {
  assert.deepEqual(auditManualDevelopment(sources), []);
  const strict = parse(sources['javascript-first.yml']);
  assert.deepEqual(Object.keys(strict.jobs), [...STAGES, 'complete']);
  assert.equal(strict.jobs.parity['timeout-minutes'], 240);
  const before = { ...sources };
  delete before[MANUAL_WORKFLOW];
  for (const [name, source] of Object.entries(before)) {
    if (['javascript-first.yml', SCOPE_WORKFLOW, SECRET_SCAN_WORKFLOW].includes(name)) continue;
    const doc = parse(source);
    for (const [id, job] of Object.entries(doc.jobs)) {
      if (job.uses === `./.github/workflows/${MANUAL_WORKFLOW}`) {
        delete job.with?.['evidence-scope'];
        job.uses = './.github/workflows/javascript-first.yml';
      }
      if (id === 'scope' && usesScope(name, doc.jobs) || isPrProfileJob(name, id, job)) continue;
      if (id !== 'javascript' && !isCiObserverJob(name, id, job)) job.if = job.if.slice(RUST_BLOCK.length, -1);
    }
    before[name] = stringify(doc);
  }
  assert.deepEqual(auditWorkflows(before), []);
  assert.ok(auditManualDevelopment(before).length > 0);
});

test('manual lane refuses missing, skipped, ignored, reordered or substituted checks', { timeout: 30_000 }, () => {
  const changes = [
    doc => { delete doc.jobs.typescript; },
    doc => { doc.jobs.parity = { 'runs-on': 'ubuntu-24.04', steps: [{ run: 'true' }] }; },
    doc => { doc.jobs.lint.if = '${{ false }}'; },
    doc => { doc.jobs['node-tests']['continue-on-error'] = true; },
    doc => { doc.jobs['bun-tests']['timeout-minutes'] = 30; },
    doc => { doc.jobs.typescript.steps.find(step => step.run === 'node scripts/check-native-typescript.mjs').run = 'true'; },
    doc => { doc.jobs.typescript.steps.find(step => step.run?.startsWith('npm run typecheck')).if = '${{ false }}'; },
    doc => { doc.jobs.lint.steps.find(step => step.run === 'npm ci --prefix js --ignore-scripts').run = 'npm install --prefix js'; },
    doc => { delete doc.jobs.lint.steps.find(step => step.uses?.startsWith('actions/setup-node@')).with['package-manager-cache']; },
    doc => { doc.jobs.lint.steps.reverse(); },
    doc => { doc.jobs.typescript.steps.at(-1).if = '${{ success() }}'; },
    doc => { doc.jobs.lint.steps.push({ run: 'cargo check' }); },
    doc => { doc.jobs.complete.steps[0].run = 'echo "all success"'; },
    doc => { doc.jobs.complete.needs.pop(); },
    doc => { doc.jobs.complete.if = '${{ success() }}'; },
  ];
  for (const [index, change] of changes.entries()) assert.ok(mutation(MANUAL_WORKFLOW, change).length, `mutation ${index}`);
});

test('benchmark compiler setup is restricted to the affected immutable PR base', { timeout: 30_000 }, () => {
  const steps = doc => doc.jobs['node-tests'].steps;
  const prepare = doc => steps(doc).find(step => step.env?.TYPESCRIPT_LOCK_SHA);
  const apply = doc => steps(doc).find(step => step.name === APPLY_BENCHMARK_BASE_COMPILER.name);
  for (const change of [
    doc => { delete prepare(doc).if; },
    doc => { prepare(doc).if = '${{ inputs.sha != github.sha }}'; },
    doc => { prepare(doc).env.TYPESCRIPT_LOCK_SHA = 'main'; },
    doc => { prepare(doc).run = prepare(doc).run.replace('npm ci --prefix', 'npm install --prefix'); },
    doc => { prepare(doc).run = prepare(doc).run.replace('https://github.com/link-assistant/router.git', 'origin'); },
    doc => { delete prepare(doc)['working-directory']; },
    doc => {
      const job = steps(doc);
      const step = prepare(doc);
      job.splice(job.indexOf(step), 1);
      const checkout = job.findIndex(entry => entry.uses?.startsWith('actions/checkout@'));
      job.splice(checkout + 1, 0, step);
    },
    doc => { delete apply(doc).if; },
    doc => { apply(doc).run = apply(doc).run.replace('git diff --exit-code HEAD --', 'true'); },
  ]) assert.ok(mutation(MANUAL_WORKFLOW, change).length);
});

test('immutable SHA, read-only permissions and aggregate-derived Rust admission cannot be bypassed', { timeout: 30_000 }, () => {
  for (const change of [
    doc => { doc.on.workflow_call.inputs.sha.required = false; },
    doc => { doc.on.workflow_call.outputs.rust_allowed.value = 'true'; },
    doc => { doc.on.workflow_call.outputs.rust_allowed.value = 'false'; },
    doc => { doc.jobs.complete.outputs.rust_allowed = 'true'; },
    doc => { delete doc.jobs.complete.outputs; },
    doc => { delete doc.jobs.complete.steps[0].id; },
    doc => { delete doc.on.workflow_call.outputs; },
    doc => { doc.on.push = null; },
    doc => { doc.permissions.contents = 'write'; },
    doc => { delete doc['cache-mode']; },
    doc => { doc['cache-mode'] = 'write'; },
    doc => { doc.jobs.lint['cache-mode'] = 'write'; },
    doc => { doc.jobs['node-tests'].steps.find(step => step.uses?.startsWith('actions/checkout@')).with.ref = 'main'; },
    doc => { doc.jobs['node-tests'].steps.find(step => step.env?.EXPECTED_SHA).run = 'true'; },
  ]) assert.ok(mutation(MANUAL_WORKFLOW, change).length);
});

test('every caller retains its same-SHA Rust admission guard, original dependencies, draft policy and source pins', { timeout: 30_000 }, () => {
  for (const change of [
    doc => { doc.jobs.test.if = "needs.javascript.result == 'success'"; },
    doc => { doc.jobs.test.needs = []; },
    doc => { doc.jobs.javascript.with.sha = 'main'; },
    doc => { doc.jobs.javascript.uses = './.github/workflows/javascript-first.yml'; },
    doc => { doc.jobs.javascript.if = '${{ false }}'; },
    doc => { doc.jobs.test['continue-on-error'] = true; },
    doc => { doc.concurrency['cancel-in-progress'] = true; },
  ]) assert.ok(mutation('release.yml', change).length);
  assert.ok(mutation('bindings.yml', doc => { delete doc.jobs.javascript.if; }).length);
  assert.ok(mutation('release.yml', doc => { doc.jobs['release-javascript'].with.sha = 'main'; }).length);
  assert.ok(mutation('javascript-first.yml', doc => { doc.jobs.parity.steps = [{ run: 'true' }]; }).length);
});

test('scope jobs and history-only scanning are admitted only with their exact reviewed shape', () => {
  for (const [file, change] of [
    [SCOPE_WORKFLOW, doc => { doc.jobs.scope.steps[1].run = 'cargo check'; }],
    ['release.yml', doc => { doc.jobs.scope.with.profile = 'documentation.yml'; }],
    ['fuzz.yml', doc => { doc.on.pull_request.paths = ['rust/**']; }],
    ['fuzz.yml', doc => { doc.jobs.scope.if = 'always()'; }],
    ['bindings.yml', doc => { doc.jobs.scope.permissions.actions = 'write'; }],
    ['bindings.yml', doc => { doc.on.pull_request = null; }],
    ['bindings.yml', doc => { doc.jobs.javascript.with['evidence-scope'] = 'another.yml'; }],
    ['benchmarks.yml', doc => { doc.jobs['base-javascript'].with['evidence-scope'] = 'benchmarks.yml'; }],
    ['workflows.yml', doc => { doc.on.pull_request.types.pop(); }],
    ['workflows.yml', doc => { delete doc.jobs['pr-bindings']; }],
    ['workflows.yml', doc => { doc.jobs['pr-bindings'].if = '${{ always() }}'; }],
    ['workflows.yml', doc => { doc.jobs['pr-bindings'].uses = './.github/workflows/documentation.yml'; }],
    ['workflows.yml', doc => { doc.jobs['pr-bindings'].permissions.contents = 'write'; }],
    ['workflows.yml', doc => { doc.jobs.required.steps[0].env.CHECK_RESULTS = '{}'; }],
    [SECRET_SCAN_WORKFLOW, doc => { doc.jobs.secrets.steps[1].run = 'true'; }],
  ]) assert.ok(mutation(file, change).length, file);
});

test('grouped jobs bypass implicit skip propagation and require every direct prerequisite to succeed', () => {
  for (const [file, id, update] of [
    ['documentation.yml', 'documentation', job => { job.if = job.if.replace('!cancelled() && ', ''); }],
    ['documentation.yml', 'documentation', job => { job.if = job.if.replace('!cancelled()', 'always()'); }],
    ['benchmarks.yml', 'base-javascript', job => { job.if = job.if.replace(" && (needs.resolve-base.result == 'success')", ''); }],
    ['benchmarks.yml', 'compare', job => { job.needs.pop(); }],
    ['upgrade-matrix.yml', 'upgrade', job => { job.if = job.if.replace(" && needs.build.result == 'success'", ''); }],
    ['upgrade-matrix.yml', 'upgrade', job => { job.needs = ['javascript']; }],
  ]) {
    const errors = mutation(file, doc => update(doc.jobs[id]));
    assert.ok(errors.includes(`${file}/${id}: explicit JavaScript success dependency missing`));
  }
});

test('terminal observers are exact, and workflow and job cancellation cannot bypass main checks', { timeout: 30_000 }, () => {
  for (const name of ['delivery.yml', 'verify-releases.yml', 'fuzz.yml']) {
    const doc = parse(sources[name]);
    assert.ok(isCiObserverJob(name, 'report-schedule', doc.jobs['report-schedule']));
    assert.ok(mutation(name, workflow => {
      workflow.jobs['report-schedule'].if = '${{ always() }}';
    }).length);
    assert.ok(mutation(name, workflow => {
      workflow.jobs['report-schedule'].steps[1].run = 'cargo check';
    }).length);
  }
  const policy = parse(sources['workflows.yml']);
  assert.ok(isCiObserverJob('workflows.yml', 'required', policy.jobs.required));
  assert.ok(mutation('workflows.yml', doc => { doc.jobs.required.needs.pop(); }).length);
  for (const [name, source] of Object.entries(sources)) {
    const workflow = parse(source);
    if (!Object.hasOwn(workflow.on ?? {}, 'push')) continue;
    assert.equal(workflow.concurrency['cancel-in-progress'], false, name);
    assert.ok(mutation(name, doc => { doc.concurrency['cancel-in-progress'] = true; }).length, name);
    assert.ok(mutation(name, doc => {
      doc.concurrency = { group: 'shared-main', 'cancel-in-progress': false };
    }).some(error => /retain queued runs|exact independent history scan/.test(error)), name);
  }
  assert.ok(mutation('workflows.yml', doc => {
    doc.jobs.actionlint.concurrency = { group: 'main', 'cancel-in-progress': true };
  }).length);
});

test('archived native profiles require explicit opt-in on supported runners', { timeout: 30_000 }, () => {
  const { test: job } = parse(sources['release.yml']).jobs;
  const steps = Object.fromEntries(job.steps.filter(step => step.id).map(step => [step.id, step]));
  const runner = job.steps.find(step => step.run === 'node scripts/run-native-profile-oracles-20261101.mjs');
  const evidence = job.steps.find(step => step.name === 'Retain complete native profile evidence');
  assert.equal(steps['native-profile-node'].if,
    "${{ always() && !cancelled() && vars.ROUTER_REQUIRE_NATIVE_PROFILE_ORACLES == '1' && (runner.os == 'Linux' || runner.os == 'macOS') }}");
  for (const [name, prerequisite] of [
    ['native-profile-npm', 'native-profile-node'],
    ['native-profile-dependencies', 'native-profile-npm'],
    ['native-profile-sources', 'native-profile-dependencies'],
  ]) {
    assert.equal(steps[name].if, `\${{ always() && !cancelled() && steps.${prerequisite}.outcome == 'success' }}`);
    assert.equal(steps[name]['continue-on-error'], undefined);
  }
  assert.equal(steps['native-profile-sources'].env.ROUTER_REQUIRE_NATIVE_PROFILE_ORACLES, '1');
  assert.equal(runner.if,
    "${{ always() && !cancelled() && steps.native-profile-sources.outcome == 'success' && steps.native-profile-sources.outputs.fresh == 'true' }}");
  assert.equal(runner['continue-on-error'], undefined);
  assert.equal(evidence.if,
    "${{ always() && (steps.native-profile-sources.outcome == 'success' || steps.native-profile-sources.outcome == 'failure') }}");
  assert.equal(evidence.with['if-no-files-found'], 'error');
  assert.deepEqual(job.strategy.matrix.os, ['ubuntu-24.04', 'macos-26', 'windows-latest']);
  assert.equal(job.strategy['fail-fast'], false);
});

test('benchmark measurements match across the gated revisions and coverage is opt-in', { timeout: 30_000 }, () => {
  const benchmarks = parse(sources['benchmarks.yml']);
  const { compare, 'resolve-base': resolveBase } = benchmarks.jobs;
  assert.deepEqual(benchmarks.on.push, { branches: ['main'] });
  assert.deepEqual(Object.keys(benchmarks.on).sort(), ['push', 'workflow_dispatch']);
  for (const [file, source] of Object.entries(sources)) {
    if (file !== 'benchmarks.yml') assert.doesNotMatch(source, /uses: \.\/\.github\/workflows\/benchmarks\.yml/);
  }
  assert.equal(resolveBase.steps.find(step => step.id === 'source').env.BASE_REF, '${{ github.event.before || inputs.base }}');
  assert.equal(compare.env.BENCHMARK_MEASUREMENT_SECONDS, '6');
  assert.equal(compare.steps.filter(step => step.run?.includes('--measurement-time "$BENCHMARK_MEASUREMENT_SECONDS"')).length, 2);
  assert.ok(mutation('workflows.yml', doc => { doc.on.pull_request.types.push('labeled'); }).length);
  for (const change of [
    doc => { doc.on.workflow_dispatch.inputs.measure_base_coverage.default = true; },
    doc => { delete doc.on.workflow_dispatch.inputs.measure_base_coverage; },
    doc => { doc.jobs.compare.env.MEASURE_BASE_COVERAGE = "${{ inputs.measure_base_coverage }}"; },
    doc => { doc.jobs.compare.needs = ['javascript', 'resolve-base']; },
    doc => { doc.jobs['base-javascript'].with.sha = 'main'; },
    doc => { doc.on.pull_request = null; },
    doc => { doc.on.push.branches.push('topic'); },
    doc => { delete doc.jobs.scope.if; },
    doc => { doc.jobs.compare['continue-on-error'] = true; },
  ]) assert.ok(mutation('benchmarks.yml', change).length);
});

test('coverage uses the current pull request label and a failed lookup blocks the gate', () => {
  const workflow = parse(sources['release.yml']);
  const coverage = workflow.jobs.coverage;
  assert.deepEqual(coverage.permissions ?? workflow.permissions, { contents: 'read' });
  const gate = coverage.steps.find(step => step.name === 'Enforce coverage floor and ratchet');
  const commands = `
    gh() {
      [ "$1" = api ] && [ "$2" = repos/link-assistant/router/pulls/811 ] || return 42
      printf '%s\\n' "$CURRENT_LABEL"
      return "$LOOKUP_STATUS"
    }
    function rust-script { printf '%s\\n' "$@"; }
    ${gate.run}`;
  const run = (number, currentLabel, lookupStatus, baseline) => spawnSync(
    'bash', ['-eo', 'pipefail', '-c', commands], {
      encoding: 'utf8',
      env: {
        ...process.env, GITHUB_REPOSITORY: 'link-assistant/router', GITHUB_STEP_SUMMARY: 'summary.md',
        PR_NUMBER: number, CURRENT_LABEL: currentLabel, LOOKUP_STATUS: lookupStatus,
        COVERAGE_EXCEPTION: currentLabel === 'true' ? 'false' : 'true',
        BASELINE_ARGUMENT: baseline,
      },
    },
  );
  const expected = [
    'scripts/check-coverage.rs', '--report', 'coverage-summary.json',
    '--baseline', 'coverage-baseline.txt', '--summary', 'summary.md',
  ];
  const previous = ['--previous-baseline', '/tmp/base-coverage-baseline.txt'];
  for (const [number, label, lookup, baseline, expectedArgs] of [
    ['811', 'true', '0', 'present', [...expected, ...previous, '--allow-decrease']],
    ['811', 'false', '0', 'present', [...expected, ...previous]],
    ['', 'false', '42', '', expected],
  ]) {
    const result = run(number, label, lookup, baseline);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.stdout.trim().split('\n'), expectedArgs);
  }
  const failed = run('811', 'true', '42', 'present');
  assert.equal(failed.status, 42);
  assert.equal(failed.stdout, '');
  assert.equal(gate.env.PR_NUMBER, '${{ github.event.pull_request.number }}');
});

test('release creation and tagged publishing require the dependency audit to pass', () => {
  const workflow = parse(sources['release.yml']);
  const { audit, build, 'resolve-release-source': resolve, 'release-javascript': releaseGate } = workflow.jobs;
  for (const name of ['auto-release', 'manual-release']) {
    const job = workflow.jobs[name];
    assert.ok(job.needs.includes('audit'));
    assert.match(job.if, /needs\.build\.result == 'success' && needs\.audit\.result == 'success'/);
  }
  assert.ok(resolve.needs.includes('audit'));
  assert.match(resolve.if, /inputs\.release_mode == 'publish' && startsWith\(github\.ref, 'refs\/tags\/v'\) && needs\.audit\.result == 'success'/);
  assert.equal(releaseGate.with.sha, '${{ needs.resolve-release-source.outputs.sha }}');
  assert.ok(!build.needs.includes('audit'));
  assert.ok(workflow.on.schedule.length > 0);
  assert.match(audit.if, /github\.event_name == 'schedule'/);
  assert.equal(audit.steps.find(step => step.name === 'Audit Rust dependencies').run, 'bash scripts/audit-ci-lockfiles.sh rust');
  const releaseAudit = workflow.jobs['release-audit'];
  assert.ok(releaseAudit.needs.includes('audit'));
  assert.match(releaseAudit.if, /needs\.release-javascript\.outputs\.rust_allowed == 'true'/);
  assert.equal(releaseAudit.env.RELEASE_SHA, '${{ needs.resolve-release-source.outputs.sha }}');
  assert.equal(releaseAudit.steps[0].if, 'env.RELEASE_SHA == github.sha');
  assert.equal(releaseAudit.steps[0].run, 'test "$AUDIT_RESULT" = success');
  const checkouts = releaseAudit.steps.filter(step => step.uses?.startsWith('actions/checkout@'));
  assert.equal(checkouts.length, 1);
  assert.equal(checkouts[0].with.ref, '${{ github.sha }}');
  assert.equal(checkouts[0].with['persist-credentials'], false);
  const releaseSnapshot = releaseAudit.steps.find(step => step.name === 'Stage the exact release dependency declarations');
  assert.match(releaseSnapshot.run, /git fetch --no-tags --depth=1 --filter=blob:none origin "\$RELEASE_SHA"/);
  assert.match(releaseSnapshot.run, /bash scripts\/audit-ci-lockfiles\.sh snapshot "\$RELEASE_SHA" "\$inputs"/);
  const auditSnapshot = audit.steps.find(step => step.id === 'audit-inputs');
  assert.match(auditSnapshot.run, /bash scripts\/audit-ci-lockfiles\.sh snapshot "\$GITHUB_SHA" "\$inputs"/);
  for (const snapshot of [auditSnapshot, releaseSnapshot]) {
    assert.match(snapshot.run, /printf 'ROUTER_AUDIT_INPUTS=%s\\n' "\$inputs" >> "\$GITHUB_ENV"/);
  }
  assert.equal(releaseAudit.steps.at(-1).if, 'env.RELEASE_SHA != github.sha');
  const preflight = workflow.jobs['release-preflight'];
  assert.deepEqual(preflight.needs, ['javascript', 'audit']);
  assert.match(preflight.if, /needs\.audit\.result == 'success' && github\.event_name == 'workflow_dispatch'/);
  assert.ok(build.needs.includes('release-preflight'));
  assert.match(build.if, /inputs\.release_mode == 'publish' && startsWith\(github\.ref, 'refs\/tags\/v'\)\) \|\| needs\.release-preflight\.result == 'success'/);
  const prerelease = workflow.jobs['create-github-release'];
  assert.ok(prerelease.needs.includes('release-preflight'));
  assert.ok(prerelease.needs.includes('build'));
  assert.match(prerelease.if, /needs\.release-audit\.result == 'success' && needs\.build\.result == 'success' && github\.event_name == 'workflow_dispatch'/);
  assert.match(prerelease.if, /startsWith\(github\.ref, 'refs\/tags\/v'\) && needs\.release-preflight\.result == 'success'/);
  for (const id of ['lint', 'test', 'coverage']) {
    assert.ok(build.needs.includes(id));
    assert.ok(build.if.includes(`needs.${id}.result == 'success'`));
  }
  for (const ecosystem of ['rust', 'npm', 'python']) {
    assert.ok(releaseAudit.steps.at(-1).run.includes(`audit-ci-lockfiles.sh ${ecosystem} || status=1`));
  }
  for (const id of ['create-github-release', 'publish-npm', 'publish-python', 'finalize-release']) {
    assert.ok(workflow.jobs[id].needs.includes('release-audit'));
    assert.match(workflow.jobs[id].if, /needs\.release-audit\.result == 'success' &&/);
  }
  for (const id of ['test', 'coverage']) {
    assert.match(workflow.jobs[id].if, /github\.event_name == 'pull_request' && needs\.detect-changes\.result == 'success'/);
  }
});

test('registry preflight retries temporary OIDC errors and keeps explicit HTTP denials', { timeout: 10_000 }, async () => {
  const attempts = [];
  const env = {
    ACTIONS_ID_TOKEN_REQUEST_URL: 'https://oidc.example/token',
    ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'fixture-identity',
  };
  const result = await validateRegistryCredentials(env, (input, options) => {
    const url = new URL(input);
    if (url.hostname === 'oidc.example') {
      const audience = url.searchParams.get('audience');
      attempts.push(audience);
      if (audience === 'pypi') return new Response(null, { status: 403 });
      return attempts.filter(value => value === audience).length === 1
        ? new Response(null, { status: 503 })
        : Response.json({ value: 'fixture-npm-oidc' });
    }
    if (url.hostname === 'registry.npmjs.org') {
      return options.method === 'HEAD' ? new Response() : Response.json({ token: 'fixture-npm-publish' });
    }
    if (url.hostname === 'upload.pypi.org' && url.pathname === '/_/oidc/audience') {
      return Response.json({ audience: 'pypi' });
    }
    assert.fail(`Unexpected registry request to ${url.hostname}${url.pathname}`);
  });
  assert.equal(result.find(check => check.name === 'npm').verdict, 'verified');
  assert.equal(result.find(check => check.name === 'PyPI').verdict, 'denied');
  assert.equal(attempts.filter(audience => audience === 'npm:registry.npmjs.org').length, 2);
  assert.equal(attempts.filter(audience => audience === 'pypi').length, 1);
});

test('registry preflight distinguishes push access from empty upload cleanup', async () => {
  const calls = [];
  const env = {
    DOCKERHUB_IMAGE: 'owner/router', DOCKERHUB_TOKEN: 'fixture-docker',
    GITHUB_REPOSITORY: 'owner/router', GITHUB_ACTOR: 'fixture-actor', GH_TOKEN: 'fixture-ghcr',
  };
  async function probe(postStatus, ghcrLocation) {
    return validateRegistryCredentials(env, (input, options) => {
      const url = new URL(input);
      calls.push([url.hostname, url.pathname, options.method]);
      if (url.pathname === '/token' || url.hostname === 'auth.docker.io') return Response.json({ token: 'fixture-scope' });
      if (url.pathname.endsWith('/manifests/latest')) return new Response();
      if (options.method === 'POST') {
        return new Response(null, {
          status: postStatus,
          headers: { location: url.hostname === 'ghcr.io' ? ghcrLocation : '/v2/owner/router/blobs/uploads/fixture' },
        });
      }
      assert.equal(url.hostname, 'registry-1.docker.io');
      assert.equal(options.method, 'DELETE');
      return new Response(null, {
        status: 401,
        headers: { 'WWW-Authenticate': 'Bearer realm="https://example.org/?sensitive=value",scope="repository:owner/router:pull,push,delete"' },
      });
    });
  }
  const verified = await probe(202, '/opaque/fixture');
  assert.match(verified.find(check => check.name === 'Docker Hub').detail, /Cleanup returned HTTP 401 and requested delete permission for the current image/);
  assert.doesNotMatch(JSON.stringify(verified), /sensitive|repository:owner\/router/);
  assert.match(verified.find(check => check.name === 'GHCR').detail, /outside the current image upload path/);
  assert.equal(verified.filter(check => ['Docker Hub', 'GHCR'].includes(check.name) && check.verdict === 'verified').length, 2);
  assert.deepEqual(calls.filter(([, , method]) => method === 'DELETE'), [
    ['registry-1.docker.io', '/v2/owner/router/blobs/uploads/fixture', 'DELETE'],
  ]);
  const denied = await probe(403, 'https://other.example/upload/fixture');
  assert.equal(denied.filter(check => ['Docker Hub', 'GHCR'].includes(check.name) && check.verdict === 'denied').length, 2);
  const offOrigin = (await probe(202, 'https://other.example/upload/fixture')).find(check => check.name === 'GHCR');
  assert.equal(offOrigin.verdict, 'unknown');
  assert.match(offOrigin.detail, /outside its authenticated origin/);
  assert.ok(calls.every(([hostname]) => hostname !== 'other.example'));
});

test('superseded default-branch candidates cannot publish a release tag', () => {
  const { jobs } = parse(sources['release.yml']);
  const release = jobs['auto-release'];
  const manual = jobs['manual-release'];
  for (const job of [release, manual]) {
    const version = job.steps.find(step => step.id === 'version');
    assert.match(version.run, /--expected-main-sha "\$GITHUB_SHA"/);
  }
  assert.match(release.outputs['should-release'], /steps\.version\.outputs\.superseded != 'true'/);
  assert.match(release.steps.find(step => step.id === 'current_version').if, /steps\.version\.outputs\.superseded != 'true'/);
  const report = manual.steps.find(step => step.name === 'Report a superseded instant release');
  assert.equal(report.if, "steps.version.outputs.superseded == 'true'");
  assert.match(report.run, /exit 1/);
});

test('release verification explains when missing assets require a retry or a new release', () => {
  const { jobs } = parse(sources['verify-releases.yml']);
  const { run } = jobs['verify-release-provenance'].steps.find(step => step.name === 'Download the published release assets');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'router-release-assets-'));
  const mock = `gh() {
    case "$1 $2" in
      'release view') printf '%s\\n' "$MOCK_ASSET_COUNT" ;;
      'release download') printf '%s\\n' "$*" ;;
      *) return 42 ;;
    esac
  }`;
  const verify = count => spawnSync('bash', ['-e', '-o', 'pipefail', '-c', `${mock}\n${run}`], {
    cwd: directory,
    encoding: 'utf8',
    env: { ...process.env, RELEASE_REPOSITORY: 'link-assistant/router', RELEASE_VERSION: '1.2.3', MOCK_ASSET_COUNT: count },
  });
  try {
    const missing = verify('0');
    assert.equal(missing.status, 1, missing.stderr);
    assert.match(missing.stdout, /Release v1\.2\.3 has no uploaded assets/);
    assert.match(missing.stdout, /If the tagged audit passes, confirm npm and PyPI trusted publishing and Docker Hub and GHCR access/);
    assert.match(missing.stdout, /gh workflow run release\.yml --repo link-assistant\/router --ref v1\.2\.3 -f release_mode=publish/);
    assert.match(missing.stdout, /If the immutable tag fails its audit, fix the dependency on main and publish a new audited version/);
    assert.match(missing.stdout, /rerun Verify GitHub Releases on main/);
    assert.ok(!fs.existsSync(path.join(directory, 'published')));

    const available = verify('2');
    assert.equal(available.status, 0, available.stderr);
    assert.equal(available.stdout.trim(), 'release download v1.2.3 --repo link-assistant/router --dir published --clobber');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('scheduled tag reconciliation keeps its normal command and accepts a single pending tag from the inventory', { timeout: 5000 }, () => {
  const { jobs } = parse(sources['verify-releases.yml']);
  const job = jobs['verify-github-releases'];
  const inventory = job.steps.find(step => step.id === 'inventory');
  const reconcile = job.steps.find(step => step.name === 'Verify GitHub Releases');
  const confirm = job.steps.find(step => step.name === 'Confirm verified GitHub releases');
  assert.ok(job.steps.indexOf(inventory) < job.steps.indexOf(reconcile));
  assert.ok(job.steps.indexOf(reconcile) < job.steps.indexOf(confirm));
  assert.equal(reconcile.env.PENDING_TAG, '${{ steps.inventory.outputs.pending_tag }}');
  assert.equal(confirm.if, "steps.inventory.outputs.observation == 'verified'");
  const command = reconcile.run.replaceAll('${{ github.repository }}', 'link-assistant/router');
  for (const [pendingTag, extra] of [['', []], ['v1.31.0', ['--pending-release-tag', 'v1.31.0']]]) {
    const result = spawnSync('bash', ['-euc', `function rust-script { printf '%s\\n' "$@"; }\n${command}`], {
      encoding: 'utf8',
      env: { ...process.env, PENDING_TAG: pendingTag },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.stdout.trim().split('\n'), [
      'scripts/check-github-releases.rs', '--repository', 'link-assistant/router', '--default-branch', 'main', ...extra,
    ]);
  }
});

test('scheduled release provenance checks both public images and all exact package identities', () => {
  const { jobs } = parse(sources['verify-releases.yml']);
  const { steps } = jobs['verify-release-provenance'];
  assert.ok(!steps.some(step => step.uses?.startsWith('docker/login-action@')));
  const provenance = steps.find(step => step.name === 'Verify the latest release matches its tag commit');
  assert.match(provenance.run, /--image "ghcr\.io\//);
  assert.match(provenance.run, /--image "docker\.io\/konard\/link-assistant-router:/);
  const packages = steps.find(step => step.name === 'Verify public package identities');
  assert.equal(packages.if, "${{ !cancelled() && steps.download.outcome == 'success' }}");
  assert.match(packages.run, /for registry in npm python/);
  assert.match(packages.run, /--verify-existing/);
  assert.match(packages.run, /await verifyPublicCrate\(process\.env\.RELEASE_VERSION\)/);
  assert.match(packages.run, /exit "\$status"/);
});

test('prerelease and stable reconciliation verify the version selected by the release job', () => {
  const { jobs } = parse(sources['release.yml']);
  const finalization = jobs['finalize-release'].steps;
  const publicCrate = finalization.findIndex(step => step.run?.includes('await verifyPublicCrate('));
  assert.ok(publicCrate > finalization.findIndex(step => step.name === 'Wait for Crate availability on Crates.io'));
  assert.ok(publicCrate < finalization.findIndex(step => step.name === 'Select the GitHub release channel'));
  const toolsCheckout = finalization.find(step => step.with?.path === '.router-ci-tools');
  assert.equal(toolsCheckout.with.ref, '${{ github.sha }}');
  assert.equal(toolsCheckout.with['fetch-depth'], 0);
  for (const script of ['check-github-releases.rs', 'list-published-release-tags.mjs', 'confirm-tagged-release.mjs', 'select-stable-release.mjs']) {
    assert.ok(toolsCheckout.with['sparse-checkout'].split('\n').includes(`scripts/${script}`));
  }
  assert.equal(finalization.find(step => step.name === 'Verify GitHub Releases')['working-directory'], '.router-ci-tools');
  const phases = [
    [jobs['create-github-release'], 'Create GitHub Release', '1.26.8', []],
    [jobs['finalize-release'], 'Promote verified release to stable and latest', '1.26.7', ['--release-state', 'stable']],
  ];
  for (const [job, publishStep, version, extra] of phases) {
    const checkout = job.steps.find(step => step.uses?.startsWith('actions/checkout@'));
    assert.equal(checkout.with.ref, '${{ needs.resolve-release-source.outputs.sha }}');
    assert.equal(checkout.with['fetch-depth'], 0);
    const verify = job.steps.findIndex(step => step.name === 'Verify GitHub Releases');
    const publish = job.steps.findIndex(step => step.name === publishStep);
    assert.ok(publish >= 0 && publish < verify);
    const reconciliation = job.steps.filter(step => step.run?.includes('scripts/check-github-releases.rs'));
    assert.deepEqual(reconciliation, [job.steps[verify]]);
    const command = job.steps[verify].run.replaceAll('${{ github.repository }}', 'link-assistant/router');
    const result = spawnSync('bash', ['-euc', `function rust-script { printf '%s\\n' "$@"; }\n${command}`], {
      encoding: 'utf8',
      env: { ...process.env, RELEASE_VERSION: version },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.stdout.trim().split('\n'), [
      'scripts/check-github-releases.rs', '--repository', 'link-assistant/router', '--default-branch', 'main',
      '--release-version', version, '--historical-orphans', 'warn', ...extra,
    ]);
  }
});

test('the release pipeline queues by ref and isolates verification of each PR merge commit', () => {
  const { concurrency } = parse(sources['release.yml']);
  assert.deepEqual(concurrency, {
    group: "${{ github.workflow }}-${{ github.ref }}${{ github.event_name == 'pull_request' && format('-{0}', github.sha) || '' }}",
    'cancel-in-progress': false,
    queue: 'max',
  });
});

test('parallel verification has a single writer for each dependency cache', () => {
  const bunSetup = steps => steps.find(step => step.uses?.startsWith('oven-sh/setup-bun@'));
  const manual = parse(sources[MANUAL_WORKFLOW]).jobs;
  for (const job of [manual.lint, manual['bun-tests'], manual.typescript, parse(sources['bindings.yml']).jobs.bindings]) {
    assert.equal(bunSetup(job.steps).with['no-cache'], true);
  }
  assert.ok(mutation(MANUAL_WORKFLOW, doc => { delete bunSetup(doc.jobs.lint.steps).with['no-cache']; }).length);

  const cacheSteps = job => job.steps.filter(step => step.uses?.startsWith('actions/cache'));
  const cargoCaches = job => cacheSteps(job).filter(step => step.with.path.includes('~/.cargo/registry'));
  const { env: releaseEnv, jobs: release } = parse(sources['release.yml']);
  const [lint, ...otherLintCaches] = cargoCaches(release.lint);
  assert.equal(otherLintCaches.length, 0);
  assert.match(lint.uses, /^actions\/cache\/restore@/);
  const [nativeTestCache] = cargoCaches(release.test);
  assert.equal(lint.with.key, nativeTestCache.with.key);
  assert.match(lint.with.key, /-cargo-sources-v2-/);
  assert.doesNotMatch(lint.with.path, /^target$/m);
  assert.doesNotMatch(nativeTestCache.with.path, /^target$/m);

  const checkCache = (steps, condition) => {
    const [restore, save, ...extra] = steps;
    assert.equal(extra.length, 0);
    assert.match(restore.uses, /^actions\/cache\/restore@/);
    assert.match(save.uses, /^actions\/cache\/save@/);
    assert.equal(save.if, `${condition} && steps.${restore.id}.outputs.cache-hit != 'true'`);
    assert.equal(save.with.path, restore.with.path);
    assert.equal(save.with.key, `\${{ steps.${restore.id}.outputs.cache-primary-key }}`);
  };
  for (const job of [release.audit, release.test, release.coverage, release.build]) {
    checkCache(cargoCaches(job), "github.event_name == 'push' && github.ref == 'refs/heads/main'");
  }
  const mainOnly = "github.ref == 'refs/heads/main'";
  const upgrade = parse(sources['upgrade-matrix.yml']).jobs.build;
  const keychain = parse(sources['macos-keychain.yml']).jobs.keychain;
  const mutants = parse(sources['mutants.yml']).jobs.mutants;
  checkCache(cargoCaches(upgrade), mainOnly);
  checkCache(cargoCaches(keychain), mainOnly);
  checkCache(cargoCaches(mutants), `${mainOnly} && matrix.shard == 0`);
  assert.ok(upgrade.steps.some(step => step.with?.name === 'router-under-test'));
  const [benchmarkCache, ...otherBenchmarkCaches] = cacheSteps(parse(sources['benchmarks.yml']).jobs.compare);
  assert.equal(otherBenchmarkCaches.length, 0);
  assert.match(benchmarkCache.uses, /^actions\/cache\/restore@/);
  assert.deepEqual(benchmarkCache.with, nativeTestCache.with);
  const compilationCacheJobs = ['lint', 'audit', 'test', 'build'];
  const longestCacheJob = Math.max(...compilationCacheJobs.map(name => release[name]['timeout-minutes']));
  assert.equal(Number(releaseEnv.SCCACHE_IDLE_TIMEOUT), longestCacheJob * 60);
  for (const [name, job] of Object.entries(release)) {
    const setup = job.steps?.findIndex(step => step.uses?.startsWith('mozilla-actions/sccache-action@')) ?? -1;
    const enable = job.steps?.findIndex(step => step.run?.includes('RUSTC_WRAPPER=sccache')) ?? -1;
    const report = job.steps?.findIndex(step => step.run === 'node scripts/ci-sccache-stats.mjs') ?? -1;
    if (compilationCacheJobs.includes(name)) {
      assert.ok(setup >= 0 && setup < enable, name);
      assert.equal(job.steps[setup].with.version, 'v0.20.1');
      assert.equal(job.steps[setup].with.disable_annotations, true);
      assert.equal(job.steps[enable].id, 'sccache');
      assert.equal(job.steps[enable].shell, 'bash', name);
      const configure = job.steps[enable].run;
      assert.match(configure, /SCCACHE_GHA_ENABLED=true/);
      const localWrites = configure.match(/^if \[\[ "\$GITHUB_REF" != "refs\/heads\/main" \]\]; then\n([\s\S]*?)^fi$/m);
      assert.ok(localWrites, name);
      for (const setting of [
        'SCCACHE_MULTILEVEL_CHAIN=disk,gha',
        'SCCACHE_CACHE_SIZE=512M',
        'SCCACHE_GHA_RW_MODE=READ_ONLY',
        'SCCACHE_SKIP_CACHE_CHECK=true',
      ]) {
        assert.ok(localWrites[1].includes(setting), name);
        assert.equal(configure.split(setting).length, 2, name);
      }
      assert.equal(report, job.steps.length - 1, name);
      assert.equal(job.steps[report].if, "${{ !cancelled() && steps.sccache.outcome == 'success' }}");
    } else {
      assert.equal(setup, -1, name);
      assert.equal(enable, -1, name);
      assert.equal(report, -1, name);
    }
  }
});

test('npm checks restore existing caches but save only on main after a miss', () => {
  const bindings = parse(sources['bindings.yml']).jobs.bindings;
  const lint = parse(sources['release.yml']).jobs.lint;
  const latestNode = "matrix.node == '26.13.1'";
  for (const [job, lockFiles, saveCondition] of [
    [bindings, "'js/package-lock.json'", `github.ref == 'refs/heads/main' && ${latestNode}`],
    [lint, "'ui/package-lock.json', 'experiments/issue-781/package-lock.json'", "github.ref == 'refs/heads/main'"],
  ]) {
    const node = job.steps.find(step => step.uses?.startsWith('actions/setup-node@'));
    assert.equal(node.with['package-manager-cache'], false);
    assert.equal(node.with.cache, undefined);
    const lookup = job.steps.find(step => step.id === 'npm-cache-path');
    assert.match(lookup.run, /npm config get cache/);
    assert.match(lookup.run, /node -p 'process\.arch'/);
    const [restore, save, ...otherCaches] = job.steps.filter(step => step.with?.path === '${{ steps.npm-cache-path.outputs.path }}');
    assert.equal(otherCaches.length, 0);
    assert.match(restore.uses, /^actions\/cache\/restore@/);
    const prefix = 'node-cache-${{ runner.os }}-${{ steps.npm-cache-path.outputs.arch }}-npm-';
    assert.equal(restore.with.key, prefix + `\${{ hashFiles(${lockFiles}) }}`);
    assert.match(save.uses, /^actions\/cache\/save@/);
    assert.equal(save.if, `${saveCondition} && steps.npm-cache.outputs.cache-hit != 'true'`);
    assert.equal(save.with.key, '${{ steps.npm-cache.outputs.cache-primary-key }}');
    assert.ok(job.steps.indexOf(node) < job.steps.indexOf(lookup));
    assert.ok(job.steps.indexOf(lookup) < job.steps.indexOf(restore));
    const installs = job.steps.filter(step => /^npm ci\b/m.test(step.run ?? ''));
    assert.ok(installs.length > 0);
    for (const install of installs) {
      assert.ok(job.steps.indexOf(restore) < job.steps.indexOf(install));
      assert.ok(job.steps.indexOf(install) < job.steps.indexOf(save));
    }
    if (job === bindings) assert.equal(restore.if, latestNode);
  }
});

test('Docker runtime verification reads the shared cache and exports only on main', () => {
  const { runtime } = parse(sources['docker-build.yml']).jobs;
  const build = runtime.steps.find(step => step.uses?.startsWith('docker/build-push-action@'));
  const cache = 'type=gha,scope=pr-runtime-amd64';
  assert.equal(build.with['cache-from'], cache);
  assert.equal(build.with['cache-to'], "${{ github.ref == 'refs/heads/main' && 'type=gha,mode=max,scope=pr-runtime-amd64' || '' }}");
  assert.equal(build.with.push, false);
  assert.equal(build.with.load, true);
});

test('compiler cache notices distinguish storage errors from failed requests', () => {
  const stats = {
    cache_hits: { counts: {} },
    cache_misses: { counts: { Rust: 882 } },
    cache_errors: { counts: {} },
    cache_read_errors: 0,
    cache_write_errors: 565,
  };
  assert.equal(formatCompilerCacheStats({ effective_cache_mode: 'ReadWrite', stats }),
    '0% hits (0 hits, 882 misses), 0 request errors, 0 read errors, 565 write errors');
  assert.equal(formatCompilerCacheStats({
    effective_cache_mode: 'ReadWrite',
    stats: {
      ...stats,
      cache_hits: { counts: { Rust: 11, C: 1 } },
      cache_misses: { counts: { Rust: 4 } },
      cache_errors: { counts: { Rust: 4 } },
      cache_read_errors: 3,
      cache_write_errors: 2,
    },
  }), '60% hits (12 hits, 4 misses), 4 request errors, 3 read errors, 2 write errors');
});

test('compiler cache counters distinguish an unavailable server from zero activity', () => {
  const stats = {
    cache_hits: { counts: {} },
    cache_misses: { counts: {} },
    cache_errors: { counts: {} },
    cache_read_errors: 0,
    cache_write_errors: 0,
  };
  assert.equal(formatCompilerCacheStats({ effective_cache_mode: null, stats }), undefined);
  assert.equal(formatCompilerCacheStats({ effective_cache_mode: 'ReadOnly', stats }),
    '0% hits (0 hits, 0 misses), 0 request errors, 0 read errors, 0 write errors');
});

test('coverage uploads reports after generation even if the later ratchet fails', () => {
  const steps = parse(sources['release.yml']).jobs.coverage.steps;
  const generate = steps.findIndex(step => step.name === 'Generate coverage reports');
  const enforce = steps.findIndex(step => step.name === 'Enforce coverage floor and ratchet');
  const upload = steps.findIndex(step => step.name === 'Upload coverage report');
  assert.ok(generate >= 0 && generate < enforce && enforce < upload);
  assert.equal(steps[generate].id, 'coverage-reports');
  assert.equal(steps[upload].if, "${{ !cancelled() && steps.coverage-reports.outcome == 'success' }}");
  assert.equal(steps[upload].with['if-no-files-found'], 'error');
});

test('soak and live diagnostics are uploaded only when they can exist', () => {
  const soakSteps = parse(sources['soak.yml']).jobs.soak.steps;
  const run = soakSteps.findIndex(step => step.name === 'Run soak test');
  const preserve = soakSteps.findIndex(step => step.name === 'Preserve soak diagnostics');
  assert.ok(run >= 0 && run < preserve);
  assert.equal(soakSteps[run].id, 'soak-test');
  assert.match(soakSteps[run].run, /tee soak\.log/);
  assert.equal(soakSteps[preserve].if, "${{ !cancelled() && (steps.soak-test.outcome == 'success' || steps.soak-test.outcome == 'failure') }}");
  assert.equal(soakSteps[preserve].with['if-no-files-found'], 'error');

  const liveSteps = parse(sources['live-tier.yml']).jobs['live-tier'].steps;
  const diagnostics = liveSteps.find(step => step.name === 'Upload the zai-only-entitlements result');
  assert.equal(diagnostics.if, "${{ !cancelled() && hashFiles('target/verification/**') != '' }}");
  assert.equal(diagnostics.with['if-no-files-found'], 'error');
});

test('Nix packages use parallel code generation and an Intel-specific LTO setting', () => {
  const flake = fs.readFileSync(new URL('../../flake.nix', import.meta.url), 'utf8');
  assert.match(flake, /optionalAttrs pkgs\.stdenv\.hostPlatform\.isDarwin \{\s+CARGO_PROFILE_RELEASE_LTO = if isIntelMac pkgs then "off" else "thin";\s+CARGO_PROFILE_RELEASE_CODEGEN_UNITS = "16";\s+\}/);
  assert.match(flake, /optionalAttrs \(isIntelMac pkgs\) \{\s+AWS_LC_SYS_CMAKE_BUILDER = "1";\s+\}/);
  const packageJob = parse(sources['nix.yml']).jobs.package;
  assert.equal(packageJob['timeout-minutes'], 45);
  assert.deepEqual(packageJob.strategy.matrix.include.map(entry => entry.system), [
    'x86_64-linux', 'aarch64-linux', 'x86_64-darwin', 'aarch64-darwin',
  ]);
});

test('the first failed Rust lock audit preserves a failing exit and still audits later locks', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'router-audit-locks-'));
  try {
    const bin = path.join(directory, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'cargo'), '#!/bin/bash\nprintf "%s\\n" "$3" >> calls\n[[ "$3" != Cargo.lock ]]\n', { mode: 0o755 });
    const locks = [
      'Cargo.lock',
      'rust/fuzz/Cargo.lock',
      'experiments/issue-725/test-sharder/Cargo.lock',
      'scripts/ci/cargo-tools/cargo-audit/Cargo.lock',
      'scripts/ci/cargo-tools/rust-script/Cargo.lock',
    ];
    for (const lock of locks) {
      fs.mkdirSync(path.dirname(path.join(directory, lock)), { recursive: true });
      fs.writeFileSync(path.join(directory, lock), '');
    }
    const result = spawnSync('bash', [path.resolve('scripts/audit-ci-lockfiles.sh'), 'rust'], {
      cwd: directory, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    });
    assert.equal(result.status, 1, result.stderr);
    assert.deepEqual(fs.readFileSync(path.join(directory, 'calls'), 'utf8').trim().split('\n'), locks);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('the Python audit syncs locked dependencies without installing the project', { timeout: 10_000 }, () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'router-python-audit-'));
  try {
    const bin = path.join(directory, 'bin');
    const calls = path.join(directory, 'calls');
    const python = path.join(bin, 'python3');
    fs.mkdirSync(bin);
    fs.writeFileSync(python, '#!/bin/bash\nexit 1\n', { mode: 0o755 });
    fs.writeFileSync(path.join(bin, 'uv'), `#!/bin/bash
printf '%s\\t%s\\n' "$UV_PROJECT_ENVIRONMENT" "$*" >> calls
[[ "$1" != "$UV_TEST_FAILURE" ]]
`, { mode: 0o755 });
    const sync = `sync --project packages/python --python ${python} --locked --no-install-project`;
    const run = `run --project packages/python --python ${python} --no-sync python3 -m pip_audit --skip-editable`;
    for (const [failure, status, expected] of [['', 0, [sync, run]], ['sync', 1, [sync]], ['run', 1, [sync, run]]]) {
      fs.writeFileSync(calls, '');
      const result = spawnSync('bash', [path.resolve('scripts/audit-ci-lockfiles.sh'), 'python'], {
        cwd: directory, encoding: 'utf8',
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, ROUTER_AUDIT_INPUTS: directory, UV_TEST_FAILURE: failure },
      });
      assert.equal(result.status, status, result.stderr);
      const rows = fs.readFileSync(calls, 'utf8').trimEnd().split('\n').map(line => line.split('\t'));
      assert.deepEqual(rows.map(([, invocation]) => invocation), expected);
      const [[venv]] = rows;
      assert.ok(venv.endsWith(`${path.sep}venv`));
      assert.ok(rows.every(([runtime]) => runtime === venv));
      assert.equal(fs.existsSync(path.dirname(venv)), false);
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('release audits stage the exact committed inputs without materializing package code or symlinks', { timeout: 10_000 }, () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'router-release-locks-'));
  try {
    const git = (...args) => {
      const result = spawnSync('git', args, { cwd: directory, encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
      return result.stdout.trim();
    };
    const write = (file, contents) => {
      const target = path.join(directory, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, contents);
    };
    const commit = () => {
      git('add', '--all');
      git('-c', 'user.name=Router Test', '-c', 'user.email=ci@example.invalid', '-c', 'core.hooksPath=/dev/null',
        'commit', '--quiet', '-m', 'Audit fixture');
      return git('rev-parse', 'HEAD');
    };
    const declarations = [
      'Cargo.lock', 'rust/fuzz/Cargo.lock', 'experiments/issue-725/test-sharder/Cargo.lock',
      'scripts/ci/cargo-tools/cargo-audit/Cargo.lock', 'scripts/ci/cargo-tools/rust-script/Cargo.lock',
      'packages/python/pyproject.toml', 'packages/python/uv.lock',
      ...['js', 'ts', 'scripts/ci', 'experiments/issue-781', 'ui'].flatMap(project =>
        [`${project}/package.json`, `${project}/package-lock.json`]),
    ];
    const script = path.resolve('scripts/audit-ci-lockfiles.sh');
    const stage = (commit, output) => spawnSync('bash', [script, 'snapshot', commit, output], {
      cwd: directory, encoding: 'utf8',
    });
    git('init', '--quiet');
    git('config', 'core.symlinks', 'true');
    for (const file of declarations) write(file, `locked: ${file}\n`);
    write('packages/python/setup.py', 'package source');
    write('js/.npmrc', 'package options');
    const source = commit();
    write('Cargo.lock', 'different local tree\n');
    assert.notEqual(commit(), source);
    const snapshot = path.join(directory, '.git', 'snapshot');
    const staged = stage(source, snapshot);
    assert.equal(staged.status, 0, staged.stderr);
    for (const file of declarations) {
      assert.equal(fs.readFileSync(path.join(snapshot, file), 'utf8'), `locked: ${file}\n`);
    }
    for (const file of ['packages/python/setup.py', 'js/.npmrc']) {
      assert.equal(fs.existsSync(path.join(snapshot, file)), false);
    }
    const uvLock = path.join(directory, 'packages/python/uv.lock');
    fs.unlinkSync(uvLock);
    fs.symlinkSync('pyproject.toml', uvLock);
    const rejected = stage(commit(), path.join(directory, '.git', 'symlink'));
    assert.notEqual(rejected.status, 0);
    assert.match(rejected.stderr, /not a regular Git blob: packages\/python\/uv\.lock/);
    fs.unlinkSync(uvLock);
    const missing = stage(commit(), path.join(directory, '.git', 'missing'));
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /Missing required audit input: packages\/python\/uv\.lock/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('tagged release source must equal the audited commit and dispatch must yield a run receipt', () => {
  const jobs = parse(sources['release.yml']).jobs;
  const sourceJob = jobs['resolve-release-source'];
  assert.equal(sourceJob.steps.length, 1);
  const [resolve] = sourceJob.steps;
  assert.equal(resolve.id, 'source');
  assert.equal(resolve.env.GH_TOKEN, '${{ github.token }}');
  assert.ok(jobs['pipeline-summary'].needs.includes('resolve-release-source'));
  const [dispatch] = jobs['dispatch-tagged-release'].steps;
  assert.equal(dispatch.id, 'dispatch');
  assert.equal(jobs['dispatch-tagged-release'].outputs['run-id'], '${{ steps.dispatch.outputs.run_id }}');
  assert.equal(jobs['confirm-tagged-release'].steps.at(-1).env.TAGGED_RUN_ID, '${{ needs.dispatch-tagged-release.outputs.run-id }}');
  assert.ok(jobs['pipeline-summary'].needs.includes('confirm-tagged-release'));
  assert.ok(jobs['create-github-release'].steps.every(step => !step.run?.includes('/dispatches')));
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'router-release-workflow-'));
  try {
    const auditedCommit = 'a'.repeat(40);
    const run = (commands, env) => spawnSync('bash', ['-eo', 'pipefail', '-c', commands], {
      cwd: directory,
      encoding: 'utf8',
      env: {
        ...process.env, GITHUB_OUTPUT: 'outputs', GITHUB_STEP_SUMMARY: 'summary',
        GITHUB_SHA: auditedCommit, GITHUB_REF_NAME: 'v1.2.3', RELEASE_MODE: 'publish',
        GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'link-assistant/router',
        RELEASE_VERSION: '1.2.3', ...env,
      },
    });
    const resolveMock = `
      gh() {
        [ "$*" = 'api repos/link-assistant/router/commits/refs/tags/v1.2.3 --jq .sha' ] || return 42
        [ -n "$TAG_COMMIT" ] || return 23
        echo "$TAG_COMMIT"
      }`;
    const resolveTag = env => run(`${resolveMock}\n${resolve.run}`, env);
    const missing = resolveTag({ TAG_COMMIT: '' });
    assert.equal(missing.status, 23, missing.stderr);
    assert.match(missing.stdout, /Check the tag and Actions repository access/);
    const invalid = resolveTag({ TAG_COMMIT: 'not-a-commit' });
    assert.equal(invalid.status, 1, invalid.stderr);
    assert.match(invalid.stderr, /did not return a commit/);
    const moved = resolveTag({ TAG_COMMIT: 'b'.repeat(40) });
    assert.equal(moved.status, 1, moved.stderr);
    assert.match(moved.stderr, /Release tag moved/);
    assert.ok(!fs.existsSync(path.join(directory, 'outputs')));
    const unchanged = resolveTag({ TAG_COMMIT: auditedCommit, RELEASE_VERSION: '' });
    assert.equal(unchanged.status, 0, unchanged.stderr);
    assert.equal(fs.readFileSync(path.join(directory, 'outputs'), 'utf8'), `sha=${auditedCommit}\nversion=1.2.3\n`);
    const dispatchMock = `
      gh() {
        [ "$*" = 'api --method POST repos/link-assistant/router/actions/workflows/release.yml/dispatches -f ref=v1.2.3 -f inputs[release_mode]=publish -f inputs[bump_type]=patch -F return_run_details=true' ] || return 42
        echo "$RECEIPT"
      }`;
    const empty = run(`${dispatchMock}\n${dispatch.run}`, { RECEIPT: '{}' });
    assert.equal(empty.status, 1, empty.stderr);
    assert.match(empty.stdout, /returned no run ID/);
    assert.ok(!fs.existsSync(path.join(directory, 'summary')));
    const receipt = run(`${dispatchMock}\n${dispatch.run}`, { RECEIPT: '{"workflow_run_id":123}' });
    assert.equal(receipt.status, 0, receipt.stderr);
    assert.match(fs.readFileSync(path.join(directory, 'outputs'), 'utf8'), /\nrun_id=123\n$/);
    assert.match(fs.readFileSync(path.join(directory, 'summary'), 'utf8'), /github\.com\/link-assistant\/router\/actions\/runs\/123/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('lane-introduced lint checks always run on the caller commit and elsewhere only when present', { timeout: 30_000 }, () => {
  const jobs = parse(sources[MANUAL_WORKFLOW]).jobs;
  for (const [command, file] of Object.entries(LANE_FILES)) {
    assert.equal(jobs.lint.steps.find(step => step.run === command)?.if,
      `\${{ inputs.sha == github.sha || hashFiles('${file}') != '' }}`, command);
    assert.ok(fs.existsSync(file), `${file} must exist on the lane's own commit`);
  }
  const runnerDiagnostics = doc => doc.jobs['node-tests'].steps.find(step => step.name === 'Collect runner scheduling diagnostics');
  const diagnostics = runnerDiagnostics({ jobs });
  assert.equal(diagnostics?.if, "${{ always() && runner.debug == '1' }}");
  assert.equal(diagnostics['continue-on-error'], true);
  const conditional = Object.values(jobs).flatMap(job => job.steps)
    .filter(step => step.run && step.if && step !== diagnostics);
  const expectedConditional = [
    ...Object.keys(LANE_FILES),
    ...Array(3).fill(PREPARE_BENCHMARK_BASE_COMPILER.run),
    ...Array(3).fill(APPLY_BENCHMARK_BASE_COMPILER.run),
  ];
  assert.deepEqual(conditional.map(step => step.run).sort(), expectedConditional.sort());
  const step = (doc, command) => doc.jobs.lint.steps.find(entry => entry.run === command);
  for (const change of [
    doc => { step(doc, 'node scripts/check-manual-development-workflows.mjs').if = "${{ hashFiles('scripts/check-manual-development-workflows.mjs') != '' }}"; },
    doc => { step(doc, 'node --test scripts/test/manual-development.test.mjs').if = "${{ inputs.sha == github.sha || hashFiles('package.json') != '' }}"; },
    doc => { step(doc, 'node scripts/lint-js-first.mjs').if = "${{ inputs.sha == github.sha || hashFiles('scripts/lint-js-first.mjs') != '' }}"; },
    doc => { delete step(doc, 'bun test tools/translation/test/matrix-trace-writer.test.mjs').if; },
    doc => { runnerDiagnostics(doc).if = '${{ always() }}'; },
  ]) assert.ok(mutation(MANUAL_WORKFLOW, change).length);
});
test('malformed and duplicate YAML keys fail closed', { timeout: 30_000 }, () => {
  for (const source of ['jobs: [', 'jobs: {}\njobs: {}\n', 'null\n']) {
    assert.ok(auditManualDevelopment({ ...sources, [MANUAL_WORKFLOW]: source }).length);
  }
});

test('aggregate admits Rust only after all stages pass, rejecting failed, cancelled, skipped, missing and unknown stages', { timeout: 30_000 }, () => {
  const passed = Object.fromEntries(MANUAL_STAGES.map(([id]) => [id, { result: 'success' }]));
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'manual-aggregate-'));
  try {
    let index = 0;
    const run = value => {
      const output = path.join(directory, `output-${index++}`);
      fs.writeFileSync(output, '');
      const result = spawnSync(MANUAL_AGGREGATE, { shell: true, encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: output, STAGE_RESULTS: JSON.stringify(value) } });
      return { ...result, output: fs.readFileSync(output, 'utf8') };
    };
    const green = run(passed);
    assert.equal(green.status, 0, green.stderr);
    assert.match(green.stdout, /strict parity is unverified/);
    assert.equal(green.output, 'rust_allowed=true\n');
    const rejected = [
      ...['failure', 'cancelled', 'skipped'].map(status => ({ ...passed, lint: { result: status } })),
      (() => { const missing = { ...passed }; delete missing.typescript; return missing; })(),
      { ...passed, unreviewed: { result: 'success' } },
    ];
    for (const value of rejected) {
      const result = run(value);
      assert.notEqual(result.status, 0);
      assert.equal(result.output, '', 'a rejected aggregate must not admit Rust');
    }
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});
test('local runner executes all active commands and cannot produce strict parity evidence', () => {
  const visited = [];
  const report = runManualDevelopment({ run: (id, command) => { visited.push([id, command]); return { status: 0 }; } });
  assert.deepEqual(visited, MANUAL_STAGES.flatMap(([id, commands]) => commands.map(command => [id, command])));
  assert.equal(report.developmentChecksPassed, true);
  for (const key of ['strictParity', 'fullGatePassed', 'rustAllowed']) assert.equal(report[key], false);
  const failed = runManualDevelopment({ run: () => ({ status: null, signal: 'SIGTERM' }) });
  assert.equal(failed.developmentChecksPassed, false);
  assert.equal(failed.failures.length, MANUAL_STAGES.length);
  assert.ok(failed.failures.every(row => row.signal === 'SIGTERM'));
});
