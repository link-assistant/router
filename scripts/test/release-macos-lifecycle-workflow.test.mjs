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
const required = ['ROUTER_SSH_TARGET', 'ROUTER_SSH_KEY', 'ROUTER_SSH_KNOWN_HOSTS', 'ROUTER_REMOTE_ADDRESS', 'ROUTER_HOST_CLI_TOKEN'];

test('preserves the dormant shipped macOS fixture and confines secrets to its remote check', () => {
  const { jobs } = release;
  const command = 'bash scripts/check-release-lifecycle-secrets.sh';
  const environment = Object.fromEntries(required.map(name => [name, `\${{ secrets.${name} }}`]));
  const lifecycleJob = jobs['verify-macos-client-lifecycle'];
  assert.equal(lifecycleJob['runs-on'], 'macos-26');
  assert.equal(lifecycleJob['continue-on-error'], undefined);
  assert.match(lifecycleJob.if, /needs\.publish-release-artifacts\.result == 'success' && false/);
  assert.deepEqual(Object.entries(jobs).filter(([, job]) => required.some(name =>
    JSON.stringify(job).includes(`secrets.${name}`))).map(([id]) => id), ['verify-macos-client-lifecycle']);
  const checks = Object.values(jobs).flatMap(job => job.steps ?? []).filter(step => step.run === command);
  assert.equal(checks.length, 1);
  const { steps } = lifecycleJob;
  const forward = steps.findIndex(step => step.name === 'Forward the remote router to a localhost port');
  const [smoke, local, check] = steps.slice(forward - 3, forward);
  assert.equal(smoke.name, 'Download and verify the published darwin-arm64 asset');
  assert.match(smoke.run, /shasum -a 256 -c/);
  assert.match(smoke.run, /dist\/package\/router --version/);
  assert.equal(local.name, 'Exercise shipped host CLI against the local fixture');
  assert.deepEqual(local.env, { ROUTER_LIFECYCLE_TEST_PACKAGE: '${{ github.workspace }}/dist/package' });
  assert.equal(local.run, 'node --test scripts/test/release-macos-lifecycle.test.mjs');
  assert.equal(checks[0], check);
  assert.equal(check.name, 'Check remote macOS lifecycle configuration');
  assert.equal(check.id, 'lifecycle-credentials');
  assert.deepEqual(check.env, environment);
  for (const step of [smoke, local, check]) assert.equal(step.if, undefined);
  const configured = "steps.lifecycle-credentials.outputs.configured == 'true'";
  assert.equal(steps[forward].if, configured);
  assert.deepEqual(steps[forward].env, Object.fromEntries(Object.entries(environment)
    .filter(([name]) => name !== 'ROUTER_HOST_CLI_TOKEN')));
  assert.match(steps[forward].run, /-L "127\.0\.0\.1:18080:\$\{ROUTER_REMOTE_ADDRESS\}"/);
  assert.match(steps[forward].run, /-o StrictHostKeyChecking=yes/);
  assert.doesNotMatch(steps[forward].run, /ssh-keyscan/);
  assert.doesNotMatch(steps[forward].run, /exit 0|forwarded=false/);
  const lifecycle = steps[forward + 1];
  assert.equal(lifecycle.name, 'Exercise shipped host CLI against the forwarded router');
  assert.equal(lifecycle.if, configured);
  for (const step of [smoke, local, check, steps[forward], lifecycle]) {
    assert.equal(step['continue-on-error'], undefined);
  }
  assert.equal(lifecycle.env.ROUTER_HOST_CLI_URL, 'http://127.0.0.1:18080');
  assert.equal(lifecycle.env.ROUTER_HOST_CLI_TOKEN, '${{ secrets.ROUTER_HOST_CLI_TOKEN }}');
  assert.equal(lifecycle.run, 'node scripts/check-release-macos-lifecycle.mjs dist/package');
  const fixture = jobs.test.steps.find(step => step.run === 'node --test scripts/test/release-macos-lifecycle.test.mjs');
  assert.equal(fixture.if, "runner.os == 'macOS'");
  assert.deepEqual(fixture.env, { ROUTER_LIFECYCLE_TEST_PACKAGE: '${{ github.workspace }}/target/debug' });
  for (const id of ['publish-npm', 'publish-python', 'finalize-release']) {
    assert.ok(jobs[id].needs.includes('verify-macos-client-lifecycle'));
    assert.match(jobs[id].if, /needs\.verify-release-provenance\.result == 'success' && needs\.verify-macos-client-lifecycle\.result == 'skipped'/);
  }
  const receipt = jobs['verify-release-provenance'].steps.at(-1);
  assert.equal(receipt.name, 'Record disabled macOS lifecycle policy');
  assert.equal(receipt.if, undefined);
  assert.ok(jobs['pipeline-summary'].needs.includes('verify-macos-client-lifecycle'));
});

test('remote macOS configuration handles absent, empty, partial and complete secrets without logging values', { timeout: 10_000 }, () => {
  const configured = Object.fromEntries(required.map((name, index) => [name, `fixture-credential-${index}`]));
  configured.ROUTER_SSH_KEY += '\nfixture-credential-multiline';
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'router-release-credentials-'));
  try {
    const output = path.join(directory, 'output');
    const summary = path.join(directory, 'summary');
    const env = { ...process.env, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary };
    for (const name of required) delete env[name];
    for (const [values, missing] of [
      [configured, []],
      [{}, required],
      [Object.fromEntries(required.map(name => [name, ''])), required],
      ...required.map(name => [{ ...configured, [name]: ' \t\n' }, [name]]),
    ]) {
      fs.writeFileSync(output, '');
      fs.writeFileSync(summary, '');
      const { status, stdout, stderr } = spawnSync('bash', ['scripts/check-release-lifecycle-secrets.sh'], {
        env: { ...env, ...values }, encoding: 'utf8', timeout: 5000,
      });
      assert.equal(status, 0, stderr);
      assert.equal(stderr, '');
      assert.equal(fs.readFileSync(output, 'utf8'), `configured=${missing.length === 0}\n`);
      const report = fs.readFileSync(summary, 'utf8');
      if (missing.length) {
        assert.match(report, /^Remote macOS lifecycle skipped\./);
        assert.ok(report.endsWith(`Missing: ${missing.join(' ')}\n`));
        assert.equal(stdout, `::notice::${report}`);
      } else {
        assert.equal(stdout + report, '');
      }
      assert.doesNotMatch(stdout + report, /fixture-credential-/);
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
