import assert from 'node:assert/strict';
import test from 'node:test';
import { groupedPullRequests, isRelevant, parseRawDiff, releaseInputs, scopedWorkflows, selectPullRequestWork, selectWork } from '../ci-scope.mjs';

const base = '1'.repeat(40);
const previous = '2'.repeat(40);
const head = '3'.repeat(40);
const merge = '4'.repeat(40);
const tested = '5'.repeat(40);
const zero = '0'.repeat(40);
const empty = 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391';
const blob = 'a'.repeat(40);
const solverHash = '67c2ecebcb47edab191abe793bbf62bfaeb1b231';
const solverLine = '# .gitkeep file auto-generated at 2026-12-03T12:04:29.988Z for PR creation at branch issue-840-2a1724a5060d for issue https://github.com/link-assistant/router/issues/840';
const solverCleanup = record('.gitkeep', { status: 'D', newMode: '000000', oldHash: solverHash, newHash: zero });

function record(path, { status = 'M', oldMode = '100644', newMode = '100644', oldHash = blob, newHash = empty } = {}) {
  return `:${oldMode} ${newMode} ${oldHash} ${newHash} ${status}\0${path}\0`;
}

const added = path => record(path, { status: 'A', oldMode: '000000', oldHash: zero });
const removed = path => record(path, { status: 'D', newMode: '000000', oldHash: empty, newHash: zero });

function pullRequest({
  delta = solverCleanup,
  combined = record('rust/src/proxy.rs'),
  ancestor = true,
  verifiedDelta = solverCleanup,
  verifiedParent = previous,
  firstParent,
  earlierDelta = verifiedDelta,
  parentChain = [[previous, firstParent, earlierDelta]],
  parents = `${base} ${head}`,
  action = 'synchronize',
} = {}) {
  return {
    profile: 'release.yml',
    eventName: 'pull_request',
    event: {
      action, before: previous, after: head,
      pull_request: { base: { sha: base }, head: { sha: head, ref: 'branch', repo: { id: 21 } } },
    },
    sha: merge,
    repository: 'org/router',
    git(args) {
      switch (args[0]) {
        case 'rev-parse':
          if (args[1] !== '--verify') return merge;
          return parentChain.find(([child]) => args[2] === `${child}^1`)[1];
        case 'show': return args.at(-1) === tested ? `${base} ${verifiedParent}` : parents;
        case 'diff':
          assert.ok(args.includes('--no-renames'));
          assert.ok(args.includes('-z'));
          assert.equal(args.at(-1), '--');
          if (args.at(-3) === base && args.at(-2) === merge) return combined;
          if (args.at(-3) === previous && args.at(-2) === head) return delta;
          if (args.at(-2) === head) {
            const ancestor = parentChain.find(([, parent]) => args.at(-3) === parent);
            if (ancestor) return ancestor[2];
          }
          if (args.at(-3) === tested && args.at(-2) === merge) return verifiedDelta;
          throw new Error('unexpected diff range');
        case 'merge-base':
          if (ancestor) return '';
          throw new Error('not an ancestor');
        case 'cat-file':
          if (args[1] === '-e') return '';
          assert.equal(args[2], solverHash);
          return args[1] === '-s' ? String(solverLine.length) : solverLine;
        case 'fetch': return '';
        default: throw new Error('unexpected Git command');
      }
    },
    gh: successfulHistory(),
  };
}

function successfulHistory({
  sha = previous,
  id = 357,
  run = {},
  jobs = [{ name: 'JavaScript first (same commit) / JavaScript fully green', conclusion: 'success' }],
  laterJobs = [],
  artifacts = [{ name: `node-case-deadlines-typescript-${tested}`, expired: false }],
  laterArtifacts = [],
} = {}) {
  return (route, paginate = false) => {
    if (route.includes('/attempts/')) {
      assert.ok(route.includes(`runs/${id}/attempts/1/jobs`));
      assert.equal(paginate, true);
      return [{ jobs }, { jobs: laterJobs }];
    }
    if (route.includes('/artifacts?')) {
      assert.equal(paginate, true);
      return [{ artifacts }, { artifacts: laterArtifacts }];
    }
    assert.ok(route.includes(`head_sha=${sha}`));
    return {
      workflow_runs: [{
        head_sha: sha,
        head_branch: 'branch',
        head_repository: { id: 21 },
        path: '.github/workflows/release.yml',
        event: 'pull_request',
        id,
        run_attempt: 1,
        status: 'completed',
        conclusion: 'success',
        ...run,
      }],
    };
  };
}

