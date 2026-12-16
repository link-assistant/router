import { isDeepStrictEqual } from 'node:util';
import { DRAFT_SUPPLEMENTS, DRAFT_SUPPLEMENT_CONDITION } from './fixed-nine-draft-policy.mjs';
import { groupedPullRequests, prScopeGroup, prScopeOwner, scopedWorkflows } from './ci-scope.mjs';

export const SCOPE_WORKFLOW = 'ci-scope.yml';
export const SECRET_SCAN_WORKFLOW = 'secret-scan.yml';
const selected = "needs.scope.result == 'success' && needs.scope.outputs.selected == 'true'";
const draftCondition = DRAFT_SUPPLEMENT_CONDITION.slice(4, -3);
const permissions = { actions: 'read', contents: 'read' };
const grouped = name => Object.hasOwn(groupedPullRequests, name);
const defaultActivities = new Set(['dependabot-health.yml', 'documentation.yml', 'links.yml']);
const prEvent = "github.event_name == 'pull_request'";
const benchmarks = 'benchmarks.yml';
export const GROUPED_PR_INPUT = { inputs: { 'pr-selected': { type: 'boolean', required: true } } };

const cancelPr = `\${{ ${prEvent} }}`;
const prOrNonPrQueue = `\${{ ${prEvent} && 'single' || 'max' }}`;
const prGroup = "format('pr-{0}', github.event.number || github.event.pull_request.number || github.run_id)";
// Draft synchronize and ready_for_review can arrive in either order. Only
// workflows that select different checks by draft state need separate groups.
const scopedGroup = "format('pr-{0}-draft-{1}', github.event.number || github.event.pull_request.number || github.run_id, toJSON(github.event.pull_request.draft))";
const prOrRef = (prefix, group = prGroup) => `${prefix}-\${{ ${prEvent} && ${group} || github.ref }}`;
const prOrRun = (prefix, group = prGroup) => `${prefix}-\${{ ${prEvent} && ${group} || github.run_id }}`;
const reviewedPrConcurrency = {
  'release.yml': { group: prOrRef('${{ github.workflow }}'), 'cancel-in-progress': cancelPr, queue: prOrNonPrQueue },
  'fuzz.yml': { group: prOrRef('fuzz', scopedGroup), 'cancel-in-progress': cancelPr, queue: prOrNonPrQueue },
  'security.yml': { group: prOrRun('security'), 'cancel-in-progress': cancelPr },
  'workflows.yml': { group: prOrRun('workflow-policy', scopedGroup), 'cancel-in-progress': cancelPr },
  [SECRET_SCAN_WORKFLOW]: { group: prOrRun('secret-scan'), 'cancel-in-progress': cancelPr },
};

export function auditPrConcurrency(name, workflow) {
  const expected = reviewedPrConcurrency[name];
  if (!expected) return;
  return Object.hasOwn(workflow.on ?? {}, 'pull_request') && isDeepStrictEqual(workflow.concurrency, expected);
}

function prJob(name) {
  const conditions = [
    ...(name === 'macos-keychain.yml' ? ['false'] : []),
    prEvent,
    ...(defaultActivities.has(name) ? ["github.event.action != 'ready_for_review'"] : []),
    ...(DRAFT_SUPPLEMENTS.includes(name) ? ["toJSON(github.event.pull_request.draft) == 'false'"] : []),
    "needs.scope.result == 'success'",
    `fromJSON(needs.scope.outputs.profiles)['${name}'] == true`,
  ];
  return {
    name: groupedPullRequests[name],
    needs: ['scope'],
    if: `\${{ ${conditions.join(' && ')} }}`,
    uses: `./.github/workflows/${name}`,
    with: { 'pr-selected': true },
    permissions: { ...permissions, ...(name === 'dependabot-health.yml' ? { 'pull-requests': 'read' } : {}) },
  };
}

const prJobs = Object.fromEntries(Object.keys(groupedPullRequests).map(name => [`pr-${name.slice(0, -4)}`, prJob(name)]));

export function isPrProfileJob(name, id, job) {
  return name === prScopeOwner && Object.hasOwn(prJobs, id) && isDeepStrictEqual(job, prJobs[id]);
}

