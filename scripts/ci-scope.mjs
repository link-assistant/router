#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const shaPattern = /^[0-9a-f]{40}$/;
const zero = '0'.repeat(40);
const emptyBlob = 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391';
const generatedPlaceholder = /^# \.gitkeep file auto-generated at \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z for PR creation at branch issue-\d+-[a-f0-9]{12} for issue https:\/\/github\.com\/link-assistant\/router\/issues\/\d+\n?$/;
const checkoutLimit = 8 * 1024 * 1024;
const previousHeadLimit = 4;

const gateInputs = /^(?:\.github\/workflows\/(?:ci-scope|javascript-first|javascript-manual-development)\.yml$|scripts\/(?:ci\/|check-(?:js-first|manual-development)))/;
const gateTools = new Set([
  'scripts/audit-ci-lockfiles.sh',
  'scripts/build-js-first-ui.mjs',
  'scripts/check-native-profile-oracle-sources-20261101.mjs',
  'scripts/check-native-typescript.mjs',
  'scripts/check-release-lifecycle-secrets.sh',
  'scripts/check-release-macos-lifecycle.mjs',
  'scripts/ci-observer-jobs.mjs',
  'scripts/ci-scope.mjs',
  'scripts/ci-scope-policy.mjs',
  'scripts/confirm-tagged-release.mjs',
  'scripts/fixed-nine-draft-policy.mjs',
  'scripts/lint-js-first.mjs',
  'scripts/manual-development-policy.mjs',
  'scripts/parity-check-budgets.mjs',
  'scripts/release-lifecycle-probe.mjs',
  'scripts/codeql-rust-analysis-view.mjs',
  'scripts/prepare-nix-build-users.mjs',
  'experiments/issue-852/verify-codeql-analysis-view.mjs',
  'scripts/run-node-tests.mjs',
  'scripts/sync-rust-assets.mjs',
  'scripts/test/check-native-profile-oracle-sources.test.mjs',
  'scripts/test/ci-scope.test.mjs',
  'scripts/test/linux-only-ci.test.mjs',
  'scripts/test/manual-development.test.mjs',
  'scripts/test/supplemental-trigger.test.mjs',
  'scripts/test/node-case-deadlines.test.mjs',
  'scripts/test/release-macos-lifecycle-workflow.test.mjs',
  'scripts/test/release-macos-lifecycle.test.mjs',
  'scripts/test/release-pipeline-summary.test.mjs',
  'tools/translation/test/matrix-trace-writer.test.mjs',
]);
const cargoInputs = /^(?:(?:rust\/)?Cargo\.(?:toml|lock)$|\.cargo\/|rust\/(?:build\.rs$|shared\/))/;
const cargoInstallerConsumers = new Set(['benchmarks.yml', 'documentation.yml', 'fuzz.yml', 'mutants.yml', 'workflows.yml']);
const documentation = /\.(?:md|html)$/i;
const docTools = /^(?:scripts\/(?:check-documentation\.sh|install-ci-lychee\.sh)$|experiments\/issue-827\/check-documentation-test\.sh$)/;
const docsOnly = /^(?:docs\/(?!provider-evidence\/)|(?:README|CONTRIBUTING|CODE_OF_CONDUCT|SECURITY|CHANGELOG|AGENTS)\.md$)/;
const evidence = /^(?:docs\/case-studies\/|dev\/log\/)/;
const archivedDocumentation = /^(?:docs\/case-studies\/[^/]+\/(?:evidence|raw)\/|dev\/log\/)/;
const fragments = /^changelog\.d\/[^/]+\.md$/;
const broadInputs = /^(?:rust\/|js\/|ts\/|ui\/|packages\/|tools\/|scripts\/|experiments\/|examples\/|\.github\/|\.cargo\/|docker\/|nix\/|docs\/provider-evidence\/)/;
const serverTestFixtures = /^parity\/fixtures\/server\/[^/]+\.test\.mjs$/;
const workflowTools = new Set([
  'experiments/issue-715/test-release-retry.py',
  'experiments/issue-760/report-scheduled-workflow.test.mjs',
  'experiments/issue-805/test-registry-bootstrap.py',
  'experiments/issue-827/extract-artifacts-test.py',
  'experiments/issue-827/release-preflight.test.mjs',
  'experiments/issue-834/scheduled-delivery.test.mjs',
  'experiments/issue-852/collect-nix-rust-elf.mjs',
  'experiments/issue-852/nix-rust-elf.test.mjs',
  'experiments/issue-852/workflow-regressions.test.mjs',
  'scripts/bootstrap-npm-package.sh',
  'scripts/check-delivery.rs',
  'scripts/dockerhub-auth.mjs',
  'scripts/extract-artifacts.py',
  'scripts/observe-scheduled-delivery.mjs',
  'scripts/prepare-registry-retry.py',
  'scripts/publish-crate.rs',
  'scripts/registry-access.mjs',
  'scripts/registry-distributions.py',
]);