test('only empty regular placeholders and the single issue-solver marker qualify', () => {
  const cases = [
    added('.gitkeep'), removed('folder/.gitkeep'),
    record('regular/.gitkeep'),
    record('data/.gitkeep', { status: 'A', oldMode: '000000', oldHash: zero, newHash: blob }),
    record('symlink/.gitkeep', { status: 'A', oldMode: '000000', oldHash: zero, newMode: '120000' }),
    record('executable/.gitkeep', { status: 'A', oldMode: '000000', oldHash: zero, newMode: '100755' }),
    added('.gitkeep\nwith another line'), solverCleanup,
    record('nested/.gitkeep', { status: 'D', newMode: '000000', oldHash: solverHash, newHash: zero }),
  ];
  assert.deepEqual(parseRawDiff(cases.join(''), () => solverLine).map(change => change.placeholder), [true, true, false, false, false, false, false, true, false]);
  assert.equal(parseRawDiff(solverCleanup, () => solverLine + '\nextra')[0].placeholder, false);
  assert.throws(() => parseRawDiff(cases[0].slice(0, -1)));
  assert.throws(() => parseRawDiff(added('invalid\ufffdname')));
});

test('PRs use all paths in the actual merge tree, including deletions and the 301st path', () => {
  const docs = Array.from({ length: 300 }, (_, index) => added(`docs/page-${index}.md`)).join('');
  const combined = docs + removed('rust/src/proxy.rs');
  assert.deepEqual(selectWork(pullRequest({ combined, action: 'opened' })), {
    selected: true, reason: 'complete PR merge diff', compared: base, files: 301,
  });
  assert.equal(selectWork(pullRequest({ combined, delta: combined })).selected, true);
  assert.equal(selectWork(pullRequest({ combined: docs, delta: docs })).selected, false);
  assert.equal(selectWork(pullRequest({ combined: '', parents: `${head} ${base}` })).selected, true);
  assert.equal(selectWork(pullRequest({ combined: added('.gitkeep'), action: 'opened' })).selected, false);
});

test('no prior success is needed to skip the known nonfunctional portion of the complete PR diff', () => {
  const input = pullRequest({ combined: added('.gitkeep') + record('README.md') });
  input.gh = () => { throw new Error('unexpected history lookup'); };
  assert.deepEqual(selectWork(input), { selected: false, reason: 'complete PR merge diff', compared: base, files: 2 });
});

test('a late issue-solver placeholder cleanup reuses a completed successful workflow with a green JavaScript aggregate', () => {
  assert.deepEqual(selectWork(pullRequest()), {
    selected: false, reason: 'placeholder cleanup after a verified equivalent tree',
    compared: tested, previousRun: 357, files: 1,
  });
  for (const options of [
    { delta: removed('.gitkeep') + record('rust/src/proxy.rs') },
    { ancestor: false }, { action: 'reopened' },
    { verifiedParent: head }, { verifiedDelta: record('rust/src/proxy.rs') },
  ]) assert.equal(selectWork(pullRequest(options)).selected, true);
  for (const result of [
    { run: { conclusion: 'failure' } }, { run: { status: 'in_progress' } },
    { run: { head_repository: { id: 22 } } }, { run: { path: '.github/workflows/fuzz.yml' } },
    { run: { head_branch: 'other' } }, { artifacts: [] },
    { artifacts: [{ name: `node-case-deadlines-typescript-${tested}`, expired: true }] }, { jobs: [] }, { jobs: [{ name: 'other', conclusion: 'success' }] },
    { laterArtifacts: [{ name: `node-case-deadlines-typescript-${tested}`, expired: false }] },
  ]) assert.equal(selectWork({ ...pullRequest(), gh: successfulHistory(result) }).selected, true);
  assert.equal(selectWork({ ...pullRequest(), gh: () => { throw new Error('API unavailable'); } }).selected, true);
});

