import assert from 'node:assert/strict';
import test from 'node:test';
import { checkCrateDistribution } from '../../scripts/check-crate-distribution.mjs';
import { confirmTaggedRelease, waitForPublishedRelease } from '../../scripts/confirm-tagged-release.mjs';
import { readPublishedReleaseTags } from '../../scripts/list-published-release-tags.mjs';
import { reconcilePublications } from '../../scripts/reconcile-release-publication.mjs';
import { defects, hasPatchedSerdeJson, installerFix, serdeJsonReleaseDefect } from '../../scripts/release-recovery-state.mjs';

const repository = 'link-assistant/router';
const tag = 'v1.31.2';
const sha = 'a'.repeat(40);
const workflow = '.github/workflows/release.yml';
const staged = { tag_name: tag, draft: false, prerelease: true, id: 8, assets: [] };
const previous = { tag_name: 'v1.30.0', draft: false, prerelease: false };
const legacyDefinition = '  publish-release-artifacts:\n    strategy:\n      matrix:\n        include:\n          - arch: amd64\n';
const lockedSerdeJson = version => `[[package]]\nname = "serde_json"\nversion = "${version}"\n`;

test('release staging waits on the exact endpoint while two release-list reads omit the new tag', async () => {
  const calls = [];
  let reads = 0;
  let inventories = 0;
  const list = () => [[previous, ...(++inventories > 2 ? [staged] : [])]];
  const options = {
    repository, tag, readPages: list,
    verifyCurrent: inputs => waitForPublishedRelease({ ...inputs,
      request: async url => {
        calls.push(url);
        return reads++ < 2 ? new Response(null, { status: 404 }) : Response.json(staged);
      },
      wait: async delay => calls.push(delay),
    }),
  };
  assert.deepEqual(await readPublishedReleaseTags(options), ['v1.30.0', tag]);
  assert.deepEqual(await readPublishedReleaseTags(options), ['v1.30.0', tag]);
  assert.deepEqual(await readPublishedReleaseTags({ repository, readPages: list }), ['v1.30.0', tag]);
  const endpoint = `https://api.github.com/repos/${repository}/releases/tags/${tag}`;
  assert.deepEqual(calls, [endpoint, 1000, endpoint, 2000, endpoint, endpoint]);
});

test('a permanently missing current release cannot pass even if the historical list includes its tag', async () => {
  const waits = [];
  await assert.rejects(readPublishedReleaseTags({
    repository, tag, readPages: () => [[staged]],
    verifyCurrent: inputs => waitForPublishedRelease({ ...inputs,
      request: async () => new Response(null, { status: 404 }),
      wait: async delay => waits.push(delay),
    }),
  }), /returned HTTP 404 after 5 exact-tag reads/);
  assert.deepEqual(waits, [1000, 2000, 4000, 8000]);
});

const run = {
  id: 42, event: 'workflow_dispatch', path: workflow, head_branch: tag,
  head_sha: sha, status: 'completed', conclusion: 'failure', run_attempt: 1,
  repository: { full_name: repository },
};
const job = (name, conclusion) => ({ name, conclusion, status: 'completed', head_sha: sha, run_id: run.id });
const noAssets = { missing: ['GitHub assets', 'npm', 'stable GitHub promotion'], assetsComplete: false };

