import { isDeepStrictEqual } from 'node:util';

const checkout = {
  uses: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
  with: { 'persist-credentials': false },
};

const scheduledChecks = {
  'delivery.yml': ['delivery'],
  'verify-releases.yml': ['verify-github-releases', 'verify-release-provenance'],
  'fuzz.yml': ['fuzz'],
};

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
      permissions: { actions: 'read', contents: 'read', issues: 'write' },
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