test('a tree-empty PR commit reuses green inputs only with the same merge proof as a placeholder edit', () => {
  const input = pullRequest({ delta: '', verifiedDelta: '' });
  assert.deepEqual(selectWork(input), {
    selected: false, reason: 'no changed workflow inputs since the previous verified merge',
    compared: tested, previousRun: 357, files: 0,
  });
  assert.equal(selectWork({ ...input, gh: successfulHistory({ artifacts: [] }) }).selected, true);
  assert.equal(selectWork(pullRequest({ delta: '', verifiedDelta: record('rust/src/proxy.rs') })).selected, true);
});

test('one shared comparison skips every grouped PR profile for the generated initial marker', () => {
  const marker = record('.gitkeep', { status: 'A', oldMode: '000000', oldHash: zero, newHash: solverHash });
  const input = pullRequest({ combined: marker, action: 'opened' });
  let comparisons = 0;
  const decisions = selectPullRequestWork({
    ...input,
    git(args) {
      if (args[0] === 'diff') comparisons++;
      return input.git(args);
    },
    gh() { assert.fail('an isolated marker does not need workflow history'); },
  });
  assert.equal(comparisons, 1);
  assert.deepEqual(Object.keys(decisions), ['workflows.yml', ...Object.keys(groupedPullRequests)]);
  assert.ok(Object.values(decisions).every(decision => decision.selected === false));
});

test('shared PR scope keeps verification evidence tied to the workflow that actually ran', () => {
  const input = pullRequest({ combined: record('docs/guide.md') + record('.github/workflows/nix.yml') });
  const receipt = name => ({ name: `node-case-deadlines-typescript-${name}${tested}`, expired: false });
  const history = successfulHistory({
    run: { path: '.github/workflows/workflows.yml' },
    jobs: [
      { name: 'JavaScript first (same commit) / JavaScript fully green', conclusion: 'success' },
      { name: 'Documentation / JavaScript first (same commit) / JavaScript fully green', conclusion: 'success' },
      { name: 'Nix Packaging / JavaScript first (same commit) / JavaScript fully green', conclusion: 'success' },
    ],
    artifacts: [receipt(''), receipt('documentation.yml-'), receipt('links.yml-')],
  });
  const requests = [];
  const decisions = selectPullRequestWork({
    ...input,
    gh(route, paginate) {
      requests.push(route);
      return history(route, paginate);
    },
  });
  assert.equal(requests.length, 3);
  assert.match(requests[0], /workflows\/workflows\.yml\/runs/);
  assert.equal(decisions['workflows.yml'].previousRun, 357);
  assert.equal(decisions['documentation.yml'].previousRun, 357);
  assert.equal(decisions['links.yml'].selected, true, 'another profile’s gate is insufficient');
  assert.equal(decisions['nix.yml'].selected, true, 'another profile’s receipt is insufficient');
  assert.equal(Object.hasOwn(decisions, 'benchmarks.yml'), false);
});

test('grouped scope can find a profile from before a different activity on the same head', () => {
  const input = pullRequest({ combined: record('docs/guide.md') });
  const common = { path: '.github/workflows/workflows.yml' };
  const synchronized = successfulHistory({
    run: common,
    jobs: [{ name: 'Documentation / JavaScript first (same commit) / JavaScript fully green', conclusion: 'success' }],
    artifacts: [{ name: `node-case-deadlines-typescript-documentation.yml-${tested}`, expired: false }],
  });
  const ready = conclusion => successfulHistory({
    id: 358,
    run: { ...common, conclusion },
    jobs: [
      { name: 'scope / Select checks from the event diff', conclusion: 'success' },
      { name: 'Documentation', conclusion: 'skipped' },
      { name: 'Documentation public links', conclusion: 'skipped' },
    ],
  });
  const documentationDecision = conclusion => selectPullRequestWork({
    ...input,
    gh(route, paginate) {
      const latest = ready(conclusion);
      if (route.includes('/runs/358/')) return latest(route, paginate);
      if (route.includes('/runs/357/')) return synchronized(route, paginate);
      return { workflow_runs: [...latest(route).workflow_runs, ...synchronized(route).workflow_runs] };
    },
  })['documentation.yml'];
  assert.equal(documentationDecision('success').previousRun, 357);
  assert.equal(documentationDecision('failure').selected, true);
});

