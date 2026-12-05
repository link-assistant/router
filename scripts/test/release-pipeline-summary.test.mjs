import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const require = createRequire(new URL('../ci/package.json', import.meta.url));
const { parse } = require('yaml');
const release = parse(fs.readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8'));

test('release summary reports an abandoned matrix prerequisite and preserves normal pull request reporting', { timeout: 20_000 }, () => {
  const command = release.jobs['pipeline-summary'].steps[0].run;
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'router-release-summary-'));
  try {
    for (const result of ['abandoned', 'failure', 'cancelled', 'success', 'skipped']) {
      const summary = path.join(directory, result);
      const run = spawnSync('bash', ['-eo', 'pipefail', '-c', command], {
        encoding: 'utf8',
        timeout: 2_000,
        env: {
          ...process.env,
          GITHUB_EVENT_NAME: 'pull_request',
          GITHUB_STEP_SUMMARY: summary,
          CHECK_RESULTS: JSON.stringify({ test: { result }, build: { result: 'skipped' } }),
        },
      });
      assert.equal(run.status, 0, run.stderr);
      assert.equal(fs.readFileSync(summary, 'utf8'), `### Pipeline job outcomes\n\n- test: ${result}\n- build: skipped\n`);
      const expected = result === 'success' || result === 'skipped'
        ? 'Pull request validation does not publish releases.'
        : 'A prerequisite did not pass.';
      assert.ok(run.stdout.includes(expected), run.stdout);
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
