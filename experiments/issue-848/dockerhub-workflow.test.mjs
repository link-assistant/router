import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';

const workflow = fs.readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8');
const jobs = new Map([...workflow.matchAll(/^  ([\w-]+):\n([\s\S]*?)(?=^  [\w-]+:\n|$(?![\s\S]))/gm)]
  .map(([, name, body]) => [name, body]));

const mirror = fs.readFileSync(new URL('../../.github/workflows/release-dockerhub.yml', import.meta.url), 'utf8');

test('core publication is independent and only stable releases reach the Docker Hub mirror', { timeout: 5000 }, () => {
  for (const name of ['publish-docker-images', 'publish-docker-manifests', 'verify-release-provenance',
    'release-preflight', 'prepare-registry-retry', 'publish-npm', 'publish-python', 'finalize-release']) {
    const job = jobs.get(name);
    assert.ok(job, name);
    assert.match(job, /needs\.javascript\.outputs\.rust_allowed == 'true'/);
    assert.doesNotMatch(job, /dockerhub-auth|DOCKERHUB_TOKEN|needs\.publish-dockerhub/);
  }
  assert.match(jobs.get('create-github-release'), /needs\.release-preflight\.result == 'success'/);
  assert.match(jobs.get('publish-docker-images'), /fail-fast: false/);
  assert.match(jobs.get('publish-dockerhub'), /needs\.finalize-release\.result == 'success'/);
  assert.match(jobs.get('publish-dockerhub'), /uses: \.\/\.github\/workflows\/release-dockerhub\.yml/);
  assert.match(jobs.get('pipeline-summary'), /Docker Hub mirror:.*"pending"/);
});

test('the independent mirror proves credentials, keeps the token fallback, and absorbs each failure', { timeout: 5000 }, () => {
  assert.match(mirror, /id-token: write/);
  for (const file of ['scripts/dockerhub-auth.mjs', 'scripts/registry-access.mjs',
    'scripts/report-dockerhub-release.mjs', 'scripts/confirm-tagged-release.mjs']) assert.ok(mirror.includes(file));
  assert.match(mirror, /DOCKERHUB_TOKEN: \$\{\{ secrets.DOCKERHUB_TOKEN \}\}/);
  assert.match(mirror, /DOCKERHUB_OIDC_CONNECTIONID: \$\{\{ vars.DOCKERHUB_OIDC_CONNECTIONID \}\}/);
  assert.match(mirror, /username: \$\{\{ steps.dockerhub-auth.outputs.username \}\}/);
  assert.match(mirror, /password: \$\{\{ steps.dockerhub-auth.outputs.password \}\}/);
  assert.doesNotMatch(mirror, /password: \$\{\{ secrets.DOCKERHUB_TOKEN \}\}/);
  for (const step of ['checkout', 'stable', 'dockerhub-auth', 'login', 'copy', 'report']) {
    const content = mirror.split(`id: ${step}\n`)[1].split('      - ')[0];
    assert.match(content, /continue-on-error: true/);
  }
  assert.match(mirror, /COPY_RESULT: \$\{\{ steps.copy.outcome \}\}/);
  assert.match(mirror, /status=failed/);
  assert.match(mirror, /scripts\/mirror-dockerhub-release\.sh/);
  assert.doesNotMatch(mirror, /docker build|cargo build/);
});

test('macOS lifecycle checks its SSH configuration in the verification job', { timeout: 5000 }, () => {
  const job = jobs.get('verify-macos-client-lifecycle');
  assert.match(job, /run: bash scripts\/check-release-lifecycle-secrets\.sh/);
  assert.match(job, /ROUTER_SSH_KNOWN_HOSTS: \$\{\{ secrets.ROUTER_SSH_KNOWN_HOSTS \}\}/);
});


