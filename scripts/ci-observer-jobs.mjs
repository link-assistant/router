import { isDeepStrictEqual } from 'node:util';

const checkout = {
  uses: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
  with: { 'persist-credentials': false },
};

const scheduledChecks = {
  'delivery.yml': ['delivery', 'reconcile-publication'],
  'verify-releases.yml': ['verify-github-releases', 'verify-release-provenance', 'reconcile-publication'],
  'fuzz.yml': ['fuzz'],
};

// These two helpers do not build, run native tools or consume workflow
// artifacts. The caller retains the full release gate. Audit the fixed
// dispatch boundary and immutable helper checkout for independent recovery.
export function auditReleaseHelper(name, workflow) {
  const mirror = name === 'release-dockerhub.yml';
  const id = mirror ? 'mirror' : 'reconcile';
  const job = workflow.jobs?.[id];
  if (!job || !isDeepStrictEqual(Object.keys(workflow.jobs), [id]) ||
      !isDeepStrictEqual(workflow.permissions, {}) ||
      !isDeepStrictEqual(Object.keys(workflow.on ?? {}).sort(), ['workflow_call', mirror ? 'workflow_dispatch' : 'workflow_run']) ||
      job['runs-on'] !== 'ubuntu-24.04' || job['timeout-minutes'] !== (mirror ? 20 : 10) ||
      Object.hasOwn(job, 'continue-on-error') ||
      !isDeepStrictEqual(job.concurrency, {
        group: mirror ? 'release-dockerhub-channel' : 'release-recovery-controller',
        'cancel-in-progress': false, queue: 'max',
      }) ||
      !isDeepStrictEqual(job.permissions, mirror ? { contents: 'read', 'id-token': 'write', issues: 'write' } :
        { actions: 'write', contents: 'write', issues: 'write' }) ||
      job.if !== (mirror
        ? "github.repository == 'link-assistant/router' && (github.ref == 'refs/heads/main' || github.ref == format('refs/tags/v{0}', inputs.version))"
        : "github.repository == 'link-assistant/router' && github.ref == 'refs/heads/main' && (github.event_name != 'workflow_run' || (github.event.workflow_run.event == 'workflow_dispatch' && startsWith(github.event.workflow_run.head_branch, 'v') && github.event.workflow_run.conclusion != 'success'))")) return false;
  const actions = (job.steps ?? []).filter(step => step.uses).map(step => step.uses);
  const scripts = (job.steps ?? []).filter(step => step.run).map(step => step.run);
  const checkoutStep = job.steps?.[0];
  if (!isDeepStrictEqual(actions, mirror
    ? [checkout.uses, 'docker/login-action@8aa5831fb8d48d8f76594c7ddde61ae58019f550']
    : [checkout.uses]) || checkoutStep?.with?.ref !== '${{ github.sha }}' ||
      checkoutStep.with['persist-credentials'] !== false || checkoutStep.with.repository ||
      checkoutStep.with['sparse-checkout-cone-mode'] !== false) return false;
  if (!mirror) {
    return isDeepStrictEqual(workflow.on.workflow_run, { workflows: ['CI/CD Pipeline'], types: ['completed'] }) &&
      isDeepStrictEqual(scripts, ['node scripts/reconcile-release-publication.mjs']) &&
      isDeepStrictEqual(job.steps[1].env, { GH_TOKEN: '${{ github.token }}', TRIGGER_RUN: '${{ github.event.workflow_run.id }}' });
  }
  const report = scripts.at(-2);
  return isDeepStrictEqual(scripts.slice(0, -2), [
    'node scripts/report-dockerhub-release.mjs verify', 'node scripts/dockerhub-auth.mjs',
    'timeout --kill-after=15s 12m bash scripts/mirror-dockerhub-release.sh',
  ]) && job.steps.slice(0, -1).every(step => step['continue-on-error'] === true) &&
    report?.includes('node scripts/report-dockerhub-release.mjs "$status"') &&
    !/\b(?:cargo|rustc|rust-script|clippy-driver|curl|wget)\b/.test(report) &&
    isDeepStrictEqual(job.steps.at(-1), {
      name: 'Require independent mirror delivery',
      if: '${{ !cancelled() }}',
      env: { MIRROR_STATUS: '${{ steps.report.outputs.status }}' },
      run: 'test "$MIRROR_STATUS" = verified',
    });
}

// These terminal jobs inspect hosted job results even when the gate fails.
// Match their entire job spec so the exception cannot admit a Rust command,
// extra permission, different checkout, or a PR-triggered issue writer.
export function isCiObserverJob(workflow, id, job) {
  const checks = Object.hasOwn(scheduledChecks, workflow) && scheduledChecks[workflow];
  if (id === 'report-schedule' && checks) {
    return isDeepStrictEqual(job, {
      name: 'Report scheduled result',
      needs: ['javascript', ...checks],
      if: "${{ !cancelled() && github.event_name == 'schedule' && github.ref_name == github.event.repository.default_branch }}",
      'runs-on': 'ubuntu-24.04',
      'timeout-minutes': 5,
      permissions: { actions: 'read', checks: 'read', contents: 'read', issues: 'write' },
      steps: [checkout, {
        env: {
          GH_TOKEN: '${{ github.token }}',
          CHECK_RESULTS: '${{ toJSON(needs) }}',
        },
        run: 'node scripts/report-scheduled-workflow.mjs',
      }],
    });
  }
  if (workflow !== 'workflows.yml' || id !== 'required') return false;
  const scoped = Array.isArray(job.needs) && job.needs.includes('scope');
  return isDeepStrictEqual(job, {
    name: 'Workflow policy required',
    needs: [...(scoped ? ['scope'] : []), 'javascript', 'actionlint', 'zizmor', 'tooling'],
    if: '${{ !cancelled() }}',
    'runs-on': 'ubuntu-24.04',
    'timeout-minutes': 5,
    permissions: {},
    steps: [{
      env: { CHECK_RESULTS: '${{ toJSON(needs) }}' },
      run: [
        'node --input-type=module -e "',
        '  const results = JSON.parse(process.env.CHECK_RESULTS);',
        "  const expected = ['javascript', 'actionlint', 'zizmor', 'tooling'];",
        ...(scoped ? [
          '  const scope = results.scope;',
          '  const selected = scope?.outputs?.selected;',
          "  const valid = scope?.result === 'success' && (",
          "    selected === 'true' && expected.every(job => results[job]?.result === 'success') ||",
          "    selected === 'false' && expected.every(job => results[job]?.result === 'skipped')",
          '  );',
          '  if (!valid) {',
        ] : ["  if (expected.some(job => results[job]?.result !== 'success')) {"]),
        "    console.error('Workflow policy checks failed:', process.env.CHECK_RESULTS);",
        '    process.exitCode = 1;',
        '  }',
        '"',
        '',
      ].join('\n'),
    }],
  });
}
