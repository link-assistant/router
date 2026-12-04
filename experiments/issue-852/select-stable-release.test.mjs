import assert from 'node:assert/strict';
import test from 'node:test';
import { readLatestStableRelease, selectStableRelease } from '../../scripts/select-stable-release.mjs';

const stable = tag_name => ({ tag_name, draft: false, prerelease: false });

test('selects the highest stable version across all pages, independent of publication order', () => {
  assert.equal(selectStableRelease([
    [stable('v1.9.9'), stable('v1.10.0'), { ...stable('v2.0.0'), prerelease: true }],
    [{ ...stable('v3.0.0'), draft: true }, stable('v1.30.0'), stable('v1.28.1')],
  ]), '1.30.0');
});

test('rejects unknown publication states and noncanonical stable versions', () => {
  const candidates = [
    { tag_name: 'v9.0.0' }, { ...stable('v8.0.0'), draft: null },
    stable('v7.0.0-rc.1'), stable('v06.0.0'), stable('release-5'),
  ];
  assert.equal(selectStableRelease([[...candidates, stable('v1.0.0')]]), '1.0.0');
  assert.throws(() => selectStableRelease([candidates]), /No stable/);
  for (const invalid of [null, {}, [null], [[] , {}]]) {
    assert.throws(() => selectStableRelease(invalid), /complete API pages/);
  }
});

test('compares large numeric components without rounding', () => {
  assert.equal(selectStableRelease([[
    stable('v9007199254740992.0.0'), stable('v9007199254740993.0.0'),
  ]]), '9007199254740993.0.0');
});

test('reads authenticated paginated metadata and fails closed on API and parse failures', () => {
  const run = (command, args) => {
    assert.equal(command, 'gh');
    assert.deepEqual(args, ['api', 'repos/link-assistant/router/releases?per_page=100', '--paginate', '--slurp']);
    return JSON.stringify([[stable('v1.0.0')], [stable('v1.30.0')]]);
  };
  assert.equal(readLatestStableRelease('link-assistant/router', run), '1.30.0');
  assert.throws(() => readLatestStableRelease('link-assistant/router', () => { throw new Error('HTTP 503'); }), /HTTP 503/);
  assert.throws(() => readLatestStableRelease('link-assistant/router', () => '{'), SyntaxError);
  assert.throws(() => readLatestStableRelease('../router', run), /Invalid release repository/);
});
