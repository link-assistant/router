import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectHistoricalReleases, observeReleaseInventory, tagPublishesNativeAssets } from '../../scripts/check-historical-releases.mjs';

const release = (tag_name, { draft = false, prerelease = false, assets = [] } = {}) => ({
  tag_name, draft, prerelease, assets,
});
const legacyTag = () => false;

test('all superseded stable-version staging releases are visible across API pages', () => {
  const pages = [[
    release('v1.9.0', { prerelease: true }),
    release('v1.10.0', { prerelease: true, assets: [{}] }),
    release('v1.1.0', { draft: true }),
    release('v1.11.0-rc.1', { prerelease: true }),
  ], [
    release('v1.11.0'),
    release('v1.12.0', { prerelease: true }),
    release('v1.0.0', { prerelease: true }),
    release('v99.0.0'),
  ]];
  const mergedTags = ['v1.1.0', 'v1.9.0', 'v1.10.0', 'v1.11.0-rc.1', 'v1.11.0', 'v1.12.0'];
  assert.deepEqual(inspectHistoricalReleases(pages, mergedTags, legacyTag), {
    pending: [
      { tag: 'v1.10.0', draft: false, assetCount: 1 },
      { tag: 'v1.9.0', draft: false, assetCount: 0 },
      { tag: 'v1.1.0', draft: true, assetCount: 0 },
    ],
    missingNativeAssets: [],
  });
});

test('historical recovery requires uploaded assets when the immutable tag has a native publication job', () => {
  const tags = ['v0.1.0', 'v1.28.1', 'v1.30.0'];
  const latest = release('v1.30.0');
  const legacy = release('v0.1.0');
  const publishesNativeAssets = tag => tag === 'v1.28.1' || tag === latest.tag_name;
  const inspect = oldRelease => inspectHistoricalReleases([[latest, oldRelease, legacy]], tags, publishesNativeAssets);
  assert.equal(inspect(release('v1.28.1', { prerelease: true })).pending.length, 1);
  assert.deepEqual(inspect(release('v1.28.1')), { pending: [], missingNativeAssets: ['v1.28.1'] });
  assert.deepEqual(inspect(release('v1.28.1', { assets: [{ name: 'router.tar.gz' }] })), {
    pending: [], missingNativeAssets: [],
  });
  assert.throws(() => inspectHistoricalReleases([[latest, latest]], tags, legacyTag), /duplicate/);
  assert.throws(() => inspectHistoricalReleases([[latest]], [], legacyTag), /match the merged tags/);
});

test('native publication is identified in the checked tag and a missing workflow supports legacy releases', () => {
  const workflow = '.github/workflows/release.yml';
  const run = (command, args) => {
    assert.equal(command, 'git');
    if (args[0] === 'ls-tree') {
      assert.deepEqual(args.slice(1), ['--name-only', 'v0.72.0', '--', workflow]);
      return workflow + '\n';
    }
    assert.deepEqual(args, ['show', `v0.72.0:${workflow}`]);
    return 'jobs:\r\n  create-github-release:\r\n  publish-release-artifacts:\r\n    steps: []\r\n';
  };
  assert.equal(tagPublishesNativeAssets('v0.72.0', run), true);
  assert.equal(tagPublishesNativeAssets('v0.1.0', (_command, args) => {
    assert.deepEqual(args, ['ls-tree', '--name-only', 'v0.1.0', '--', workflow]);
    return '';
  }), false);
  assert.throws(() => tagPublishesNativeAssets('v0.72.0', () => { throw new Error('inaccessible tag'); }), /inaccessible tag/);
});

const now = Date.parse('2026-12-06T15:50:15Z');
const revision = 'a'.repeat(40);
const parent = 'b'.repeat(40);
const active = {
  id: 21, run_attempt: 1, head_sha: revision, status: 'in_progress', conclusion: null,
  run_started_at: '2026-12-06T15:20:00Z',
};

function observe(overrides = {}) {
  return observeReleaseInventory({
    pages: [[release('v1.30.0')]],
    tags: ['v1.30.0', 'v1.31.0'],
    scheduled: true, now,
    revisionFor: tag => {
      assert.equal(tag, 'v1.31.0');
      return revision;
    },
    taggedRuns: (version, sha) => {
      assert.equal(version, '1.31.0');
      assert.equal(sha, revision);
      return [active];
    },
    activeCreation: () => undefined,
    publishesNativeAssets: legacyTag,
    ...overrides,
  });
}

test('a tag pushed before its release page is pending while exact tagged publication is active', { timeout: 1000 }, () => {
  const result = observe();
  assert.deepEqual(result.outstanding, []);
  assert.deepEqual(result.publication, { tag: 'v1.31.0', state: 'missing release', run: active });
  const draft = observe({ pages: [[release('v1.30.0'), release('v1.31.0', { draft: true })]] });
  assert.equal(draft.publication.state, 'draft');
});

test('only the exact active version-creation run covers the period before tag dispatch', { timeout: 1000 }, () => {
  const creation = { ...active, head_sha: parent };
  const check = run => observe({
    taggedRuns: () => [],
    activeCreation: (version, sha) => {
      assert.equal(version, '1.31.0');
      assert.equal(sha, revision);
      return { run, parent };
    },
  });
  assert.equal(check(creation).publication.run, creation);
  assert.equal(check(active).outstanding[0].tag, 'v1.31.0');
  assert.equal(check({ ...creation, status: 'completed', conclusion: 'success' }).publication, undefined);
});

test('a prerelease with failed, stale, wrong-SHA, or unverified publication remains actionable', { timeout: 1000 }, () => {
  for (const run of [
    { ...active, status: 'completed', conclusion: 'failure' },
    { ...active, status: 'completed', conclusion: 'success' },
    { ...active, status: 'completed', conclusion: 'cancelled' },
    { ...active, run_started_at: '2026-12-06T11:00:00Z' },
    { ...active, head_sha: parent },
  ]) {
    const result = observe({
      pages: [[release('v1.30.0'), release('v1.31.0', { prerelease: true, assets: [{}] })]],
      taggedRuns: () => [run, active],
      activeCreation: () => assert.fail('an existing tagged run takes precedence'),
    });
    assert.equal(result.publication, undefined);
    assert.deepEqual(result.outstanding, [{ tag: 'v1.31.0', state: 'prerelease', run }]);
  }
  assert.equal(observe({ taggedRuns: () => [] }).outstanding[0].state, 'missing release');
  assert.equal(observe({ scheduled: false }).publication, undefined);
});

test('pending publication preserves other current and historical findings until stable promotion', { timeout: 1000 }, () => {
  const pages = [[
    release('v1.22.0'), release('v1.25.0', { prerelease: true }), release('v1.30.0'),
    release('v1.30.1', { prerelease: true }), release('v1.31.0', { prerelease: true }),
  ]];
  const tags = pages[0].map(row => row.tag_name);
  const result = observe({ pages, tags, publishesNativeAssets: () => true });
  assert.equal(result.publication.tag, 'v1.31.0');
  assert.deepEqual(result.outstanding, [{ tag: 'v1.30.1', state: 'prerelease' }]);
  assert.deepEqual(result.pending, [{ tag: 'v1.25.0', draft: false, assetCount: 0 }]);
  assert.deepEqual(result.missingNativeAssets, ['v1.22.0']);

  const complete = observe({
    pages: [[release('v1.30.0'), release('v1.31.0')]],
    taggedRuns: () => assert.fail('stable promotion requires no active-run allowance'),
  });
  assert.deepEqual(complete, { outstanding: [], publication: undefined, pending: [], missingNativeAssets: [] });
});