test('PR reuse finds the successful gate and its receipt beyond the first page', () => {
  const gh = successfulHistory({
    jobs: [],
    laterJobs: [{ name: 'JavaScript first (same commit) / JavaScript fully green', conclusion: 'success' }],
    artifacts: [],
    laterArtifacts: [{ name: `node-case-deadlines-typescript-${tested}`, expired: false }],
  });
  assert.deepEqual(selectWork({ ...pullRequest(), gh }), {
    selected: false, reason: 'placeholder cleanup after a verified equivalent tree',
    compared: tested, previousRun: 357, files: 1,
  });
});

test('a placeholder cleanup recovers a checked result after a successful scope-only push', () => {
  const firstParent = '6'.repeat(40);
  const docs = record('docs/guide.md');
  const scopeOnly = [
    { name: 'scope / Select checks from the event diff', conclusion: 'success' },
    { name: 'JavaScript first (same commit)', conclusion: 'skipped' },
  ];
  const firstRun = successfulHistory({ sha: firstParent, id: 356 });
  const latestRun = (run, jobs = scopeOnly) => successfulHistory({ run, jobs });
  const afterScopeOnlyPush = (latest, changes = {}) => ({
    ...pullRequest({ firstParent, verifiedParent: firstParent, verifiedDelta: docs + solverCleanup, ...changes }),
    gh(route, paginate) {
      if (route.includes(`head_sha=${firstParent}`) || route.includes('/runs/356/')) return firstRun(route, paginate);
      assert.ok(!route.includes('/artifacts?'), 'read receipts only for the run that tested the source');
      return latest(route, paginate);
    },
  });
  assert.deepEqual(selectWork(afterScopeOnlyPush(latestRun({}))), {
    selected: false, reason: 'placeholder cleanup after a verified equivalent tree',
    compared: tested, previousRun: 356, files: 2,
  });
  for (const latest of [latestRun({ conclusion: 'failure' }), latestRun({ status: 'in_progress' }), latestRun({}, scopeOnly.slice(1))]) {
    assert.equal(selectWork(afterScopeOnlyPush(latest)).selected, true);
  }
  for (const changes of [
    { earlierDelta: record('rust/src/proxy.rs') },
    { earlierDelta: docs, verifiedDelta: record('rust/src/proxy.rs') },
    { verifiedParent: previous },
  ]) assert.equal(selectWork(afterScopeOnlyPush(latestRun({}), changes)).selected, true);
});

test('PR reuse crosses unpublished commits within a successful scope-only push', () => {
  const unpublished = '6'.repeat(40);
  const testedHead = '7'.repeat(40);
  const extra = ['8'.repeat(40), '9'.repeat(40)];
  const docs = record('docs/guide.md');
  const noRun = { total_count: 0, workflow_runs: [] };
  const scopeOnly = successfulHistory({ jobs: [
    { name: 'scope / Select checks from the event diff', conclusion: 'success' },
    { name: 'JavaScript first (same commit)', conclusion: 'skipped' },
  ] });
  const testedRun = successfulHistory({ sha: testedHead, id: 355 });
  const input = ({
    latest = scopeOnly, intermediate = () => noRun, intermediateDelta = docs, older = [],
  } = {}) => {
    const parents = [unpublished, ...older, testedHead];
    return {
      ...pullRequest({
        parentChain: parents.map((parent, index) => [
          index === 0 ? previous : parents[index - 1], parent, index === 0 ? intermediateDelta : docs,
        ]),
        verifiedParent: testedHead,
        verifiedDelta: docs + solverCleanup,
      }),
      gh(route, paginate) {
        if (route.includes(`head_sha=${testedHead}`) || route.includes('/runs/355/')) return testedRun(route, paginate);
        if ([unpublished, ...older].some(sha => route.includes(`head_sha=${sha}`))) return intermediate(route);
        return latest(route, paginate);
      },
    };
  };
  const expected = {
    selected: false, reason: 'placeholder cleanup after a verified equivalent tree',
    compared: tested, previousRun: 355, files: 2,
  };
  assert.deepEqual(selectWork(input()), expected);
  assert.deepEqual(selectWork(input({ older: extra.slice(0, 1) })), expected);
  for (const options of [
    { latest: () => noRun },
    { intermediateDelta: record('rust/src/proxy.rs') },
    { intermediate: successfulHistory({ sha: unpublished, run: { conclusion: 'failure' } }) },
    { intermediate: successfulHistory({ sha: unpublished, run: { status: 'in_progress' } }) },
    { intermediate: successfulHistory({ sha: unpublished, run: { head_branch: 'other' } }) },
    { intermediate: () => ({ total_count: 1, workflow_runs: [] }) },
    { intermediate: () => { throw new Error('API unavailable'); } },
    { older: extra },
  ]) assert.equal(selectWork(input(options)).selected, true);
});