function fixture({ releases = [staged], listed = releases, jobs = [], tagged = run, candidate = noAssets, requireTag, inspectCore, inspectDocker,
  mainHasIndependentDocker = false, mainFragments = '20261207_000000_fixed.md', mainLock = '',
  locks = {}, revisions = {}, workflows = {}, creation = {} } = {}) {
  const actions = [];
  const summaries = [];
  const receipts = [];
  const git = ([command, ref, tree, path]) => {
    if (command === 'tag') return releases.map(row => row.tag_name).join('\n');
    if (command === 'rev-parse') {
      const currentTag = ref.slice('refs/tags/'.length, -'^{commit}'.length);
      return revisions[currentTag] ?? defects[currentTag] ?? (tagged?.head_branch === currentTag ? tagged.head_sha : sha);
    }
    if (command === 'ls-tree') {
      assert.equal(ref, '--name-only');
      if (tree === 'origin/main:changelog.d') return mainFragments;
      if (path === '--') return workflow;
    }
    if (command === 'show') {
      if (ref === '-s') return creation[path]?.description ?? '';
      if (ref.endsWith(':Cargo.lock')) return ref.startsWith('origin/main:') ? mainLock : (locks[ref.split(':')[0]] ?? '');
      const base = '          - publish\n  publish-integration-artifacts:\n';
      if (mainHasIndependentDocker && ref.startsWith('origin/main:')) return base + '  publish-dockerhub:\n';
      return workflows[ref.split(':')[0]] ?? base;
    }
    if (command === 'merge-base') return installerFix;
    assert.fail(`Unexpected git command ${command}`);
  };
  const botComment = body => ({ user: { login: 'github-actions[bot]' }, body });
  const api = async (endpoint, { method = 'GET', body } = {}) => {
    if (endpoint.startsWith('releases/tags/')) return releases.find(row => endpoint.endsWith(row.tag_name));
    if (endpoint === 'actions/runs/42') return tagged;
    if (endpoint === 'actions/runs/70') return { status: 'in_progress' };
    if (endpoint === 'issues/865/comments') {
      assert.equal(method, 'POST');
      receipts.push(botComment(body.body));
      return { id: receipts.length };
    }
    if (endpoint.startsWith('issues/comments/')) {
      assert.equal(method, 'PATCH');
      receipts[Number(endpoint.split('/').at(-1)) - 1] = botComment(body.body);
      return;
    }
    if (/^(actions\/|releases\/\d+)/.test(endpoint) && method !== 'GET') {
      actions.push({ endpoint, method, body });
      return endpoint.endsWith('/dispatches') ? { workflow_run_id: 70 } : null;
    }
    assert.fail(`Unexpected API call ${method} ${endpoint}`);
  };
  return {
    actions, receipts, summaries,
    reconcile: exactRun => reconcilePublications({
      repository, server: 'https://github.com', ownRun: '99', exactRun, git,
      inspectCore: inspectCore ?? (async () => candidate), inspectDocker,
      now: () => 1_000_000, report: line => summaries.push(line),
      service: {
        api, requireTag: requireTag ?? (async () => {}),
        pages: async endpoint => {
          if (endpoint === 'releases') return listed;
          if (endpoint === 'issues/865/comments') return receipts;
          const original = Object.values(creation).find(entry => endpoint.includes(`/runs/${entry.run.id}/jobs`) || endpoint.includes(`&head_sha=${entry.run.head_sha}`));
          if (original) return endpoint.includes('/jobs') ? original.jobs : [original.run];
          if (endpoint.includes('/jobs')) return jobs;
          if (endpoint.includes('/runs?')) return tagged ? [tagged] : [];
          assert.fail(`Unexpected paginated call ${endpoint}`);
        },
      },
    }),
  };
}

test('retries the first failed prerequisite of the same tagged run and deduplicates replayed receipts', async () => {
  const harness = fixture({ jobs: [job('Build Package', 'success'), job('Stage GitHub prerelease for tagged publication', 'failure')] });
  await harness.reconcile('42');
  await harness.reconcile('42');
  assert.deepEqual(harness.actions.map(row => row.endpoint), ['actions/runs/42/rerun-failed-jobs']);
  assert.match(harness.receipts[0].body, /Recovery attempt 1\/3.*rerun/);
  assert.match(harness.summaries.join('\n'), /already pending/);
});

test('recovers registries from a legacy tagged run with both artifact verification receipts', async () => {
  const lifecycle = {
    ...job('Verify macOS client lifecycle', 'success'),
    steps: [{ name: 'Exercise shipped host CLI against the forwarded router', status: 'completed', conclusion: 'success' }],
  };
  const harness = fixture({
    tagged: { ...run, conclusion: 'success' },
    candidate: { missing: ['crates.io'], assetsComplete: true, ghcr: [['amd64', sha]] },
    jobs: [job('Verify published release provenance', 'success'), lifecycle],
  });
  await harness.reconcile();
  assert.deepEqual(harness.actions[0], {
    endpoint: 'actions/workflows/release.yml/dispatches', method: 'POST',
    body: { ref: 'main', return_run_details: true, inputs: {
      release_mode: 'retry-registries', release_version: '1.31.2', source_run: '42', bump_type: 'patch',
    } },
  });
});

