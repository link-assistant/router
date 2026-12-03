import { isDeepStrictEqual } from 'node:util';
import { DRAFT_SUPPLEMENTS, DRAFT_SUPPLEMENT_CONDITION } from './fixed-nine-draft-policy.mjs';
import { scopedWorkflows } from './ci-scope.mjs';

export const SCOPE_WORKFLOW = 'ci-scope.yml';
export const SECRET_SCAN_WORKFLOW = 'secret-scan.yml';
const selected = "needs.scope.result == 'success' && needs.scope.outputs.selected == 'true'";
const draftCondition = DRAFT_SUPPLEMENT_CONDITION.slice(4, -3);
export const scopeCondition = draft => `\${{ ${draft ? `(${draftCondition}) && ` : ''}${selected} }}`;
const permissions = { actions: 'read', contents: 'read' };

export function scopeCaller(name, draft = DRAFT_SUPPLEMENTS.includes(name)) {
  return {
    ...(draft ? { if: DRAFT_SUPPLEMENT_CONDITION } : {}),
    uses: './.github/workflows/ci-scope.yml',
    with: { profile: name },
    permissions,
  };
}

const workflow = {
  name: 'CI scope',
  on: { workflow_call: {
    inputs: { profile: { description: 'Reviewed workflow filename whose checks are being selected', type: 'string', required: true } },
    outputs: { selected: { description: 'Whether the workflow must run its same-commit JavaScript gate', value: '${{ jobs.scope.outputs.selected }}' } },
  } },
  permissions,
  jobs: { scope: {
    name: 'Select checks from the event diff',
    'runs-on': 'ubuntu-24.04',
    'timeout-minutes': 5,
    outputs: { selected: '${{ steps.scope.outputs.selected }}' },
    steps: [{
      uses: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
      with: { 'persist-credentials': false, 'fetch-depth': 4, 'sparse-checkout': 'scripts/ci-scope.mjs', 'sparse-checkout-cone-mode': false },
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
    concurrency: { group: 'secret-scan-${{ github.run_id }}', 'cancel-in-progress': false },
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
  const draft = DRAFT_SUPPLEMENTS.includes(name);
  return isDeepStrictEqual(job?.needs, ['scope']) && job?.if === scopeCondition(draft);
}