const matchers = {
  'release.yml': () => true,
  'security.yml': () => true,
  'bindings.yml': () => true,
  'real-clients.yml': () => true,
  'benchmarks.yml': path => /^(?:rust\/(?:src|benches)\/|scripts\/compare-benchmarks\.rs$)/.test(path),
  'docker-build.yml': path => /(?:\.rs$|^(?:Dockerfile$|\.dockerignore$|docker\/|rust\/|ui\/|docs\/provider-evidence\/|scripts\/docker-cache-targets\.py$|experiments\/(?:issue-689\/test_docker_cache|issue-715\/reproduce-dns)\.py$))/.test(path),
  'fuzz.yml': path => /^(?:rust\/(?:src|fuzz)\/)/.test(path),
  'macos-keychain.yml': path => /^rust\/(?:src\/(?:platform_keychain[^/]*\.rs$|subscription(?:\.rs$|\/)|deploy_local\/(?:claude_share|host_runtime|host_login_tests)\.rs$|auth_cli\.rs$)|tests\/macos_keychain_test\.rs$)/.test(path),
  'mutants.yml': path => path === 'scripts/prepare-mutation-target.py' || /^rust\/src\/(?:token(?:_validate|_constant_time|_reservation|_secret)?|upstream_guard|auth|admin_auth|credential_acceptance|credential_store|usage|storage_budget|request_log\/redaction)\.rs$/.test(path),
  'nix.yml': path => /^(?:experiments\/issue-852\/(?:collect-nix-rust-elf\.mjs|nix-rust-elf\.test\.mjs)$|flake\.(?:nix|lock)$|rust\/|nix\/|tools\/translation\/.*\.rs$|ui\/|docs\/provider-evidence\/)/.test(path),
  'soak.yml': path => /^rust\/(?:src\/(?:proxy(?:[^/]*\.rs$|\/)|(?:subscription_proxy|provider_proxy)[^/]*\.rs$|usage\.rs$|token_reservation\.rs$|[^/]*stream[^/]*\.rs$)|tests\/(?:soak_test\.rs$|support\/))/.test(path),
  'upgrade-matrix.yml': path => /^(?:rust\/(?:src\/(?:storage(?:\.rs$|\/|_[^/]*\.rs$)|token[^/]*\.rs$|providers\.rs$|managed_server(?:[^/]*\.rs$|\/)|lino_json\.rs$)|tests\/(?:upgrade_fixture_test\.rs$|fixtures\/upgrade\/))|scripts\/upgrade-matrix\.sh$)/.test(path),
  'dependabot-health.yml': path => /^(?:\.github\/dependabot\.yml|scripts\/check-dependabot-health\.mjs|experiments\/issue-827\/dependabot-health\.test\.mjs)$/.test(path),
  'documentation.yml': path => documentation.test(path) && !archivedDocumentation.test(path) ||
    docTools.test(path) || path === 'scripts/check-terminology.rs',
  'links.yml': path => /^docs\//.test(path) && !evidence.test(path) || /^(?:(?:lychee\.toml|\.lycheeignore)$|scripts\/(?:install-ci-lychee\.sh|check-web-archive\.mjs|recheck-broken-links\.mjs|public-link-response\.mjs)$|experiments\/issue-760\/)/.test(path),
  'workflows.yml': path => workflowTools.has(path) || /^(?:\.github\/|scripts\/(?:ci|test)\/|scripts\/.*(?:workflow|ci-|release)|experiments\/issue-(?:848|852|857)\/|docs\/ci-cd\/template-drafts\/|\.pre-commit-config\.yaml$)/.test(path),
};