export function auditPrScope(name, workflow) {
  if (name === prScopeOwner) {
    const activities = { types: ['opened', 'synchronize', 'reopened', 'ready_for_review'] };
    return isDeepStrictEqual(workflow.on?.pull_request, activities) &&
      Object.entries(prJobs).every(([id, job]) => isDeepStrictEqual(workflow.jobs?.[id], job));
  }
  if (grouped(name)) {
    return !Object.hasOwn(workflow.on ?? {}, 'pull_request') &&
      isDeepStrictEqual(workflow.on?.workflow_call, GROUPED_PR_INPUT);
  }
  return true;
}

export function prEvidenceScope(name, id) {
  if (grouped(name) && id === 'javascript') {
    return `\${{ ${prEvent} && '${name}' || '' }}`;
  }
}

export function scopeCaller(name, draft = DRAFT_SUPPLEMENTS.includes(name)) {
  return {
    ...(name === benchmarks ? { if: "${{ github.ref == 'refs/heads/main' && (github.event_name == 'push' || github.event_name == 'workflow_dispatch') }}" } :
      grouped(name) ? { if: "${{ github.event_name != 'pull_request' }}" } :
      draft ? { if: DRAFT_SUPPLEMENT_CONDITION } : {}),
    uses: './.github/workflows/ci-scope.yml',
    with: { profile: name === prScopeOwner ? `\${{ ${prEvent} && '${prScopeGroup}' || '${name}' }}` : name },
    permissions,
  };
}

const workflow = {
  name: 'CI scope',
  on: { workflow_call: {
    inputs: { profile: { description: 'Reviewed workflow filename whose checks are being selected', type: 'string', required: true } },
    outputs: {
      selected: { description: 'Whether the workflow must run its same-commit JavaScript gate', value: '${{ jobs.scope.outputs.selected }}' },
      profiles: { description: 'JSON map of whether each reviewed profile was selected', value: '${{ jobs.scope.outputs.profiles }}' },
    },
  } },
  permissions,
  jobs: { scope: {
    name: 'Select checks from the event diff',
    'runs-on': 'ubuntu-24.04',
    'timeout-minutes': 5,
    outputs: { selected: '${{ steps.scope.outputs.selected }}', profiles: '${{ steps.scope.outputs.profiles }}' },
    steps: [{
      uses: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
      with: { 'persist-credentials': false, 'fetch-depth': 6, 'sparse-checkout': 'scripts/ci-scope.mjs', 'sparse-checkout-cone-mode': false },
    }, {
      name: 'Record workflow selection',
      id: 'scope',
      env: { CI_SCOPE: '${{ inputs.profile }}', CI_SCOPE_TRACE: '${{ vars.ROUTER_CI_SCOPE_TRACE }}', GH_TOKEN: '${{ github.token }}' },
      run: 'node scripts/ci-scope.mjs',
    }],
  } },
};

export function auditScopeWorkflow(actual) {
  return isDeepStrictEqual(actual, workflow);
}

// Gitleaks uses no Rust tools and must inspect the full introduced history,
// including commits whose changes are absent from the final source tree.
export function auditSecretScan(actual) {
  return isDeepStrictEqual(actual, {
    name: 'Secret scan',
    on: { pull_request: null, push: { branches: ['main'] }, workflow_dispatch: null },
    permissions: { contents: 'read' },
    concurrency: reviewedPrConcurrency[SECRET_SCAN_WORKFLOW],
    jobs: { secrets: {
      'runs-on': 'ubuntu-24.04',
      'timeout-minutes': 10,
      steps: [{
        uses: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
        with: { filter: 'blob:none', 'fetch-depth': 0, 'persist-credentials': false },
      }, {
        name: 'Verify Gitleaks and scan every introduced commit',
        shell: 'bash',
        env: { BASE_SHA: '${{ github.event.pull_request.base.sha || github.event.before }}' },
        run: 'bash scripts/check-introduced-secrets.sh',
      }],
    } },
  });
}

export function usesScope(name, jobs) {
  return scopedWorkflows.includes(name) && isDeepStrictEqual(jobs?.scope, scopeCaller(name));
}

export function auditScopedGate(name, job) {
  const draft = name !== benchmarks && DRAFT_SUPPLEMENTS.includes(name);
  const condition = grouped(name) ?
    `\${{ !cancelled() && ((${prEvent} && inputs.pr-selected && needs.scope.result == 'skipped') || (github.event_name != 'pull_request' && ${selected})) }}` :
    `\${{ ${draft ? `(${draftCondition}) && ` : ''}${selected} }}`;
  return isDeepStrictEqual(job?.needs, ['scope']) && job?.if === condition;
}
