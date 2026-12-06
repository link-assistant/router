import assert from 'node:assert/strict';
import test from 'node:test';
import { historicalPendingReleases } from '../../scripts/check-historical-releases.mjs';

const release = (tag_name, { draft = false, prerelease = false, assets = [] } = {}) => ({
  tag_name, draft, prerelease, assets,
});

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
  assert.deepEqual(historicalPendingReleases(pages, mergedTags), [
    { tag: 'v1.10.0', draft: false, assetCount: 1 },
    { tag: 'v1.9.0', draft: false, assetCount: 0 },
    { tag: 'v1.1.0', draft: true, assetCount: 0 },
  ]);
});

test('historical recovery clears the finding only when the release becomes stable', () => {
  const tags = ['v1.28.1', 'v1.30.0'];
  const latest = release('v1.30.0');
  assert.equal(historicalPendingReleases([[latest, release('v1.28.1', { prerelease: true })]], tags).length, 1);
  assert.deepEqual(historicalPendingReleases([[latest, release('v1.28.1')]], tags), []);
  assert.throws(() => historicalPendingReleases([[latest, latest]], tags), /duplicate/);
  assert.throws(() => historicalPendingReleases([[latest]], []), /match the merged tags/);
});