export const scopedWorkflows = Object.freeze(Object.keys(matchers));
export const prScopeOwner = 'workflows.yml';
export const prScopeGroup = 'pr-group';
export const retainedKeychainWorkflow = 'macos-keychain.yml';
// Keep Release, Security and Fuzz under their existing workflow identities.
export const groupedPullRequests = Object.freeze({
  'bindings.yml': 'Downstream Operations and Contracts',
  'dependabot-health.yml': 'Dependabot Health',
  'docker-build.yml': 'Docker Runtime Build',
  'documentation.yml': 'Documentation',
  'links.yml': 'Documentation public links',
  'mutants.yml': 'Mutants',
  'nix.yml': 'Nix Packaging',
  'real-clients.yml': 'Real Client Capture',
  'soak.yml': 'Soak',
  'upgrade-matrix.yml': 'Upgrade matrix',
});
// The retained Keychain workflow still uses the grouped contract for its own gate.
export const usesGroupedPullRequestScope = name => name === retainedKeychainWorkflow || Object.hasOwn(groupedPullRequests, name);
const sourceProfiles = new Set([
  'release.yml', 'security.yml', 'bindings.yml', 'real-clients.yml',
  'benchmarks.yml', 'docker-build.yml', 'fuzz.yml', 'macos-keychain.yml',
  'mutants.yml', 'nix.yml', 'soak.yml', 'upgrade-matrix.yml',
]);

export function parseRawDiff(output, readBlob = () => '') {
  if (!output) return [];
  const fields = output.split('\0');
  if (fields.pop() !== '' || fields.length % 2 !== 0) throw new Error('incomplete NUL-delimited Git diff');
  const changes = [];
  for (let index = 0; index < fields.length; index += 2) {
    const [, oldMode, newMode, oldHash, newHash, status] =
      /^:([0-7]{6}) ([0-7]{6}) ([a-f0-9]{40}) ([a-f0-9]{40}) ([ADMT])$/.exec(fields[index]) ?? [];
    const path = fields[index + 1];
    if (!status || !path || path.includes('\ufffd')) throw new Error('unrecognized Git diff record');
    const added = status === 'A' && oldHash === zero && newMode === '100644';
    const removed = status === 'D' && newHash === zero && oldMode === '100644';
    const hash = added ? newHash : removed ? oldHash : undefined;
    const placeholder = Boolean(hash && basename(path) === '.gitkeep' && (
      hash === emptyBlob || path === '.gitkeep' && generatedPlaceholder.test(readBlob(hash))
    ));
    changes.push({ path, placeholder });
  }
  return changes;
}

export function isRelevant(profile, changes, eventName) {
  const match = matchers[profile];
  if (!Object.hasOwn(matchers, profile)) throw new Error('unrecognized workflow profile');
  return changes.some(({ path, placeholder }) => {
    if (placeholder) return false;
    if (path === `.github/workflows/${profile}` || gateInputs.test(path) || gateTools.has(path)) return true;
    if (path === 'scripts/install-ci-cargo-tool.sh' && cargoInstallerConsumers.has(profile)) return true;
    if (!sourceProfiles.has(profile)) return match(path);
    if (fragments.test(path)) return profile === 'release.yml' && eventName === 'push';
    if (docTools.test(path) || evidence.test(path) || (docsOnly.test(path) && documentation.test(path))) return false;
    if (cargoInputs.test(path)) return true;
    if (path.startsWith('.github/actions/')) return true;
    // Unclassified roots are shared until their consumers are reviewed.
    return match(path) || (!broadInputs.test(path) && !serverTestFixtures.test(path));
  });
}

function requireSha(value) {
  if (typeof value !== 'string' || value === zero || !shaPattern.test(value)) throw new Error('event has no immutable comparison SHA');
  return value;
}

function changedFiles(git, from, to) {
  const diff = git(['diff', '--raw', '--no-abbrev', '--no-renames',
    '--no-ext-diff', '--ignore-submodules=none', '-z', from, to, '--']);
  return parseRawDiff(diff, hash => {
    const size = Number(git(['cat-file', '-s', hash]).trim());
    return size > 0 && size <= 512 ? git(['cat-file', 'blob', hash]) : '';
  });
}

