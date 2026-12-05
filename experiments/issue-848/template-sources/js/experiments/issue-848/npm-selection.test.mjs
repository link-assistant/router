import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const script = fs.readFileSync(new URL('../../scripts/preflight-credentials.sh', import.meta.url), 'utf8');
const start = script.indexOf('check_npm() {\n');
const end = script.indexOf('\n# Resolve the Location', start);
assert.ok(start !== -1 && end > start);
const check = script.slice(start, end);

function probe(trusted, fallback, token) {
  return spawnSync('bash', ['-s'], {
    timeout: 4000, encoding: 'utf8', env: { ...process.env,
      TRUSTED_RESULT: trusted, FALLBACK_RESULT: fallback, NPM_TOKEN: token },
    input: `set -u
verified=0; n_fail=0; n_unknown=0
NEWLINE=$'\\n'
NPM_REGISTRY=https://registry.invalid
ACTIONS_ID_TOKEN_REQUEST_URL=https://identity.invalid
ok() { verified=$((verified+1)); }
bad() { n_fail=$((n_fail+1)); }
unknown() { n_unknown=$((n_unknown+1)); }
check_npm_oidc() {
  if [ "$TRUSTED_RESULT" = good ]; then ok trusted; else bad refused; fi
}
http() {
  printf 'FALLBACK_PROBED\\n' >&2
  if [ "$FALLBACK_RESULT" = good ]; then printf '{"username":"publisher"}\\n200'; else printf '{}\\n401'; fi
}
node_read() {
  if [[ "$1" == *'JSON.parse(d).username'* ]]; then printf publisher; else return 0; fi
}
${check}
check_npm
printf 'RESULT:%s:%s:%s\\n' "$verified" "$n_fail" "$n_unknown"
`,
  });
}

test('npm trusted success ignores an invalid unused secret', { timeout: 5000 }, () => {
  const result = probe('good', 'bad', 'invalid-unused');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /RESULT:1:0:0/);
  assert.doesNotMatch(result.stderr, /FALLBACK_PROBED/);
});

test('npm rejected trusted exchange can recover through a validated fallback', { timeout: 5000 }, () => {
  const result = probe('bad', 'good', 'supplied-token');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /RESULT:1:0:0/);
  assert.match(result.stderr, /FALLBACK_PROBED/);
});

test('npm absent or rejected fallback leaves a fatal preflight verdict', { timeout: 5000 }, () => {
  for (const token of ['', 'invalid']) {
    const result = probe('bad', 'bad', token);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /RESULT:0:1:0/);
  }
});
