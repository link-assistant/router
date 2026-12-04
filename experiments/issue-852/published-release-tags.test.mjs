import test from 'node:test';
import assert from 'node:assert/strict';
import { publishedReleaseTags } from '../../scripts/list-published-release-tags.mjs';

test('historical reconciliation sees every page, excludes drafts and retains published prereleases', () => {
  const pages = [Array.from({ length: 1001 }, (_, index) => ({
    tag_name: `v1.0.${index}`, draft: false, prerelease: false,
  })), [
    { tag_name: 'v1.28.1', draft: true, prerelease: false },
    { tag_name: 'v1.30.0-rc.1', draft: false, prerelease: true },
    { tag_name: 'v1.0.0', draft: false },
    { tag_name: 'v1.0.0\nspoof', draft: false }, null,
  ]];
  const tags = publishedReleaseTags(pages);
  assert.equal(tags.length, 1002);
  assert.equal(tags.includes('v1.28.1'), false);
  assert.equal(tags.includes('v1.30.0-rc.1'), true);
  assert.equal(tags.includes('v1.0.1000'), true);
  for (const invalid of [{}, [null]]) assert.throws(() => publishedReleaseTags(invalid), /complete API pages/);
});