function pullRequestRange(event, sha, git) {
  const base = requireSha(event.pull_request?.base?.sha);
  const head = requireSha(event.pull_request?.head?.sha);
  const parents = git(['show', '-s', '--format=%P', sha]).trim().split(' ');
  if (parents.length !== 2 || parents[0] !== base || parents[1] !== head) throw new Error('PR merge parents differ from the event');
  return { base, head };
}

export function releaseInputs(eventName, event, sha, git) {
  // HTML outside the documentation tree includes application entry points.
  const code = change => !change.placeholder && !/\.md$/i.test(change.path) &&
    !/^(?:changelog\.d|docs|dev\/log|experiments|examples)\//.test(change.path);
  const auditedExperiment = /^experiments\/(?:issue-725\/test-sharder\/Cargo\.(?:toml|lock)|issue-781\/package(?:-lock)?\.json)$/;
  const auditInput = change => auditedExperiment.test(change.path);
  const workflow = change => change.path.startsWith('.github/workflows/');
  if (git(['rev-parse', 'HEAD']).trim() !== requireSha(sha)) throw new Error('checkout differs from the event SHA');
  const base = eventName === 'pull_request' ? pullRequestRange(event, sha, git).base : requireSha(event.before);
  const changes = changedFiles(git, base, sha);
  const buildInput = change => code(change) || change.path.startsWith('docs/provider-evidence/');
  return {
    'rs-changed': changes.some(change => code(change) && change.path.endsWith('.rs')),
    'toml-changed': changes.some(change => code(change) && /(?:\.toml|Cargo\.lock)$/.test(change.path)),
    'docs-changed': changes.some(change => documentation.test(change.path)),
    'workflow-changed': changes.some(workflow),
    'audit-input-changed': changes.some(auditInput),
    'any-code-changed': changes.some(buildInput),
  };
}

function readWorkflowRuns(gh, repository, profile, eventName, previous, branch, headRepoId) {
  if (!Number.isSafeInteger(headRepoId) || typeof branch !== 'string') return undefined;
  const runs = gh(`repos/${repository}/actions/workflows/${profile}/runs?event=${eventName}&head_sha=${previous}&per_page=20`);
  if (runs.total_count === 0 && runs.workflow_runs.length === 0) return null;
  return runs.workflow_runs.filter(candidate =>
    candidate.head_sha === previous && candidate.head_branch === branch &&
    candidate.head_repository?.id === headRepoId && candidate.path === `.github/workflows/${profile}` &&
    candidate.event === eventName);
}

function completedSuccessfully(run) {
  return run?.status === 'completed' && run.conclusion === 'success';
}

function previousTestedRun({ git, gh, repository, profile, eventName, headRef, previous, head, grouped }) {
  const caller = grouped && groupedPullRequests[profile];
  const gate = `${caller ? `${caller} / ` : ''}JavaScript first (same commit)`;
  let candidate = previous;
  for (let checked = 0; checked < previousHeadLimit; checked += 1) {
    const runs = readWorkflowRuns(gh, repository, caller ? prScopeOwner : profile, eventName, candidate, headRef.ref, headRef.repo?.id);
    // The exact previous push must have succeeded. Earlier first-parent commits
    // can have no run when GitHub received them as part of a multi-commit push.
    if (checked === 0 || runs !== null) {
      if (!runs?.length) return undefined;
      // The ready-for-review run can skip a profile that already ran for this
      // head on synchronize. An unfinished or failed newer run bars reuse.
      for (const run of runs.slice(0, grouped ? previousHeadLimit : 1)) {
        if (!completedSuccessfully(run)) return undefined;
        const pages = gh(`repos/${repository}/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=20`, true);
        const jobs = pages.flatMap(page => page.jobs);
        if (jobs.some(job => job.name === `${gate} / JavaScript fully green` && job.conclusion === 'success')) {
          return { run, head: candidate };
        }
        const scoped = jobs.some(job => job.name === 'scope / Select checks from the event diff' && job.conclusion === 'success');
        const skipped = jobs.some(job => job.name === (caller || gate) && job.conclusion === 'skipped');
        if (!scoped || !skipped) return undefined;
      }
    }
    if (checked + 1 === previousHeadLimit) return undefined;
    // Check the inputs at each candidate before consulting its workflow history.
    candidate = requireSha(git(['rev-parse', '--verify', `${candidate}^1`]).trim());
    if (isRelevant(profile, changedFiles(git, candidate, head), eventName)) return undefined;
  }
  return undefined;
}

