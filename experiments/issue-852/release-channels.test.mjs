import test from 'node:test';
import assert from 'node:assert/strict';
import { releaseChannels } from '../../scripts/release-channels.mjs';

const stable = version => ({ tag_name: `v${version}`, draft: false, prerelease: false });
test('historical recovery retains exact-version publication without rolling back defaults', () => {
  const pages = [[stable('1.9.9')], [stable('1.30.0'), { ...stable('8.0.0'), draft: true },
    { ...stable('1.30.0'), prerelease: true }]];
  assert.deepEqual(releaseChannels('1.28.1', pages), { latest: false, npm_tag: 'release-v1.28.1' });
  for (const version of ['1.30.0', '1.31.0', '2.0.0']) {
    assert.deepEqual(releaseChannels(version, pages), { latest: true, npm_tag: 'latest' });
  }
  assert.equal(releaseChannels('0.1.0', [[]]).latest, true);
  assert.equal(releaseChannels('1.31.0', [[{ ...stable('1.32.0'), prerelease: true }]]).latest, false);
  assert.equal(releaseChannels('9007199254740993.0.0', [[stable('9007199254740994.0.0')]]).latest, false);
  assert.throws(() => releaseChannels('1.2.3', {}), /inventory/);
  for (const row of [null, {}, { tag_name: 'v9.0.0', draft: null, prerelease: false },
    { tag_name: 'v9.0.0', draft: false }]) {
    assert.throws(() => releaseChannels('1.2.3', [[stable('1.0.0'), row]]), /inventory row/);
  }
  for (const version of ['v1.2.3', '1.02.3', '1.2.3\nlatest=true', '1.2.3-beta']) {
    assert.throws(() => releaseChannels(version, pages), /version/);
  }
});