test('benchmark scope accepts main pushes and dispatches and skips pull requests before reading history', () => {
  const pr = pullRequest({ combined: record('rust/benches/hot_paths.rs') });
  assert.equal(Object.hasOwn(selectPullRequestWork(pr), 'benchmarks.yml'), false);
  const input = {
    ...pr,
    profile: 'benchmarks.yml',
    git: () => assert.fail('an ineligible benchmark event should not inspect Git'),
    gh: () => assert.fail('an ineligible benchmark event should not inspect GitHub'),
  };
  for (const [eventName, ref] of [
    ['pull_request', 'refs/pull/42/merge'],
    ['merge_group', 'refs/heads/main'],
    ['push', 'refs/heads/topic'],
    ['workflow_dispatch', 'refs/tags/v1.31.0'],
    ['workflow_dispatch', 'refs/heads/topic'],
  ]) assert.equal(selectWork({ ...input, eventName, ref }).selected, false);

  const ref = 'refs/heads/main';
  assert.equal(selectWork({ ...input, eventName: 'workflow_dispatch', ref }).selected, true);
  const push = {
    ...input, eventName: 'push', ref, sha: head,
    event: { before: previous, after: head, ref, repository: { id: 21 } },
    gh: successfulHistory({ run: { path: '.github/workflows/benchmarks.yml', head_branch: 'main', event: 'push' } }),
  };
  for (const [path, selected] of [['rust/benches/hot_paths.rs', true], ['docs/guide.md', false]]) {
    const git = args => {
      if (args[0] === 'rev-parse') return head;
      if (args[0] === 'merge-base') return '';
      assert.deepEqual(args.slice(-3), [previous, head, '--']);
      return record(path);
    };
    assert.equal(selectWork({ ...push, git }).selected, selected);
  }
});

test('late documentation edits can skip release but still select documentation and public links', () => {
  const docs = record('docs/guide.md');
  const input = pullRequest({ combined: record('rust/src/proxy.rs') + docs, delta: docs, verifiedDelta: docs });
  assert.equal(selectWork(input).reason, 'no changed workflow inputs since the previous verified merge');
  assert.equal(selectWork({ ...input, profile: 'documentation.yml' }).selected, true);
  assert.equal(selectWork({ ...input, profile: 'links.yml' }).selected, true);
});

test('push scopes compare the entire introduced range from the previous successful SHA', () => {
  const input = {
    ...pullRequest(),
    profile: 'fuzz.yml',
    eventName: 'push',
    event: { before: previous, after: head, ref: 'refs/heads/branch', repository: { id: 21 } },
    sha: head,
    git(args) {
      if (args[0] === 'rev-parse') return head;
      if (args[0] === 'merge-base') return '';
      assert.deepEqual(args.slice(-3), [previous, head, '--']);
      return record('docs/notes.md') + record('rust/fuzz/fuzz_targets/request.rs');
    },
    gh: successfulHistory({ run: { path: '.github/workflows/fuzz.yml', event: 'push' } }),
  };
  assert.equal(selectWork(input).selected, true);
  const placeholderPush = {
    ...input, git: args => ({ 'rev-parse': head, 'merge-base': '', diff: removed('.gitkeep') })[args[0]],
  };
  assert.equal(selectWork(placeholderPush).selected, false);
  assert.equal(selectWork({ ...placeholderPush, profile: 'release.yml' }).selected, true);
  assert.equal(selectWork({ ...placeholderPush, gh: () => ({ workflow_runs: [] }) }).selected, true);
  assert.equal(selectWork({ ...placeholderPush, event: { ...input.event, before: zero } }).selected, true);
});