function verifiedMerge(git, commits, previous) {
  if (commits.length !== 1) return undefined;
  const [commit] = commits;
  try {
    git(['cat-file', '-e', `${commit}^{commit}`]);
  } catch {
    git(['fetch', '--no-tags', '--depth=2', '--filter=blob:none', 'origin', commit]);
  }
  const parents = git(['show', '-s', '--format=%P', commit]).trim().split(' ');
  if (parents.length === 2 && parents[1] === previous) return commit;
}

export function selectWork({ profile, eventName, event, ref = event?.ref, sha, repository, git, gh, grouped = false, trace = () => {} }) {
  if (!scopedWorkflows.includes(profile)) throw new Error('unrecognized workflow profile');
  if (profile === 'benchmarks.yml' && (ref !== 'refs/heads/main' || !['push', 'workflow_dispatch'].includes(eventName))) {
    return { selected: false, reason: 'benchmarks run only on main pushes and dispatches' };
  }
  const full = reason => ({ selected: true, reason });
  if (!['pull_request', 'push'].includes(eventName)) return full('explicit, scheduled or merge-queue verification');
  let checking = 'checkout identity';
  try {
    requireSha(sha);
    if (git(['rev-parse', 'HEAD']).trim() !== sha) throw new Error('checkout differs from the event SHA');
    if (eventName === 'push') {
      // Keep complete release and recovery checks on main and on dispatch.
      if (profile === 'release.yml') return full('default-branch release validation');
      checking = 'push range and previous workflow';
      const before = requireSha(event.before);
      if (event.after !== sha || !event.ref?.startsWith('refs/heads/')) throw new Error('unexpected push payload');
      const previous = readWorkflowRuns(gh, repository, profile, eventName, before, event.ref.slice(11), event.repository?.id);
      if (!completedSuccessfully(previous?.[0])) {
        return full('the previous push has no completed successful run of this workflow');
      }
      git(['merge-base', '--is-ancestor', before, sha]);
      const changes = changedFiles(git, before, sha);
      return { selected: isRelevant(profile, changes, eventName), reason: 'complete push diff from the previous green SHA', compared: before, files: changes.length };
    }

    checking = 'PR merge parents and complete diff';
    const { base, head } = pullRequestRange(event, sha, git);
    const changes = changedFiles(git, base, sha);
    const selected = isRelevant(profile, changes, eventName);
    const complete = { selected, reason: 'complete PR merge diff', compared: base, files: changes.length };

    if (selected && event.action === 'synchronize' && event.after === head && shaPattern.test(event.before ?? '') && event.before !== zero) {
      const previous = event.before;
      let proving = 'previous head and workflow inputs';
      try {
        git(['merge-base', '--is-ancestor', previous, head]);
        const delta = changedFiles(git, previous, head);
        if (isRelevant(profile, delta, eventName)) {
          return complete;
        }
        proving = 'previous workflow conclusion and JavaScript aggregate';
        const proof = previousTestedRun({ git, gh, repository, profile, eventName, headRef: event.pull_request.head, previous, head, grouped });
        if (!proof) {
          trace(proving);
          return complete;
        }
        const { run } = proof;
        // TypeScript evidence names the tested merge commit.
        proving = 'TypeScript evidence artifact';
        const artifactPages = gh(`repos/${repository}/actions/runs/${run.id}/artifacts?per_page=20`, true);
        const artifacts = artifactPages.flatMap(page => page.artifacts);
        const receiptPrefix = `node-case-deadlines-typescript-${grouped && groupedPullRequests[profile] ? `${profile}-` : ''}`;
        const receipts = artifacts.filter(artifact => !artifact.expired && artifact.name.startsWith(receiptPrefix))
          .map(artifact => artifact.name.slice(receiptPrefix.length)).filter(commit => shaPattern.test(commit));
        proving = 'previous tested merge commit and exact tree diff';
        const tested = verifiedMerge(git, receipts, proof.head);
        if (tested) {
          const mergeDelta = changedFiles(git, tested, sha);
          if (!isRelevant(profile, mergeDelta, eventName)) {
            const reason = delta.length && delta.every(entry => entry.placeholder)
              ? 'placeholder cleanup after a verified equivalent tree'
              : 'no changed workflow inputs since the previous verified merge';
            return { selected: false, reason, compared: tested, previousRun: run.id, files: mergeDelta.length };
          }
        }
      } catch {
        // Proof is optional. The complete current merge diff still selects work.
      }
      trace(proving);
    }
    return complete;
  } catch {
    // Includes unavailable history, malformed event/diff and unavailable API.
    trace(checking);
    return full('the complete comparison could not be established');
  }
}

