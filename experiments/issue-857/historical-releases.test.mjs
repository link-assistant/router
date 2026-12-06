import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectHistoricalReleases, tagPublishesNativeAssets } from '../../scripts/check-historical-releases.mjs';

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