test('workflow-specific and shared inputs select their consumers', () => {
  const selection = (profile, path, event = 'pull_request') => isRelevant(profile, [{ path, placeholder: false }], event);
  assert.equal(selection('documentation.yml', 'docs/guide.md'), true);
  assert.equal(selection('links.yml', 'docs/guide.md'), true);
  assert.equal(selection('release.yml', 'docs/guide.md'), false);
  assert.equal(selection('release.yml', 'docs/provider-evidence/guide.md'), true);
  assert.equal(selection('release.yml', 'changelog.d/release.md'), false);
  assert.equal(selection('release.yml', 'changelog.d/release.md', 'push'), true);
  assert.equal(selection('documentation.yml', 'docs/case-studies/issue-850/README.md'), true);
  assert.equal(selection('documentation.yml', 'docs/case-studies/issue-850/evidence/README.md'), false);
  assert.equal(selection('documentation.yml', 'docs/case-studies/issue-850/raw/README.md'), false);
  assert.equal(selection('fuzz.yml', 'rust/src/request.rs'), true);
  assert.equal(selection('fuzz.yml', 'ui/app.js'), false);
  assert.equal(selection('fuzz.yml', '.github/workflows/fuzz.yml'), true);
  assert.equal(selection('fuzz.yml', 'Cargo.lock'), true);
  assert.equal(selection('nix.yml', 'flake.lock'), true);
  assert.equal(selection('soak.yml', 'unclassified-file'), true);
  assert.equal(selection('workflows.yml', 'scripts/ci-scope.mjs'), true);
  for (const eventName of ['schedule', 'workflow_dispatch', 'merge_group']) {
    assert.equal(selectWork({ profile: 'release.yml', eventName }).selected, true);
  }
  assert.throws(() => selectWork({ profile: 'unreviewed.yml', eventName: 'workflow_dispatch' }));
});

test('server test fixtures use the same workflow scope as the native JavaScript tests', () => {
  const selected = path => scopedWorkflows.filter(profile => isRelevant(profile, [{ path, placeholder: false }], 'pull_request')).sort();
  const expected = ['bindings.yml', 'real-clients.yml', 'release.yml', 'security.yml'];
  assert.deepEqual(selected('js/test/native-server.test.mjs'), expected);
  assert.deepEqual(selected('parity/fixtures/server/server.test.mjs'), expected);
  assert.deepEqual(selected('parity/fixtures/server/native-service.test.mjs'), expected);
  assert.ok(selected('parity/fixtures/server/missing-contracts.json').includes('soak.yml'));
});

test('PRs that change Docker runtime inputs still select the native image build', () => {
  for (const [path, selected] of [
    ['Cargo.toml', true],
    ['Dockerfile', true],
    ['rust/benches/hot_paths.rs', true],
    ['scripts/docker-cache-targets.py', true],
    ['experiments/issue-715/reproduce-dns.py', true],
    ['docs/reference.html', false],
  ]) {
    const input = pullRequest({ combined: record(path), action: 'opened' });
    assert.equal(selectWork({ ...input, profile: 'docker-build.yml' }).selected, selected, path);
  }
});

