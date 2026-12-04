import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const workflow = fs.readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8');
const jobs = new Map([...workflow.matchAll(/^  ([\w-]+):\n([\s\S]*?)(?=^  [\w-]+:\n|$(?![\s\S]))/gm)]
  .map(([, name, body]) => [name, body]));

test('both Docker publishing jobs obtain a fresh proved credential and retain their release gates', { timeout: 5000 }, () => {
  for (const name of ['publish-docker-images', 'publish-docker-manifests']) {
    const job = jobs.get(name);
    assert.ok(job, name);
    assert.match(job, /id-token: write/);
    assert.match(job, /needs\.javascript\.outputs\.rust_allowed == 'true'/);
    assert.match(job, /needs\.release-javascript\.result == 'success'/);
    assert.match(job, /ref: \$\{\{ github.sha \}\}/);
    for (const file of ['scripts/dockerhub-auth.mjs', 'scripts/registry-access.mjs']) assert.ok(job.includes(file));
    const auth = job.indexOf('id: dockerhub-auth');
    const login = job.indexOf('name: Log in to Docker Hub');
    assert.ok(auth > 0 && login > auth);
    assert.match(job, /run: node \.router-ci-tools\/scripts\/dockerhub-auth.mjs/);
    assert.match(job, /DOCKERHUB_OIDC_CONNECTIONID: \$\{\{ vars.DOCKERHUB_OIDC_CONNECTIONID \}\}/);
    assert.match(job, /username: \$\{\{ steps.dockerhub-auth.outputs.username \}\}/);
    assert.match(job, /password: \$\{\{ steps.dockerhub-auth.outputs.password \}\}/);
    assert.doesNotMatch(job, /password: \$\{\{ secrets.DOCKERHUB_TOKEN \}\}/);
    assert.doesNotMatch(job.slice(auth, login), /continue-on-error|if:/);
  }
});

test('tagged preflight receives the same OIDC configuration and complete source closure', { timeout: 5000 }, () => {
  const job = jobs.get('release-preflight');
  assert.match(job, /id-token: write/);
  for (const file of ['release-preflight.mjs', 'registry-access.mjs', 'dockerhub-auth.mjs']) assert.ok(job.includes(`scripts/${file}`));
  for (const variable of ['DOCKERHUB_USERNAME', 'DOCKERHUB_OIDC_CONNECTIONID', 'DOCKERHUB_TOKEN']) assert.ok(job.includes(`${variable}:`));
  assert.match(job, /node scripts\/release-preflight.mjs/);
  assert.match(jobs.get('create-github-release'), /needs\.release-preflight\.result == 'success'/);
  assert.match(jobs.get('publish-docker-images'), /fail-fast: false/);
});


test('provenance verification can obtain Docker Hub credentials from its reviewed checkout', { timeout: 5000 }, () => {
  const job = jobs.get('verify-release-provenance');
  assert.match(job, /id-token: write/);
  assert.match(job, /ref: \$\{\{ github.sha \}\}/);
  assert.match(job, /run: node scripts\/dockerhub-auth.mjs/);
  assert.doesNotMatch(job, /node \.router-ci-tools/);
  assert.match(job, /password: \$\{\{ steps.dockerhub-auth.outputs.password \}\}/);
});