test('registry-only recovery requires a successful policy receipt for a skipped macOS lifecycle', async () => {
  const provenance = job('Verify published release provenance', 'success');
  const lifecycle = job('Verify macOS client lifecycle', 'skipped');
  const policy = { name: 'Record disabled macOS lifecycle policy', status: 'completed', conclusion: 'success' };
  for (const [steps, lifecycleJobs, expected] of [
    [[policy], [lifecycle], 'retry-registries'],
    [[], [lifecycle], 'publish'],
    [[{ ...policy, conclusion: 'skipped' }], [lifecycle], 'publish'],
    [[policy, policy], [lifecycle], 'publish'],
    [[policy], [lifecycle, lifecycle], 'publish'],
    [[policy], [], 'publish'],
  ]) {
    const harness = fixture({
      tagged: { ...run, conclusion: 'success' },
      candidate: { missing: ['crates.io'], assetsComplete: true, ghcr: [['amd64', sha]] },
      jobs: [{ ...provenance, steps }, ...lifecycleJobs],
    });
    await harness.reconcile();
    assert.equal(harness.actions[0].body.inputs.release_mode, expected);
  }
});

test('scheduled reconciliation dispatches the newest core repair before probing older stable releases', async () => {
  const harness = fixture({
    releases: [staged, previous],
    inspectCore: async (_repository, release) => {
      if (release.tag_name === tag) return noAssets;
      assert.deepEqual(harness.actions.map(row => row.endpoint), ['actions/runs/42/rerun-failed-jobs']);
      return { missing: [], ghcr: [] };
    },
    inspectDocker: async () => false,
  });
  await harness.reconcile();
  assert.equal(harness.actions.length, 1);
  assert.doesNotMatch(harness.summaries.join('\n'), /mirror failed/);
});

test('scheduled reconciliation recovers the newest release when the inventory omits its exact tag', async () => {
  const harness = fixture({ releases: [staged], listed: [] });
  await harness.reconcile();
  assert.deepEqual(harness.actions.map(row => row.endpoint), ['actions/runs/42/rerun-failed-jobs']);
  assert.match(harness.summaries.join('\n'), /Recovery attempt 1\/3 for \[v1\.31\.2\]/);
});

test('a moved tag cannot schedule recovery and exhausted retries identify the exact failure', async () => {
  const moved = fixture({ requireTag: async () => { throw new Error('Tag moved'); } });
  await assert.rejects(moved.reconcile(), /Tag moved/);
  assert.deepEqual(moved.actions, []);
  const exhausted = fixture({ tagged: { ...run, run_attempt: 4 } });
  await assert.rejects(exhausted.reconcile(), /v1\.31\.2.*GitHub assets, npm.*attempts exhausted.*runs\/42/);
  assert.equal(exhausted.actions.length, 0);
  assert.match(exhausted.receipts[0].body, /attempts exhausted/);
});

test('an immutable installer defect selects the next patch and a verified successor marks the old prerelease', async () => {
  const old = { ...staged, tag_name: 'v1.31.1' };
  const missingFragment = fixture({ releases: [old], mainFragments: 'README.md' });
  await assert.rejects(missingFragment.reconcile(), /a patch changelog fragment must be present on main/);
  assert.deepEqual(missingFragment.actions, []);
  const patch = fixture({ releases: [old] });
  await patch.reconcile();
  assert.deepEqual(patch.actions[0].body, {
    ref: 'main', return_run_details: true, inputs: { release_mode: 'recover', bump_type: 'patch', automatic_patch: 'true' },
  });
  const replacement = fixture({
    releases: [old, { ...staged, id: 9, prerelease: false }],
    candidate: { missing: [], ghcr: [] },
    inspectDocker: async () => false,
  });
  await replacement.reconcile();
  assert.equal(replacement.actions.length, 1);
  assert.equal(replacement.actions[0].endpoint, 'releases/8');
  assert.match(replacement.actions[0].body.body, /Superseded by \[v1\.31\.2\]/);
});

