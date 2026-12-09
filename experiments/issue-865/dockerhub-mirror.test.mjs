import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(new URL('../../scripts/ci/package.json', import.meta.url));
const { parse } = require('yaml');
const workflow = file => parse(readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), 'utf8'));
const mirror = fileURLToPath(new URL('../../scripts/mirror-dockerhub-release.sh', import.meta.url));
const commit = 'a'.repeat(40);
const version = '1.31.2';
const image = 'konard/link-assistant-router';

test('a Docker Hub copy failure follows stable promotion and reports failed independently', { timeout: 5000 }, () => {
  const { jobs } = workflow('release.yml');
  const core = ['create-github-release', 'publish-npm', 'publish-crate', 'finalize-release'];
  for (const id of core) {
    assert.ok(!jobs[id].needs.includes('publish-dockerhub'), id);
  }
  assert.ok(jobs['publish-crate'].steps.some(step => step.name === 'Publish to Crates.io'));
  assert.ok(jobs['finalize-release'].steps.some(step => step.name === 'Promote verified release to stable and latest'));
  assert.ok(jobs['publish-dockerhub'].needs.includes('finalize-release'));
  assert.match(jobs['publish-dockerhub'].if, /needs\.finalize-release\.result == 'success'/);

  const mirrorJob = workflow('release-dockerhub.yml').jobs.mirror;
  assert.equal(mirrorJob['continue-on-error'], undefined);
  const { steps } = mirrorJob;
  const copy = steps.find(step => step.id === 'copy');
  const report = steps.find(step => step.id === 'report');
  const requireMirror = steps.find(step => step.name === 'Require independent mirror delivery');
  assert.equal(copy['continue-on-error'], true);
  assert.match(report.env.COPY_RESULT, /steps.copy.outcome/);
  const directory = mkdtempSync(join(tmpdir(), 'router-mirror-test-'));
  const output = join(directory, 'output');
  const summary = join(directory, 'summary');
  const index = {
    manifests: [
      { platform: { os: 'linux', architecture: 'amd64' }, digest: `sha256:${'b'.repeat(64)}` },
      { platform: { os: 'linux', architecture: 'arm64' }, digest: `sha256:${'c'.repeat(64)}` },
    ],
  };
  const labels = { config: { Labels: { 'org.opencontainers.image.revision': commit, 'org.opencontainers.image.version': version } } };
  try {
    writeFileSync(join(directory, 'skopeo'), `#!/usr/bin/env bash
set -euo pipefail
case "$*" in
  'inspect --raw docker://ghcr.io/link-assistant/router:${version}') printf '%s' '${JSON.stringify(index)}' ;;
  'inspect --config docker://ghcr.io/link-assistant/router@sha256:'*) printf '%s' '${JSON.stringify(labels)}' ;;
  'inspect --raw docker://docker.io/${image}:${version}') echo 'manifest unknown' >&2; exit 1 ;;
  'copy --all --preserve-digests '*)
    [[ "\${@: -2:1}" == docker://ghcr.io/link-assistant/router@sha256:* ]]
    [[ "\${@: -1}" == docker://docker.io/${image}:${version} ]]
    echo 'Forced Docker Hub denial' >&2
    exit 47 ;;
  *) exit 99 ;;
esac
`, { mode: 0o700 });
    const env = {
      PATH: [directory, process.env.PATH].join(delimiter),
      HOME: directory, GITHUB_REPOSITORY: 'link-assistant/router',
      RELEASE_VERSION: version, RELEASE_COMMIT: commit, DOCKERHUB_IMAGE: image, PROMOTE_LATEST: 'true',
    };
    const published = spawnSync('bash', [mirror], { cwd: directory, env, encoding: 'utf8', timeout: 4000 });
    assert.equal(published.status, 47, published.stderr);
    assert.match(published.stderr, /Forced Docker Hub denial/);
    const reported = spawnSync('bash', ['-e', '-c', report.run], {
      cwd: directory, encoding: 'utf8', timeout: 1000,
      env: { ...env, COPY_RESULT: 'failure', AUTH_RESULT: 'success', LOGIN_RESULT: 'success',
        GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary },
    });
    assert.equal(reported.status, 0, reported.stderr);
    assert.equal(readFileSync(output, 'utf8'), 'status=failed\n');
    assert.match(readFileSync(summary, 'utf8'), /Docker Hub mirror.*v1\.31\.2.*failed/s);
    const required = spawnSync('bash', ['-e', '-c', requireMirror.run], {
      cwd: directory, encoding: 'utf8', timeout: 1000, env: { ...env, MIRROR_STATUS: 'failed' },
    });
    assert.equal(required.status, 1, required.stderr);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
