import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { confirmTaggedRelease, waitForPublishedRelease } from '../confirm-tagged-release.mjs';
import { readPublishedReleaseTags } from '../list-published-release-tags.mjs';
import { confirmImageTagAbsent } from '../registry-access.mjs';
import { releaseChannels, versionTagsFromRemote } from '../release-channels.mjs';
import { readExactRelease, refreshReleasePages, RetryableReleaseRead, selectStableRelease } from '../select-stable-release.mjs';

const require = createRequire(new URL('../ci/package.json', import.meta.url));
const { parse } = require('yaml');
const release = parse(fs.readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8'));

const verifyReleases = parse(fs.readFileSync(new URL('../../.github/workflows/verify-releases.yml', import.meta.url), 'utf8'));

test('scheduled release provenance checks GHCR and all exact package identities', () => {
  const { jobs } = verifyReleases;
  const { steps } = jobs['verify-release-provenance'];
  assert.ok(!steps.some(step => step.uses?.startsWith('docker/login-action@')));
  const selection = steps.find(step => step.id === 'latest');
  assert.equal(selection.run, 'node scripts/select-stable-release.mjs --refresh-tagged-releases');
  assert.ok(jobs['verify-release-provenance'].needs.includes('verify-github-releases'));
  assert.match(jobs['verify-release-provenance'].if, /!cancelled\(\)/);
  const pending = steps.find(step => step.id === 'pending');
  assert.deepEqual(pending.env, {
    RELEASE_VERSION: '${{ steps.latest.outputs.version }}',
    PENDING_TAG: '${{ needs.verify-github-releases.outputs.pending_tag }}',
  });
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'router-scheduled-pending-'));
  const output = path.join(directory, 'output');
  try {
    for (const [pendingTag, expected] of [['v1.31.4', 'active=true\n'], ['v1.31.5', ''], ['', '']]) {
      fs.writeFileSync(output, '');
      const result = spawnSync('bash', ['-e', '-c', pending.run], {
        encoding: 'utf8', timeout: 1000,
        env: { ...process.env, RELEASE_VERSION: '1.31.4', PENDING_TAG: pendingTag,
          GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: path.join(directory, 'summary') },
      });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(fs.readFileSync(output, 'utf8'), expected);
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
  for (const name of ['Download the published release assets', 'Verify checksums exactly as a consumer does',
    'Verify the latest release matches its tag commit']) {
    assert.equal(steps.find(step => step.name === name).if, "steps.pending.outputs.active != 'true'");
  }
  const provenance = steps.find(step => step.name === 'Verify the latest release matches its tag commit');
  assert.match(provenance.run, /--image "ghcr\.io\//);
  assert.doesNotMatch(provenance.run, /docker\.io\//);
  assert.match(provenance.run, /--asset-dir published --require-complete-assets/);
  const packages = steps.find(step => step.name === 'Verify public package identities');
  assert.equal(packages.if, "${{ !cancelled() && steps.download.outcome == 'success' }}");
  assert.match(packages.run, /for registry in npm python/);
  assert.match(packages.run, /--verify-existing/);
  assert.match(packages.run, /await verifyPublicCrate\(process\.env\.RELEASE_VERSION\)/);
  assert.match(packages.run, /exit "\$status"/);
});

test('scheduled release selection refreshes omitted and staged tags from exact reads', async () => {
  const stable = { tag_name: 'v1.30.0', draft: false, prerelease: false };
  const staged = { tag_name: 'v1.31.0', draft: false, prerelease: true };
  const promoted = { ...staged, prerelease: false };
  const reads = [];
  const delays = [];
  const refreshed = await refreshReleasePages({
    pages: [[stable], [staged]],
    tags: ['v1.30.0', 'v1.31.0', 'v1.31.1', 'v1.31.2', 'v1.32.0-rc.1'],
    includeStaged: true,
    lookup: async tag => {
      reads.push(tag);
      if (tag === staged.tag_name) return promoted;
      if (tag === 'v1.31.1') {
        if (reads.filter(read => read === tag).length === 1) throw new RetryableReleaseRead('HTTP 429');
        return { ...promoted, tag_name: tag };
      }
      assert.equal(tag, 'v1.31.2');
      return null;
    },
    wait: async delay => delays.push(delay),
  });
  assert.deepEqual(refreshed, [[stable], [promoted], [{ ...promoted, tag_name: 'v1.31.1' }]]);
  assert.deepEqual(reads, ['v1.31.0', 'v1.31.1', 'v1.31.2', 'v1.31.1']);
  assert.deepEqual(delays, [1_000]);
  assert.equal(selectStableRelease(refreshed), '1.31.1');
  await assert.rejects(refreshReleasePages({
    pages: [[stable]], tags: ['v1.31.0'], lookup: async () => stable,
  }), /invalid exact-tag metadata/);
});

test('version tag inventory keeps an omitted release only after a public exact-tag read', async () => {
  const stable = { tag_name: 'v1.30.0', draft: false, prerelease: false };
  const staged = { tag_name: 'v1.31.0', draft: false, prerelease: true };
  const tags = await readPublishedReleaseTags({
    repository: 'link-assistant/router',
    mergedTags: ['v1.30.0', 'v1.31.0', 'v1.31.1'],
    readPages: () => [[stable]],
    lookup: options => readExactRelease({
      ...options,
      request: async url => {
        const tag = url.split('/').at(-1);
        assert.ok(['v1.31.0', 'v1.31.1'].includes(tag));
        return tag === 'v1.31.0' ? Response.json(staged) : new Response(null, { status: 404 });
      },
    }),
  });
  assert.deepEqual(tags, ['v1.30.0', 'v1.31.0']);
});

test('updating an image tag requires a definitive exact manifest absence', async () => {
  const image = 'ghcr.io/link-assistant/router:1.31.2';
  const check = (status, body) => confirmImageTagAbsent(image, async (url, options) => {
    const request = new URL(url);
    if (request.pathname === '/token') {
      assert.equal(request.hostname, 'ghcr.io');
      assert.equal(request.searchParams.get('scope'), 'repository:link-assistant/router:pull');
      assert.deepEqual(options.headers, {});
      return Response.json({ token: 'test-read-token' });
    }
    assert.equal(request.href, 'https://ghcr.io/v2/link-assistant/router/manifests/1.31.2');
    assert.equal(options.headers.Authorization, 'Bearer test-read-token');
    return Response.json(body, { status });
  });
  await check(404, { errors: [{ code: 'MANIFEST_UNKNOWN' }] });
  await assert.rejects(check(404, { message: 'not found' }), /did not confirm the manifest was absent/);
  await assert.rejects(check(403, { errors: [{ code: 'MANIFEST_UNKNOWN' }] }), /HTTP 403/);
  await assert.rejects(check(200, { schemaVersion: 2 }), /HTTP 200/);
  await confirmImageTagAbsent('konard/link-assistant-router:1.31.2', async (url, options) => {
    const request = new URL(url);
    if (request.hostname === 'auth.docker.io') {
      assert.equal(request.searchParams.get('service'), 'registry.docker.io');
      assert.equal(request.searchParams.get('scope'), 'repository:konard/link-assistant-router:pull');
      assert.deepEqual(options.headers, {});
      return Response.json({ access_token: 'test-read-token' });
    }
    assert.equal(request.href, 'https://registry-1.docker.io/v2/konard/link-assistant-router/manifests/1.31.2');
    assert.equal(options.headers.Authorization, 'Bearer test-read-token');
    return Response.json({ errors: [{ code: 'MANIFEST_UNKNOWN' }] }, { status: 404 });
  });
  const steps = release.jobs['publish-docker-manifests'].steps;
  const manifest = steps.find(step => step.name === 'Create the versioned GHCR manifest from both attested digests');
  const checkout = steps.find(step => step.with?.path === '.router-ci-tools');
  assert.match(manifest.run, /node \.router-ci-tools\/scripts\/check-image-tag-absence\.mjs "\$reference"/);
  assert.match(checkout.with['sparse-checkout'], /scripts\/check-image-tag-absence\.mjs/);
  const images = release.jobs['publish-docker-images'];
  assert.equal(images.strategy['fail-fast'], false);
  assert.deepEqual(Object.keys(images.outputs).sort(), ['amd64', 'arm64']);
  for (const arch of ['amd64', 'arm64']) {
    const output = images.steps.find(step => step.id === arch);
    assert.equal(output.if, `matrix.arch == '${arch}'`);
    assert.match(output.run, />> "\$GITHUB_OUTPUT"/);
    assert.equal(manifest.env[`${arch.toUpperCase()}_DIGEST`], `\${{ needs.publish-docker-images.outputs.${arch} }}`);
  }
  assert.match(manifest.run, /for digest in "\$AMD64_DIGEST" "\$ARM64_DIGEST"/);
  assert.match(manifest.run, /--source-digest "\$RELEASE_COMMIT"/);
  assert.ok(images.steps.every(step => !step.uses?.startsWith('actions/upload-artifact@')));
});

test('stable page creation and channel finalization verify the exact version', () => {
  const { jobs } = release;
  const finalization = jobs['finalize-release'].steps;
  const crate = jobs['publish-crate'].steps;
  const publicCrate = crate.findIndex(step => step.run?.includes('await verifyPublicCrate('));
  const channel = finalization.findIndex(step => step.name === 'Select the GitHub release channel');
  assert.ok(publicCrate > crate.findIndex(step => step.name === 'Wait for Crate availability on Crates.io'));
  assert.ok(publicCrate < crate.findIndex(step => step.name === 'Attach the verified crate archive'));
  assert.match(jobs['create-github-release'].steps.find(step => step.name === 'Create GitHub Release').run, /--exact-release true$/);
  const latest = finalization.findIndex(step => step.name === 'Promote verified release to stable and latest');
  const older = finalization.findIndex(step => step.name === 'Publish an older verified release without changing latest');
  assert.ok(channel < latest && latest < older);
  assert.equal(finalization[latest].if, "steps.channel.outputs.latest == 'true'");
  assert.equal(finalization[older].if, "steps.channel.outputs.latest != 'true'");
  assert.match(finalization[latest].run, /--prerelease=false --latest$/);
  assert.match(finalization[older].run, /--prerelease=false --latest=false$/);
  const toolsCheckout = finalization.find(step => step.with?.path === '.router-ci-tools');
  assert.equal(toolsCheckout.with.ref, '${{ github.sha }}');
  assert.equal(toolsCheckout.with['fetch-depth'], 0);
  for (const script of ['check-github-releases.rs', 'list-published-release-tags.mjs', 'confirm-tagged-release.mjs', 'select-stable-release.mjs']) {
    assert.ok(toolsCheckout.with['sparse-checkout'].split('\n').includes(`scripts/${script}`));
  }
  assert.equal(finalization.find(step => step.name === 'Verify GitHub Releases')['working-directory'], '.router-ci-tools');
  const phases = [
    [jobs['create-github-release'], 'Create GitHub Release', '1.26.8', ['--release-state', 'stable']],
    [jobs['finalize-release'], 'Promote verified release to stable and latest', '1.26.7', ['--release-state', 'stable']],
    [jobs['finalize-release'], 'Publish an older verified release without changing latest', '1.26.6', ['--release-state', 'stable']],
  ];
  for (const [job, publishStep, version, extra] of phases) {
    const checkout = job.steps.find(step => step.uses?.startsWith('actions/checkout@'));
    assert.equal(checkout.with.ref, '${{ needs.resolve-release-source.outputs.sha }}');
    assert.equal(checkout.with['fetch-depth'], 0);
    const verify = job.steps.findIndex(step => step.name === 'Verify GitHub Releases');
    const publish = job.steps.findIndex(step => step.name === publishStep);
    assert.ok(publish >= 0 && publish < verify);
    const reconciliation = job.steps.filter(step => step.run?.includes('scripts/check-github-releases.rs'));
    assert.deepEqual(reconciliation, [job.steps[verify]]);
    const command = job.steps[verify].run.replaceAll('${{ github.repository }}', 'link-assistant/router');
    const result = spawnSync('bash', ['-euc', `function rust-script { printf '%s\\n' "$@"; }\n${command}`], {
      encoding: 'utf8',
      env: { ...process.env, RELEASE_VERSION: version },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.stdout.trim().split('\n'), [
      'scripts/check-github-releases.rs', '--repository', 'link-assistant/router', '--default-branch', 'main',
      '--release-version', version, '--historical-orphans', 'warn', ...extra,
    ]);
  }
});

test('PyPI checks publication credentials only when verified distributions still need delivery', () => {
  const { jobs } = release;
  assert.ok(jobs['publish-integration-artifacts'].steps.every(step => !step.run?.includes('release-preflight.mjs PyPI')));
  const { steps } = jobs['publish-python'];
  const preflight = steps.find(step => step.run === 'node scripts/release-preflight.mjs PyPI');
  const publisher = steps.find(step => step.uses?.startsWith('pypa/gh-action-pypi-publish@'));
  assert.ok(steps.findIndex(step => step.id === 'registry') < steps.indexOf(preflight));
  assert.ok(steps.indexOf(preflight) < steps.indexOf(publisher));
  assert.equal(preflight.if, publisher.if);
});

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
          RELEASE_MODE: '',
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

test('requested publication requires finalization or a successful tagged receipt', { timeout: 20_000 }, () => {
  const command = release.jobs['pipeline-summary'].steps[0].run;
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'router-release-outcome-'));
  try {
    const cases = [
      ['push', '', true, 'skipped', 'skipped', 1],
      ['push', '', true, 'failure', 'skipped', 1],
      ['push', '', true, 'success', 'skipped', 0],
      ['push', '', false, 'skipped', 'skipped', 0],
      ['workflow_dispatch', 'instant', false, 'skipped', 'skipped', 1],
      ['workflow_dispatch', 'recover', true, 'skipped', 'skipped', 1],
      ['workflow_dispatch', 'recover', true, 'success', 'skipped', 0],
      ['workflow_dispatch', 'publish', false, 'skipped', 'skipped', 1],
      ['workflow_dispatch', 'publish', false, 'skipped', 'success', 0],
      ['workflow_dispatch', 'retry-registries', false, 'skipped', 'skipped', 1],
      ['workflow_dispatch', 'retry-registries', false, 'skipped', 'success', 0],
      ['workflow_dispatch', 'changelog-pr', false, 'skipped', 'skipped', 0],
      ['schedule', '', false, 'skipped', 'skipped', 0],
    ];
    for (const [index, [event, mode, selected, confirmation, finalization, status]] of cases.entries()) {
      const summary = path.join(directory, String(index));
      const run = spawnSync('bash', ['-eo', 'pipefail', '-c', command], {
        encoding: 'utf8',
        timeout: 2_000,
        env: {
          ...process.env,
          GITHUB_EVENT_NAME: event,
          GITHUB_STEP_SUMMARY: summary,
          RELEASE_MODE: mode,
          CHECK_RESULTS: JSON.stringify({
            ...Object.fromEntries(['publish-release-artifacts', 'publish-integration-artifacts', 'publish-docker-manifests',
              'verify-release-provenance', 'publish-python'].map(id => [id, { result: 'success' }])),
            'auto-release': { result: 'success', outputs: { 'should-release': String(selected) } },
            'dispatch-tagged-release': { result: selected ? 'success' : 'skipped' },
            'confirm-tagged-release': { result: confirmation },
            'finalize-release': { result: finalization },
            'publish-dockerhub': { result: 'success', outputs: { status: 'verified' } },
          }),
        },
      });
      assert.equal(run.status, status, `${event}:${mode}: ${run.stdout}${run.stderr}`);
      const text = fs.readFileSync(summary, 'utf8');
      assert.equal(text.includes('Docker Hub mirror: verified'), finalization === 'success');
      if (status === 1) assert.match(text, /Publication incomplete .*registry preflight/);
      else if ([confirmation, finalization].includes('success')) assert.match(text, /Stable publication verified/);
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('a skipped npm or crate job blocks stable channel finalization', { timeout: 10_000 }, () => {
  const { jobs } = release;
  const finalization = jobs['finalize-release'];
  const summaryJob = jobs['pipeline-summary'];
  // Both publisher results must be required after the tagged/retry alternatives.
  assert.match(finalization.if, /needs\.publish-npm\.result == 'success' && needs\.publish-crate\.result == 'success'\)\)\)$/);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'router-release-publishers-'));
  try {
    for (const publisher of ['publish-npm', 'publish-crate']) {
      assert.ok(finalization.needs.includes(publisher));
      assert.ok(summaryJob.needs.includes(publisher));
      const summary = path.join(directory, publisher);
      const checks = Object.fromEntries(summaryJob.needs.map(id => [id, { result: 'success' }]));
      checks[publisher].result = 'skipped';
      checks['finalize-release'].result = 'skipped';
      const run = spawnSync('bash', ['-eo', 'pipefail', '-c', summaryJob.steps[0].run], {
        encoding: 'utf8',
        timeout: 2_000,
        env: {
          ...process.env,
          GITHUB_EVENT_NAME: 'workflow_dispatch',
          GITHUB_STEP_SUMMARY: summary,
          RELEASE_MODE: 'publish',
          CHECK_RESULTS: JSON.stringify(checks),
        },
      });
      assert.equal(run.status, 1, `${publisher}: ${run.stdout}${run.stderr}`);
      const report = fs.readFileSync(summary, 'utf8');
      assert.ok(report.includes(`- ${publisher}: skipped`));
      assert.ok(report.includes('Publication incomplete (finalize-release: skipped)'));
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('primary publication receipts survive a failed standalone binary or container job', async () => {
  const { inputs, evidence, calls, endpoints, reports } = receiptFixture();
  const [finalization] = evidence.jobs;
  for (const name of ['Publish stable GitHub release', 'Publish verified npm package', 'Publish verified crate']) {
    evidence.jobs.push({ ...finalization, name });
  }
  const binary = { ...finalization, name: 'Publish attested binaries (darwin-amd64)', conclusion: 'failure' };
  const image = { ...finalization, name: 'Build Docker Image (runtime / amd64)', conclusion: 'failure' };
  evidence.jobs.push(binary, image, { ...finalization, name: 'Report pipeline outcome and prerequisites', conclusion: 'failure' });
  evidence.run.conclusion = 'failure';
  await confirmTaggedRelease(inputs);
  assert.deepEqual(calls, [endpoints.run, `${endpoints.jobs}1`, endpoints.page, '1.31.0']);
  assert.ok(reports.some(line => line.includes(binary.name)));
  assert.ok(reports.some(line => line.includes(image.name)));
  const npm = evidence.jobs.find(job => job.name === 'Publish verified npm package');
  npm.conclusion = 'skipped';
  await assert.rejects(confirmTaggedRelease(inputs), /concluded failure/);
});

test('tag summary keeps supplemental failures red after stable finalization', { timeout: 10_000 }, () => {
  const { jobs } = release;
  const summary = jobs['pipeline-summary'];
  const required = ['publish-release-artifacts', 'publish-integration-artifacts', 'publish-docker-manifests',
    'verify-release-provenance', 'publish-python', 'publish-dockerhub'];
  for (const id of ['create-github-release', 'publish-npm', 'publish-crate', 'finalize-release']) {
    assert.ok(required.every(supplemental => !jobs[id].needs.includes(supplemental)), id);
  }
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'router-supplemental-release-'));
  try {
    for (const failed of ['publish-release-artifacts', 'publish-docker-manifests', 'publish-python', 'publish-dockerhub']) {
      const checks = Object.fromEntries(summary.needs.map(id => [id, { result: 'success' }]));
      checks[failed].result = 'failure';
      checks['publish-dockerhub'].outputs = { status: failed === 'publish-dockerhub' ? 'failed' : 'verified' };
      const pathToSummary = path.join(directory, failed);
      const result = spawnSync('bash', ['-eo', 'pipefail', '-c', summary.steps[0].run], {
        encoding: 'utf8',
        timeout: 2_000,
        env: {
          ...process.env, GITHUB_EVENT_NAME: 'workflow_dispatch', RELEASE_MODE: 'publish',
          GITHUB_STEP_SUMMARY: pathToSummary, CHECK_RESULTS: JSON.stringify(checks),
        },
      });
      assert.equal(result.status, 1, result.stderr);
      assert.match(fs.readFileSync(pathToSummary, 'utf8'), /Stable publication verified\.\nSupplemental delivery incomplete/);
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

function receiptFixture() {
  const repository = 'link-assistant/router';
  const version = '1.31.0';
  const sha = 'a'.repeat(40);
  const runId = '123';
  const run = {
    id: 123, head_sha: sha, head_branch: `v${version}`, event: 'workflow_dispatch',
    path: '.github/workflows/release.yml', status: 'completed', conclusion: 'success',
  };
  const job = {
    name: 'Publish complete stable release', run_id: 123, head_sha: sha,
    status: 'completed', conclusion: 'success',
  };
  const page = { tag_name: `v${version}`, draft: false, prerelease: false };
  const crate = { version: { crate: 'link-assistant-router', num: version, yanked: false } };
  const calls = [];
  const reports = [];
  const endpoints = {
    run: `repos/${repository}/actions/runs/${runId}`,
    jobs: `repos/${repository}/actions/runs/${runId}/jobs?filter=latest&per_page=100&page=`,
    page: `repos/${repository}/releases/tags/v${version}`,
  };
  const evidence = { run, jobs: [job], page, crate };
  return {
    evidence, endpoints, calls, reports,
    inputs: {
      repository, version, sha, runId,
      readGitHub: async endpoint => {
        calls.push(endpoint);
        if (endpoint === endpoints.run) return evidence.run;
        if (endpoint.startsWith(endpoints.jobs)) return { jobs: evidence.jobs };
        assert.equal(endpoint, endpoints.page);
        return evidence.page;
      },
      readCrate: async exactVersion => {
        calls.push(exactVersion);
        return evidence.crate;
      },
      report: line => reports.push(line),
      wait: () => assert.fail('Unexpected polling delay'),
    },
  };
}

test('tagged receipt waits for the exact run and verifies the stable page and public crate', { timeout: 5_000 }, async () => {
  const { inputs, evidence, endpoints, calls } = receiptFixture();
  const readGitHub = inputs.readGitHub;
  inputs.readGitHub = async endpoint => {
    if (endpoint === `${endpoints.jobs}1`) {
      calls.push(endpoint);
      return { jobs: Array(100).fill({ name: 'Other job', run_id: 123, head_sha: inputs.sha }) };
    }
    return readGitHub(endpoint);
  };
  evidence.run.status = 'waiting';
  inputs.wait = async () => { evidence.run.status = 'completed'; };
  await confirmTaggedRelease(inputs);
  assert.deepEqual(calls, [
    endpoints.run, endpoints.run, `${endpoints.jobs}1`, `${endpoints.jobs}2`, endpoints.page, '1.31.0',
  ]);
});

test('tagged receipt rejects a dispatch-only success, a staged page and unavailable crates', { timeout: 5_000 }, async () => {
  const cases = [
    [({ run }) => { run.head_sha = 'b'.repeat(40); }, /does not identify a release.yml run/],
    [({ run }) => { run.head_branch = 'main'; }, /does not identify a release.yml run/],
    [({ run }) => { run.conclusion = 'cancelled'; }, /concluded cancelled/],
    [({ jobs }) => { jobs[0].conclusion = 'skipped'; }, /no successful stable finalization/],
    [({ jobs }) => { jobs[0].run_id = 321; }, /no successful stable finalization/],
    [({ jobs }) => { jobs.push(jobs[0]); }, /no successful stable finalization/],
    [({ page }) => { page.prerelease = true; }, /still a prerelease after 5 exact-tag reads/],
    [({ page }) => { page.draft = true; }, /still a draft/],
    [evidence => { evidence.crate = {}; }, /no public, non-yanked/],
    [({ crate }) => { crate.version.crate = 'another-crate'; }, /no public, non-yanked/],
    [({ crate }) => { crate.version.num = '1.30.0'; }, /no public, non-yanked/],
    [({ crate }) => { crate.version.yanked = true; }, /no public, non-yanked/],
  ];
  for (const [change, error] of cases) {
    const { inputs, evidence } = receiptFixture();
    inputs.wait = async () => {};
    change(evidence);
    await assert.rejects(confirmTaggedRelease(inputs), error);
  }
});

test('main confirms stable publication while the separate Docker Hub mirror is queued', { timeout: 5_000 }, async () => {
  const { inputs, evidence, endpoints, calls } = receiptFixture();
  evidence.run.status = 'queued';
  evidence.run.conclusion = null;
  const pending = { ...evidence.jobs[0], status: 'queued', conclusion: null };
  const mirror = { ...pending, name: 'Mirror stable release to Docker Hub / mirror' };
  evidence.jobs.push(
    mirror,
    { ...pending, name: 'Report pipeline outcome and prerequisites' },
  );
  const expected = [endpoints.run, `${endpoints.jobs}1`, endpoints.page, '1.31.0'];
  for (const [runStatus, mirrorStatus, conclusion] of [
    ['queued', 'queued', null],
    ['in_progress', 'in_progress', null],
    ['queued', 'completed', 'success'],
    ['queued', 'completed', 'failure'],
  ]) {
    evidence.run.status = runStatus;
    mirror.status = mirrorStatus;
    mirror.conclusion = conclusion;
    calls.length = 0;
    await confirmTaggedRelease(inputs);
    assert.deepEqual(calls, expected);
  }

  evidence.jobs.push({ ...pending, name: 'Dependency Audit' });
  inputs.wait = async () => {
    evidence.run.status = 'completed';
    evidence.run.conclusion = 'failure';
  };
  await assert.rejects(confirmTaggedRelease(inputs), /concluded failure/);
});

test('main accepts a completed workflow failure only when the Docker Hub mirror caused it', { timeout: 5_000 }, async () => {
  const { inputs, evidence, endpoints, calls, reports } = receiptFixture();
  evidence.run.conclusion = 'failure';
  evidence.run.run_attempt = 1;
  const finalized = evidence.jobs[0];
  const mirror = { ...finalized, name: 'Mirror stable release to Docker Hub / mirror', conclusion: 'failure' };
  const summary = { ...finalized, name: 'Report pipeline outcome and prerequisites' };
  evidence.jobs.push(mirror, summary);

  await confirmTaggedRelease({ ...inputs, waitForRecovery: true });
  assert.deepEqual(calls, [endpoints.run, `${endpoints.jobs}1`, endpoints.page, '1.31.0']);
  assert.match(reports[0], /Docker Hub mirror for v1\.31\.0 concluded failure\. Stable publication is complete/);

  for (const failedJob of [finalized, summary]) {
    failedJob.conclusion = 'failure';
    await assert.rejects(confirmTaggedRelease(inputs), /concluded failure/);
    failedJob.conclusion = 'success';
  }
  mirror.conclusion = 'success';
  await assert.rejects(confirmTaggedRelease(inputs), /concluded failure/);
});

test('a completed tagged receipt tolerates stale release metadata within the exact-read budget', async () => {
  const { inputs, evidence, endpoints, calls } = receiptFixture();
  evidence.page.prerelease = true;
  const delays = [];
  inputs.wait = async delay => {
    delays.push(delay);
    evidence.page.prerelease = false;
  };
  await confirmTaggedRelease(inputs);
  assert.deepEqual(delays, [1_000]);
  assert.equal(calls.filter(endpoint => endpoint === endpoints.page).length, 2);
  assert.equal(calls.filter(endpoint => endpoint === endpoints.run).length, 1);
});

test('tagged receipt names failed prerequisites and bounds the wait', { timeout: 5_000 }, async () => {
  const failed = receiptFixture();
  failed.evidence.run.conclusion = 'failure';
  failed.evidence.jobs.push({
    run_id: 123, head_sha: failed.inputs.sha, name: 'Registry preflight', conclusion: 'failure',
    steps: [{ name: 'Check publish credentials', conclusion: 'failure' }],
  });
  await assert.rejects(confirmTaggedRelease(failed.inputs), /concluded failure/);
  assert.deepEqual(failed.reports, ['- Registry preflight (failure) — Check publish credentials']);

  const queued = receiptFixture();
  queued.evidence.run.status = 'queued';
  queued.evidence.jobs = [];
  let time = 0;
  queued.inputs.now = () => time;
  queued.inputs.wait = async delay => { time += delay; };
  await assert.rejects(confirmTaggedRelease(queued.inputs), /Timed out.*\(queued\)/);
});

test('a staged tag can be verified before it appears in the paginated inventory', { timeout: 5_000 }, async () => {
  const repository = 'link-assistant/router';
  const tag = 'v1.31.2';
  const calls = [];
  const tags = await readPublishedReleaseTags({
    repository, tag,
    verifyCurrent: inputs => waitForPublishedRelease({
      ...inputs,
      request: async url => {
        calls.push(url);
        return Response.json({ tag_name: tag, draft: false, prerelease: true });
      },
    }),
    readPages: repo => {
      calls.push(repo);
      return [
        [{ tag_name: 'v1.31.1', draft: false }, { tag_name: 'v1.31.0', draft: true }],
        [{ tag_name: 'v1.30.0', draft: false }],
      ];
    },
  });
  assert.deepEqual(calls, ['https://api.github.com/repos/link-assistant/router/releases/tags/v1.31.2', repository]);
  assert.deepEqual(tags, ['v1.31.1', 'v1.30.0', tag]);
});

test('a newer release tag absent from the GitHub listing still protects consumer channels', () => {
  const pages = [[{ tag_name: 'v1.31.1', draft: false, prerelease: false }]];
  const hash = 'a'.repeat(40);
  const tags = versionTagsFromRemote(`${hash}\trefs/tags/v1.31.2\n${hash}\trefs/tags/v1.31.3-rc.1\n`);
  assert.deepEqual(tags, ['v1.31.2']);
  assert.deepEqual(releaseChannels('1.31.1', pages, tags), { latest: false, npm_tag: 'release-v1.31.1' });
  assert.deepEqual(releaseChannels('1.31.2', pages, tags), { latest: true, npm_tag: 'latest' });
  assert.throws(() => versionTagsFromRemote('invalid\trefs/tags/v1.31.2\n'), /Invalid remote tag/);
});

test('the inventory cannot satisfy an absent exact release and still excludes unverified drafts', { timeout: 5_000 }, async () => {
  const repository = 'link-assistant/router';
  const tag = 'v1.31.2';
  const delays = [];
  await assert.rejects(readPublishedReleaseTags({
    repository, tag,
    verifyCurrent: inputs => waitForPublishedRelease({
      ...inputs,
      request: async () => new Response(null, { status: 404 }),
      wait: async delay => { delays.push(delay); },
    }),
    readPages: () => assert.fail('Exact-tag visibility must be verified before trusting the collection'),
  }), /HTTP 404 after 5 exact-tag reads/);
  assert.deepEqual(delays, [1_000, 2_000, 4_000, 8_000]);
  assert.deepEqual(await readPublishedReleaseTags({
    repository,
    verifyCurrent: () => assert.fail('Scheduled history has no selected tag'),
    readPages: () => [[{ tag_name: tag, draft: true }, { tag_name: 'v1.31.1', draft: false }]],
  }), ['v1.31.1']);
});

test('stable verification waits through a transient read and prerelease promotion', { timeout: 5_000 }, async () => {
  const tag = 'v1.31.2';
  const replies = [
    new Response(null, { status: 503 }),
    Response.json({ tag_name: tag, draft: false, prerelease: true }),
    Response.json({ tag_name: tag, draft: false, prerelease: false }),
  ];
  const delays = [];
  const reports = [];
  await waitForPublishedRelease({
    repository: 'link-assistant/router', tag, stable: true, trace: true,
    request: async () => replies.shift(),
    wait: async delay => { delays.push(delay); },
    report: line => reports.push(line),
  });
  assert.deepEqual(delays, [1_000, 2_000]);
  assert.equal(replies.length, 0);
  assert.match(reports[0], /HTTP 503/);
  assert.match(reports[1], /still a prerelease/);
  assert.match(reports[2], /verified as stable on read 3/);
});

test('exact verification rejects a draft, a mismatched tag and unauthorized access', { timeout: 5_000 }, async () => {
  const tag = 'v1.31.2';
  for (const [response, error] of [
    [Response.json({ tag_name: tag, draft: true, prerelease: false }), /still a draft/],
    [Response.json({ tag_name: 'v1.31.1', draft: false, prerelease: false }), /invalid exact-tag metadata/],
    [new Response(null, { status: 403 }), /HTTP 403/],
  ]) {
    await assert.rejects(waitForPublishedRelease({
      repository: 'link-assistant/router', tag,
      request: async () => response,
      wait: () => assert.fail('Permanent failures must fail immediately'),
      report: () => assert.fail('Release tracing is off by default'),
    }), error);
  }
});