test('a pending patch covers other interrupted tags even after its changelog fragment is consumed', async () => {
  const old = { ...staged, tag_name: 'v1.31.1' };
  const pending = {
    tag: 'v1.31.2', sha, mode: 'patch', started: 1_000_000, id: 70,
  };
  for (const mainFragments of ['20261207_000000_fixed.md', 'README.md']) {
    const harness = fixture({ releases: [old], mainFragments });
    harness.receipts.push({
      user: { login: 'github-actions[bot]' },
      body: `<!-- router-publication ${JSON.stringify(pending)} -->`,
    });
    await harness.reconcile();
    assert.deepEqual(harness.actions, []);
    assert.equal(harness.receipts.length, 1);
    assert.match(harness.summaries.join('\n'), /v1\.31\.1.*v1\.31\.2.*runs\/70/);
  }
});

test('a Docker Hub failure inside a legacy core job selects the fixed patch workflow', async () => {
  const dockerJob = {
    ...job('Publish Docker images', 'failure'),
    steps: [{ name: 'Log in to Docker Hub', conclusion: 'failure' }],
  };
  const harness = fixture({ jobs: [dockerJob], mainHasIndependentDocker: true });
  await harness.reconcile('42');
  assert.deepEqual(harness.actions[0].body, {
    ref: 'main', return_run_details: true, inputs: { release_mode: 'recover', bump_type: 'patch', automatic_patch: 'true' },
  });
  assert.match(harness.summaries.join('\n'), /Immutable release workflow requires Docker Hub to publish core assets/);
});

test('a prerelease with the known vulnerable lock requires a patched successor even if failed jobs are replayable', async () => {
  const affected = { ...run, head_sha: '582cc91caca05060a022d0cee8122978d1d15c8d' };
  const oldLock = lockedSerdeJson('1.0.154');
  const fixedLock = lockedSerdeJson('1.0.157');
  assert.equal(hasPatchedSerdeJson(fixedLock + oldLock), false);
  const locks = { [affected.head_sha]: oldLock, [sha]: fixedLock };

  const outdated = fixture({ tagged: affected, mainLock: oldLock, locks });
  await assert.rejects(outdated.reconcile('42'), /RUSTSEC-2026-0649.*fix and a patch changelog fragment.*runs\/42/);
  assert.deepEqual(outdated.actions, []);

  const corrected = fixture({ tagged: affected, mainLock: fixedLock, locks });
  await corrected.reconcile('42');
  assert.deepEqual(corrected.actions[0].body, {
    ref: 'main', return_run_details: true, inputs: { release_mode: 'recover', bump_type: 'patch', automatic_patch: 'true' },
  });

  const successor = { ...staged, tag_name: 'v1.31.3', id: 9, prerelease: false };
  const replacement = fixture({
    releases: [staged, successor], tagged: affected, mainLock: fixedLock, locks,
    candidate: { missing: [], ghcr: [] }, inspectDocker: async () => false,
  });
  await replacement.reconcile();
  assert.equal(replacement.actions.length, 1);
  assert.equal(replacement.actions[0].endpoint, 'releases/8');
  assert.match(replacement.actions[0].body.body, /Superseded by \[v1\.31\.3\]/);
});

test('the immutable lock gate covers earlier prereleases and supersedes them without replaying legacy release jobs', async () => {
  assert.equal(serdeJsonReleaseDefect(lockedSerdeJson('1.0.28')), null);
  assert.match(serdeJsonReleaseDefect(lockedSerdeJson('1.0.29')), /0650/);
  assert.doesNotMatch(serdeJsonReleaseDefect(lockedSerdeJson('1.0.130')), /0649/);
  assert.match(serdeJsonReleaseDefect(lockedSerdeJson('1.0.131')), /0649.*0650/);
  assert.equal(serdeJsonReleaseDefect(lockedSerdeJson('1.0.157')), null);
  const old = { ...staged, tag_name: 'v1.16.1' };
  const oldSha = 'c'.repeat(40);
  const common = {
    tagged: null, locks: { [oldSha]: lockedSerdeJson('1.0.151'), [sha]: lockedSerdeJson('1.0.157') },
    revisions: { [old.tag_name]: oldSha }, workflows: { [oldSha]: legacyDefinition }, inspectDocker: async () => false,
  };
  const patch = fixture({ ...common, releases: [old], mainLock: lockedSerdeJson('1.0.157') });
  await patch.reconcile();
  assert.equal(patch.actions[0].body.inputs.automatic_patch, 'true');
  assert.equal(patch.actions[0].body.ref, 'main');
  const repaired = fixture({ ...common, releases: [old, previous], candidate: { missing: [], ghcr: [] } });
  await repaired.reconcile();
  assert.equal(repaired.actions.length, 1);
  assert.equal(repaired.actions[0].endpoint, 'releases/8');
  assert.match(repaired.actions[0].body.body, /Superseded by \[v1\.30\.0\]/);
});

