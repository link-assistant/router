import assert from 'node:assert/strict';
import test from 'node:test';
import { stripTrailingSlashes } from '../../js/src/url-text.mjs';

test('URL normalization removes only trailing slashes', { timeout: 5000 }, () => {
  for (const [input, expected] of [['', ''], ['/', ''], ['///', ''], ['https://example.test/a///', 'https://example.test/a'], ['https://example.test/a//b', 'https://example.test/a//b'], ['a/\n', 'a/\n']]) {
    assert.equal(stripTrailingSlashes(input), expected);
  }
  const slashes = '/'.repeat(32768);
  assert.equal(stripTrailingSlashes('https://example.test' + slashes), 'https://example.test');
  assert.equal(stripTrailingSlashes(slashes + 'x'), slashes + 'x');
});