test('NuGet template callers pass credentials directly to their child command', { timeout: 5000 }, () => {
  const root = new URL('../../docs/ci-cd/template-drafts/cpp/', import.meta.url);
  const projected = gunzipSync(fs.readFileSync(new URL('after/.github/workflows/release.yml.gz', root))).toString();
  const bodies = new Map([...projected.matchAll(/^  ([\w-]+):\n([\s\S]*?)(?=^  [\w-]+:\n|$(?![\s\S]))/gm)]
    .map(([, name, body]) => [name, body]));
  for (const [name, command] of [
    ['release-preflight', '--preflight -- bash scripts/preflight-credentials.sh'],
    ['auto-release', '-- bash scripts/publish-release.sh'],
    ['manual-release', '-- bash scripts/publish-release.sh'],
  ]) {
    const body = bodies.get(name);
    assert.ok(body.includes(`run: python3 scripts/nuget_credential.py ${command}`), name);
    assert.match(body, /NUGET_AUTH_REQUIRED:/);
    assert.match(body, /NUGET_OIDC_OUTCOME: \$\{\{ steps.nuget-login.outcome \}\}/);
    assert.match(body, /NUGET_OIDC_KEY: \$\{\{ steps.nuget-login.outputs.NUGET_API_KEY \}\}/);
    assert.match(body, /NUGET_API_KEY: \$\{\{ secrets.NUGET_API_KEY \}\}/);
    assert.match(body, /continue-on-error: true\n\s+uses: NuGet\/login@/);
  }
  assert.doesNotMatch(projected, /steps.nuget-credential.outputs|id: nuget-credential/);
  assert.match(bodies.get('release-preflight'), /NUGET_AUTH_REQUIRED: \$\{\{ github.event_name != 'pull_request'/);
  assert.match(bodies.get('auto-release'), /NUGET_AUTH_REQUIRED: \$\{\{ steps.check.outputs.nuget_published != 'true'/);
  for (const name of ['scripts/nuget_credential.py', 'scripts/tests/test_nuget_credential.py']) {
    const snapshot = gunzipSync(fs.readFileSync(new URL(`after/${name}.gz`, root)));
    const source = fs.readFileSync(new URL(`../../experiments/issue-848/template-sources/cpp/${name}`, import.meta.url));
    assert.deepEqual(snapshot, source, name);
  }
});

test('PyPI workflow keeps trusted attestations and gates supplied fallback on a failed upload', { timeout: 5000 }, () => {
  const root = new URL('../../docs/ci-cd/template-drafts/python/', import.meta.url);
  const projected = gunzipSync(fs.readFileSync(new URL('after/.github/workflows/release.yml.gz', root))).toString();
  const bodies = new Map([...projected.matchAll(/^  ([\w-]+):\n([\s\S]*?)(?=^  [\w-]+:\n|$(?![\s\S]))/gm)]
    .map(([, name, body]) => [name, body]));
  for (const name of ['auto-release', 'manual-release']) {
    const body = bodies.get(name);
    const trusted = body.slice(body.indexOf('      - name: Publish to PyPI\n'),
      body.indexOf('      - name: Publish to PyPI with supplied fallback\n'));
    const fallback = body.slice(body.indexOf('      - name: Publish to PyPI with supplied fallback\n'),
      body.indexOf('      - name: Require successful PyPI publication\n'));
    const required = body.slice(body.indexOf('      - name: Require successful PyPI publication\n'),
      body.indexOf('      - name: Wait for PyPI\n'));
    assert.match(trusted, /id: pypi-trusted\n\s+continue-on-error: true/);
    assert.doesNotMatch(trusted, /password:|attestations: false/);
    assert.match(fallback, /steps.pypi-trusted.outcome == 'failure' && steps.pypi-fallback-config.outputs.available == 'true'/);
    assert.match(fallback, /password: \$\{\{ secrets.PYPI_API_TOKEN \}\}/);
    assert.doesNotMatch(fallback, /continue-on-error:/);
    assert.match(required, /!cancelled\(\)/);
    assert.ok(required.includes('[ "$TRUSTED_OUTCOME" != \'success\' ] && [ "$FALLBACK_OUTCOME" != \'success\' ]'));
    assert.match(required, /exit 1/);
    for (const part of [trusted, fallback]) {
      assert.match(part, /uses: pypa\/gh-action-pypi-publish@7245906fb61fa33a13554f9d5fb856fe61758086/);
      assert.match(part, /skip-existing: true/);
      if (name === 'manual-release') assert.match(part, /packages-dir: \$\{\{ steps.python_layout.outputs.dist_dir \}\}/);
    }
  }
  assert.doesNotMatch(projected, /steps.pypi-auth.outputs.password/);
});