test('changes to directly used verification tools select their consumers', () => {
  for (const [profile, path, selected] of [
    ['fuzz.yml', 'scripts/install-ci-cargo-tool.sh', true],
    ['benchmarks.yml', 'scripts/install-ci-cargo-tool.sh', true],
    ['mutants.yml', 'scripts/install-ci-cargo-tool.sh', true],
    ['workflows.yml', 'scripts/install-ci-cargo-tool.sh', true],
    ['documentation.yml', 'scripts/install-ci-cargo-tool.sh', true],
    ['documentation.yml', 'scripts/check-terminology.rs', true],
    ['workflows.yml', 'scripts/extract-artifacts.py', true],
    ['workflows.yml', 'scripts/registry-distributions.py', true],
    ['workflows.yml', 'scripts/check-delivery.rs', true],
    ['workflows.yml', 'scripts/observe-scheduled-delivery.mjs', true],
    ['workflows.yml', 'experiments/issue-834/scheduled-delivery.test.mjs', true],
    ['workflows.yml', 'experiments/issue-852/check-codeql-results.test.mjs', true],
    ['workflows.yml', 'experiments/issue-857/release-run-receipts.test.mjs', true],
    ['workflows.yml', 'experiments/issue-827/release-preflight.test.mjs', true],
    ['workflows.yml', 'experiments/issue-805/test-registry-bootstrap.py', true],
    ['workflows.yml', 'experiments/issue-852/workflow-regressions.test.mjs', true],
    ['benchmarks.yml', 'scripts/run-node-tests.mjs', true],
    ['docker-build.yml', 'scripts/fixed-nine-draft-policy.mjs', true],
    ['fuzz.yml', 'scripts/check-native-typescript.mjs', true],
    ['fuzz.yml', 'scripts/audit-ci-lockfiles.sh', true],
    ['documentation.yml', 'scripts/test/node-case-deadlines.test.mjs', true],
    ['fuzz.yml', 'scripts/check-release-lifecycle-secrets.sh', true],
    ['fuzz.yml', 'scripts/test/release-macos-lifecycle-workflow.test.mjs', true],
    ['soak.yml', 'scripts/check-release-macos-lifecycle.mjs', true],
    ['benchmarks.yml', 'scripts/release-lifecycle-probe.mjs', true],
    ['workflows.yml', 'scripts/test/release-macos-lifecycle.test.mjs', true],
  ]) {
    const eventName = profile === 'benchmarks.yml' ? 'push' : 'pull_request';
    assert.equal(isRelevant(profile, [{ path }], eventName), selected, `${profile}: ${path}`);
  }
});

test('registry helpers and every retained template input select their policy regressions', () => {
  for (const path of [
    'scripts/dockerhub-auth.mjs',
    'scripts/check-crate-distribution.mjs',
    'scripts/registry-access.mjs',
    'experiments/issue-848/dockerhub-auth.test.mjs',
    'experiments/issue-865/dockerhub-mirror.test.mjs',
    'experiments/issue-865/release-recovery.test.mjs',
    'experiments/issue-848/template-sources/python/scripts/pypi-auth.mjs',
    'experiments/issue-848/template-sources/cpp/scripts/nuget_credential.py',
    'docs/ci-cd/template-drafts/js/after/scripts/registry-access.mjs.gz',
    'docs/ci-cd/template-drafts/rust/manifest.json',
    'docs/ci-cd/template-drafts/python/patches/.github/workflows/release.yml.patch',
    'docs/ci-cd/template-drafts/cpp/README.md',
  ]) {
    const input = pullRequest({ combined: record(path), action: 'opened' });
    assert.equal(selectWork({ ...input, profile: 'workflows.yml' }).selected, true, path);
  }
  assert.equal(isRelevant('workflows.yml', [{ path: 'docs/ci-cd/registry-publishers.md' }], 'pull_request'), false);
});

test('release flags use the integrated PR tree and keep build and audit inputs in scope', () => {
  const combined = record('rust/Cargo.toml') + record('rust/src/lib.rs') +
    record('.github/workflows/release.yml') + record('docs/provider-evidence/example.md') +
    record('experiments/issue-781/package-lock.json');
  const input = pullRequest({ combined, delta: removed('.gitkeep') });
  assert.deepEqual(releaseInputs(input.eventName, input.event, input.sha, input.git), {
    'rs-changed': true, 'toml-changed': true, 'docs-changed': true,
    'workflow-changed': true, 'audit-input-changed': true, 'any-code-changed': true,
  });
  const doc = pullRequest({ combined: record('docs/guide.md') + removed('.gitkeep') });
  assert.equal(releaseInputs(doc.eventName, doc.event, doc.sha, doc.git)['any-code-changed'], false);
  assert.throws(() => releaseInputs(input.eventName, input.event, head, input.git));
});

test('release audit and changelog distinguish application HTML from documentation', () => {
  for (const [path, code] of [
    ['ui/index.html', true],
    ['rust/ui/dist/index.html', true],
    ['docs/reference.html', false],
    ['scripts/README.md', false],
  ]) {
    const input = pullRequest({ combined: record(path) });
    assert.equal(releaseInputs(input.eventName, input.event, input.sha, input.git)['any-code-changed'], code, path);
  }
});