test('a historical stable release with absent native assets reports its original run without changing the release or retrying old code', async () => {
  const old = { ...staged, tag_name: 'v0.76.0', prerelease: false };
  const parent = 'b'.repeat(40);
  const original = { ...run, id: 71, event: 'push', head_branch: 'main', head_sha: parent };
  const sourceJob = (name, conclusion, steps) => ({ ...job(name, conclusion), steps, head_sha: parent, run_id: original.id });
  const creation = {
    [sha]: { run: original, description: `${parent}\ngithub-actions[bot]@users.noreply.github.com\nchore: release v0.76.0`, jobs: [
      sourceJob('Auto Release', 'success', [{ name: 'Collect changelog and bump version', conclusion: 'success' }]),
      sourceJob('Publish Release Artifacts', 'failure', [{ name: 'Package binaries, checksums, and CycloneDX SBOM', conclusion: 'failure' }]),
    ] },
  };
  const harness = fixture({ releases: [old], tagged: null, locks: { [sha]: lockedSerdeJson('1.0.151') },
    workflows: { [sha]: legacyDefinition }, creation, inspectCore: () => assert.fail('legacy releases predate the modern registry checks') });
  for (let i = 0; i < 2; i++) {
    await assert.rejects(harness.reconcile(), /v0\.76\.0.*0\.76\.0-linux-amd64\.tar\.gz.*Package binaries, checksums, and CycloneDX SBOM.*runs\/71.*Upgrade the lock in a new patch/);
  }
  assert.equal(harness.actions.length, 0);
  assert.equal(harness.receipts.length, 1);
  const intact = { ...old, assets: ['linux-amd64.tar.gz', 'amd64.sha256', 'amd64.cdx.json'].map(suffix => ({
    name: `link-assistant-router-0.76.0-${suffix}`, state: 'uploaded', size: 3,
  })) };
  const complete = fixture({ releases: [intact], tagged: null, workflows: { [sha]: legacyDefinition }, creation });
  await complete.reconcile();
  assert.deepEqual(complete.receipts, []);
});

test('an unavailable Docker Hub leaves the verified core untouched', async () => {
  const harness = fixture({
    releases: [{ ...staged, prerelease: false }], candidate: { missing: [], ghcr: [] },
    inspectDocker: async () => { throw new Error('Docker Hub registry unavailable'); },
  });
  await harness.reconcile();
  assert.deepEqual(harness.actions, []);
  assert.match(harness.summaries.join('\n'), /No eligible incomplete core release/);
  assert.match(harness.summaries.join('\n'), /Docker Hub mirror failed\/pending independently/);
});

test('parent confirmation keeps watching the exact receipt through a failed attempt and subsequent finalization', async () => {
  let polls = 0;
  const finalized = job('Publish complete stable release', 'success');
  await confirmTaggedRelease({
    repository, runId: '42', version: '1.31.2', sha, waitForRecovery: true,
    now: () => polls * 30_000, wait: async () => {}, report: () => {},
    readGitHub: async endpoint => {
      if (endpoint.endsWith('/42')) return ++polls === 1 ? run : { ...run, run_attempt: 2, conclusion: 'success' };
      if (endpoint.includes('/jobs?')) return { jobs: [finalized] };
      return { ...staged, prerelease: false };
    },
    readCrate: async () => ({ version: { crate: 'link-assistant-router', num: '1.31.2', yanked: false } }),
  });
  assert.equal(polls, 2);
});

test('a published crate can skip upload only when its checksum matches the verified archive', async () => {
  const checksum = 'b'.repeat(64);
  const crate = { crate: 'link-assistant-router', num: '1.31.2', yanked: false, checksum };
  assert.equal(await checkCrateDistribution('1.31.2', checksum, async () => ({ version: crate })), true);
  assert.equal(await checkCrateDistribution('1.31.2', checksum, async () => null), false);
  await assert.rejects(checkCrateDistribution('1.31.2', 'c'.repeat(64), async () => ({ version: crate })), /does not match/);
});