export function selectPullRequestWork(input) {
  if (input.eventName !== 'pull_request') throw new Error('shared PR scope requires a pull_request event');
  // Each profile verifies its own inputs and successful checks. Identical Git
  // comparisons and immutable run responses are shared within this selection.
  const memoize = read => {
    const results = new Map();
    return (...args) => {
      const key = JSON.stringify(args);
      if (!results.has(key)) results.set(key, read(...args));
      return results.get(key);
    };
  };
  const git = memoize(input.git);
  const gh = memoize(input.gh);
  return Object.fromEntries([prScopeOwner, ...Object.keys(groupedPullRequests)].map(profile => [
    profile, selectWork({ ...input, profile, git, gh, grouped: true, trace: phase => input.trace?.(phase, profile) }),
  ]));
}

function main(env) {
  const eventName = env.GITHUB_EVENT_NAME;
  const event = JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  const sha = env.GITHUB_SHA;
  const git = args => execFileSync('git', args, { encoding: 'utf8', maxBuffer: checkoutLimit, stdio: ['ignore', 'pipe', 'pipe'] });
  if (process.argv[2] === '--release-inputs') {
    const flags = releaseInputs(eventName, event, sha, git);
    const outputs = Object.entries(flags).map(([name, value]) => `${name}=${value}\n`).join('');
    console.log(outputs.trimEnd());
    fs.appendFileSync(env.GITHUB_OUTPUT, outputs);
    return;
  }
  const input = {
    eventName,
    event,
    ref: env.GITHUB_REF,
    sha,
    repository: env.GITHUB_REPOSITORY,
    git,
    trace: (phase, profile = env.CI_SCOPE) => {
      if (env.CI_SCOPE_TRACE === '1') console.log(`CI scope ${profile} fell back at: ${phase}`);
    },
    gh: (route, paginate = false) => {
      const args = ['api', route];
      if (paginate) args.push('--paginate', '--slurp');
      return JSON.parse(execFileSync('gh', args, { encoding: 'utf8', maxBuffer: checkoutLimit, stdio: ['ignore', 'pipe', 'pipe'] }));
    },
  };
  if (env.CI_SCOPE_TRACE === '1') {
    const pullRequestNumber = event.number ?? event.pull_request?.number ?? null;
    console.log(`CI scope event ${JSON.stringify({ event: eventName, action: event.action, ref: input.ref, pullRequestNumber })}`);
  }
  const decisions = env.CI_SCOPE === prScopeGroup ? selectPullRequestWork(input) :
    { [env.CI_SCOPE]: selectWork({ ...input, profile: env.CI_SCOPE }) };
  const receipts = Object.entries(decisions).map(([workflow, result]) => JSON.stringify({ workflow, event: eventName, sha, ...result })).join('\n');
  console.log(receipts);
  fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `### CI scope\n\n\`\`\`json\n${receipts}\n\`\`\`\n`);
  const selected = (decisions[prScopeOwner] ?? decisions[env.CI_SCOPE]).selected;
  const profiles = Object.fromEntries(Object.entries(decisions).map(([profile, result]) => [profile, result.selected]));
  fs.appendFileSync(env.GITHUB_OUTPUT, `selected=${selected}\nprofiles=${JSON.stringify(profiles)}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.env);
