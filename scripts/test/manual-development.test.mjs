import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { auditManualDevelopment, readWorkflowSources } from '../check-manual-development-workflows.mjs';
import { MANUAL_STAGES, MANUAL_WORKFLOW, MANUAL_AGGREGATE, RUST_BLOCK, LANE_FILES } from '../manual-development-policy.mjs';
import { runManualDevelopment } from '../check-manual-development-local.mjs';
import { auditWorkflows, STAGES } from '../check-js-first-workflows.mjs';
import { isCiObserverJob } from '../ci-observer-jobs.mjs';
import { validateRegistryCredentials } from '../release-preflight.mjs';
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

test('actual manual workflow is SHA-pinned, fail-closed, and preserves the complete strict source policy', { timeout: 30_000 }, () => {
  assert.deepEqual(auditManualDevelopment(sources), []);
  const strict = parse(sources['javascript-first.yml']);
  assert.deepEqual(Object.keys(strict.jobs), [...STAGES, 'complete']);
  assert.equal(strict.jobs.parity['timeout-minutes'], 240);
  const before = { ...sources };
  delete before[MANUAL_WORKFLOW];
  for (const [name, source] of Object.entries(before)) {
    if (name === 'javascript-first.yml') continue;
    const doc = parse(source);
    for (const [id, job] of Object.entries(doc.jobs)) {
      if (job.uses === `./.github/workflows/${MANUAL_WORKFLOW}`) job.uses = './.github/workflows/javascript-first.yml';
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
    doc => { doc.jobs['node-tests'].steps[0].with.ref = 'main'; },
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
    }).some(error => error.includes('retain queued runs')), name);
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

test('base coverage is an explicit manual diagnostic and requires the gated base', { timeout: 30_000 }, () => {
  for (const change of [
    doc => { doc.on.workflow_dispatch.inputs.measure_base_coverage.default = true; },
    doc => { delete doc.on.workflow_dispatch.inputs.measure_base_coverage; },
    doc => { doc.on.pull_request.types.push('labeled'); },
    doc => { doc.jobs.compare.env.MEASURE_BASE_COVERAGE = "${{ inputs.measure_base_coverage }}"; },
    doc => { doc.jobs.compare.needs = ['javascript', 'resolve-base']; },
    doc => { doc.jobs['base-javascript'].with.sha = 'main'; },
  ]) assert.ok(mutation('benchmarks.yml', change).length);
});

test('benchmark base recovery is limited to the exact broken PR base with unchanged benchmark inputs', t => {
  const jobs = parse(sources['benchmarks.yml']).jobs;
  const resolver = jobs['resolve-base'].steps.find(step => step.id === 'source');
  const broken = '9c5aee13fd88f4a1174ce83f9f943f7574a12517';
  const ancestor = '481fd09a5f8419a210846b3e6863f7e6b2ec6f54';
  const other = 'a'.repeat(40);
  const excludedFiles = [
    '.github/workflows/workflows.yml',
    'experiments/issue-697/http-clients/pom.xml',
    'js/package-lock.json',
    'js/package.json',
    'ts/package-lock.json',
    'ts/package.json',
  ];
  const expectedDiffArgs = [
    'diff', '--quiet', '--no-ext-diff', '--no-renames', ancestor, broken, '--', '.',
    ...excludedFiles.map(file => `:(exclude,top,literal)${file}`),
  ].join('\n');
  const commands = `
    git() {
      case "$1" in
        rev-parse) printf '%s\\n' "$RESOLVED_SHA" ;;
        merge-base)
          [[ "$*" == "merge-base --is-ancestor $ANCESTOR_SHA $RESOLVED_SHA" ]] &&
            [[ "$ANCESTOR_STATUS" == '0' ]] ;;
        diff)
          [[ "$(printf '%s\\n' "$@")" == "$EXPECTED_DIFF_ARGS" ]] &&
            [[ "$DIFF_STATUS" == '0' ]] ;;
        *) return 1 ;;
      esac
    }
    ${resolver.run}`;
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'router-benchmark-base-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const output = path.join(directory, 'output');
  const run = (event, sha, ancestry = '0', diff = '0') => {
    fs.writeFileSync(output, '');
    const result = spawnSync('bash', ['-eo', 'pipefail', '-c', commands], {
      encoding: 'utf8',
      env: {
        ...process.env, BASE_REF: sha, GITHUB_EVENT_NAME: event, RESOLVED_SHA: sha,
        ANCESTOR_SHA: ancestor, ANCESTOR_STATUS: ancestry, DIFF_STATUS: diff,
        EXPECTED_DIFF_ARGS: expectedDiffArgs,
        GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: '/dev/null',
      },
    });
    return { ...result, shaOutput: fs.readFileSync(output, 'utf8') };
  };
  const recovered = run('pull_request', broken);
  assert.equal(recovered.status, 0, recovered.stderr);
  assert.equal(recovered.shaOutput, `sha=${ancestor}\n`);
  assert.equal(run('workflow_dispatch', broken).shaOutput, `sha=${broken}\n`);
  assert.equal(run('pull_request', other).shaOutput, `sha=${other}\n`);
  for (const [ancestry, diff] of [['1', '0'], ['0', '1'], ['0', '128']]) {
    const refused = run('pull_request', broken, ancestry, diff);
    assert.equal(refused.status, 1, refused.stderr);
    assert.match(refused.stdout, /unchanged benchmark inputs/);
    assert.equal(refused.shaOutput, '');
  }
  assert.equal(jobs['base-javascript'].with.sha, '${{ needs.resolve-base.outputs.sha }}');
  assert.equal(jobs.compare.steps.find(step => step.name === 'Check out the gated base').env.BASE_REF,
    '${{ needs.resolve-base.outputs.sha }}');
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
  assert.equal(releaseAudit.steps[1].with.ref, releaseAudit.env.RELEASE_SHA);
  assert.equal(releaseAudit.steps.at(-1).if, 'env.RELEASE_SHA != github.sha');
  const preflight = workflow.jobs['release-preflight'];
  assert.ok(preflight.needs.includes('release-audit'));
  assert.match(preflight.if, /needs\.release-audit\.result == 'success' && github\.event_name == 'workflow_dispatch'/);
  assert.ok(workflow.jobs['create-github-release'].needs.includes('release-preflight'));
  assert.match(workflow.jobs['create-github-release'].if, /startsWith\(github\.ref, 'refs\/tags\/v'\) && needs\.release-preflight\.result == 'success'/);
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

test('prerelease and stable reconciliation verify the version selected by the release job', () => {
  const { jobs } = parse(sources['release.yml']);
  const phases = [
    [jobs['create-github-release'], 'Create GitHub Release', '1.26.8'],
    [jobs['finalize-release'], 'Promote verified release to stable and latest', '1.26.7'],
  ];
  for (const [job, publishStep, version] of phases) {
    const checkout = job.steps.find(step => step.uses?.startsWith('actions/checkout@'));
    assert.equal(checkout.with.ref, '${{ needs.resolve-release-source.outputs.sha }}');
    assert.equal(checkout.with['fetch-depth'], 0);
    const verify = job.steps.findIndex(step => step.name === 'Verify GitHub Releases');
    const publish = job.steps.findIndex(step => step.name === publishStep);
    assert.ok(publish >= 0 && publish < verify);
    const command = job.steps[verify].run.replaceAll('${{ github.repository }}', 'link-assistant/router');
    const result = spawnSync('bash', ['-euc', `function rust-script { printf '%s\\n' "$@"; }\n${command}`], {
      encoding: 'utf8',
      env: { ...process.env, RELEASE_VERSION: version },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.stdout.trim().split('\n'), [
      'scripts/check-github-releases.rs', '--repository', 'link-assistant/router', '--default-branch', 'main',
      '--release-version', version, '--historical-orphans', 'warn',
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
  const release = parse(sources['release.yml']).jobs;
  const [lint, ...otherLintCaches] = cacheSteps(release.lint);
  assert.equal(otherLintCaches.length, 0);
  assert.match(lint.uses, /^actions\/cache\/restore@/);
  assert.equal(lint.with.key, cacheSteps(release.test)[0].with.key);

  const checkCache = (job, condition) => {
    const [restore, save, ...extra] = cacheSteps(job);
    assert.equal(extra.length, 0);
    assert.match(restore.uses, /^actions\/cache\/restore@/);
    assert.match(save.uses, /^actions\/cache\/save@/);
    assert.equal(save.if, `${condition} && steps.${restore.id}.outputs.cache-hit != 'true'`);
    assert.equal(save.with.path, restore.with.path);
    assert.equal(save.with.key, `\${{ steps.${restore.id}.outputs.cache-primary-key }}`);
  };
  for (const job of [release.audit, release.test, release.coverage, release.build]) {
    checkCache(job, "github.event_name == 'push' && github.ref == 'refs/heads/main'");
  }
  const compilationCacheJobs = ['lint', 'audit', 'test', 'build'];
  for (const [name, job] of Object.entries(release)) {
    const setup = job.steps?.findIndex(step => step.uses?.startsWith('mozilla-actions/sccache-action@')) ?? -1;
    const enable = job.steps?.findIndex(step => step.run?.includes('RUSTC_WRAPPER=sccache')) ?? -1;
    if (compilationCacheJobs.includes(name)) {
      assert.ok(setup >= 0 && setup < enable, name);
      assert.match(job.steps[enable].run, /SCCACHE_GHA_ENABLED=true/);
    } else {
      assert.equal(setup, -1, name);
      assert.equal(enable, -1, name);
    }
  }
  checkCache(parse(sources['mutants.yml']).jobs.mutants, 'matrix.shard == 0');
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

test('tagged release source must equal the audited commit and dispatch must yield a run receipt', () => {
  const jobs = parse(sources['release.yml']).jobs;
  const resolve = jobs['resolve-release-source'].steps.find(step => step.id === 'source').run;
  const dispatch = jobs['create-github-release'].steps.find(step => step.name === 'Dispatch publishing with the release tag as source').run;
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'router-release-workflow-'));
  try {
    const run = (commands, env) => spawnSync('bash', ['-eo', 'pipefail', '-c', commands], {
      cwd: directory,
      encoding: 'utf8',
      env: {
        ...process.env, GITHUB_OUTPUT: 'outputs', GITHUB_STEP_SUMMARY: 'summary',
        GITHUB_SHA: 'audited-commit', GITHUB_REF_NAME: 'v1.2.3', RELEASE_MODE: 'publish',
        GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'link-assistant/router',
        RELEASE_VERSION: '1.2.3', ...env,
      },
    });
    const resolveMock = 'git() { case "$1" in fetch) ;; rev-parse) echo "$TAG_COMMIT";; *) return 42;; esac; }';
    const moved = run(`${resolveMock}\n${resolve}`, { TAG_COMMIT: 'different-commit' });
    assert.equal(moved.status, 1, moved.stderr);
    assert.match(moved.stderr, /Release tag moved/);
    assert.ok(!fs.existsSync(path.join(directory, 'outputs')));
    const unchanged = run(`${resolveMock}\n${resolve}`, { TAG_COMMIT: 'audited-commit' });
    assert.equal(unchanged.status, 0, unchanged.stderr);
    assert.equal(fs.readFileSync(path.join(directory, 'outputs'), 'utf8'), 'sha=audited-commit\nversion=1.2.3\n');
    const dispatchMock = `
      gh() {
        [ "$*" = 'api --method POST repos/link-assistant/router/actions/workflows/release.yml/dispatches -f ref=v1.2.3 -f inputs[release_mode]=publish -f inputs[bump_type]=patch -F return_run_details=true' ] || return 42
        echo "$RECEIPT"
      }`;
    const empty = run(`${dispatchMock}\n${dispatch}`, { RECEIPT: '{}' });
    assert.equal(empty.status, 4, empty.stderr);
    assert.ok(!fs.existsSync(path.join(directory, 'summary')));
    const receipt = run(`${dispatchMock}\n${dispatch}`, { RECEIPT: '{"workflow_run_id":123}' });
    assert.equal(receipt.status, 0, receipt.stderr);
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
  assert.deepEqual(conditional.map(step => step.run).sort(), Object.keys(LANE_FILES).sort());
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
