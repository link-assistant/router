// Adapted with complete case ancestry from the same pinned template as the gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { checkCodeqlResults, checkCodeqlInterpretationLogs, checkCodeqlPathResults } from '../../scripts/check-codeql-results.mjs';

const cli = new URL('../../scripts/check-codeql-results.mjs', import.meta.url);
const run = (results = []) => ({ tool: { driver: { name: 'CodeQL' } },
  invocations: [{ executionSuccessful: true }], results });
const sarif = (...runs) => ({ version: '2.1.0', runs });

test('successful empty SARIF cannot hide CLI interpretation warnings or path-export errors', () => {
  const dir = mkdtempSync(join(tmpdir(), 'codeql-interpretation-'));
  const logs = join(dir, 'logs');
  mkdirSync(logs);
  const file = join(logs, 'database-interpret-results.log');
  const clean = '[2026-12-04 18:43:55] [DETAILS] database interpret-results> Interpreted query.\n';
  try {
    writeFileSync(join(dir, 'analysis.sarif'), JSON.stringify(sarif(run())));
    assert.throws(() => checkCodeqlInterpretationLogs(logs), /Missing/);
    writeFileSync(file, clean);
    assert.equal(checkCodeqlResults(dir, { interpretationDirectory: logs }), 1);
    writeFileSync(file, '[2026-12-04 22:37:48] [SPAMMIER] resolve queries> Resolution instruction: query fixture.\n' +
      clean + '[2026-12-04 22:37:49] [SPAMMIER] database interpret-results> Processed path results (1ms).\n');
    assert.equal(checkCodeqlResults(dir, { interpretationDirectory: logs }), 1);
    for (const severity of ['WARN', 'WARNING', 'ERROR', 'FATAL', 'SEVERE', 'UNRECOGNIZED']) {
      writeFileSync(file, clean + `[2026-12-04 18:43:55] [${severity}] database interpret-results> While processing path-problem rule, got end node that does not appear in network: Run Step.\n`);
      assert.throws(() => checkCodeqlResults(dir, { interpretationDirectory: logs }), /interpretation problem/);
    }
    for (const invalid of ['ERROR: While processing path-problem rule\n', 'WARNING: original CLI warning\n',
      '[2026-12-04 18:43:55] [ERROR] QLToAnalysis> Export failed in another interpreter logger.\n',
      '[2026-12-04 18:43:55] [ WARNING ] database interpret-results> Whitespace-padded severity.\n',
      '[2026-12-04 18:43:55] [warning] database interpret-results> Unknown lowercase severity.\n',
      '[2026-12-04 18:43:55] [] database interpret-results> Missing severity.\n',
      '[2026-12-04 18:43:55] [ERROR 123] database interpret-results> Unknown severity spelling.\n',
      '[2026-12-04 18:43:55] ERROR: CLI warning without a level bracket\n',
      '[2026-12-04 18:43:55] Exception caught at top level: missing results\n']) {
      writeFileSync(file, clean + invalid);
      assert.throws(() => checkCodeqlInterpretationLogs(logs), /interpretation problem/);
    }
    writeFileSync(file, 'arbitrary text containing INFO or ERROR\n');
    assert.throws(() => checkCodeqlInterpretationLogs(logs), /recognizable/);
    writeFileSync(file, clean + '[2026-12-04 18:43:55] [DETAILS] database interpret-results> A query named "warning" is informational.\n');
    assert.equal(checkCodeqlInterpretationLogs(logs), 1);
    symlinkSync(file, join(logs, 'linked.log'));
    assert.throws(() => checkCodeqlInterpretationLogs(logs), /symlink/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('Actions all-table results require every selected source-to-sink path, including disconnected existing nodes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'codeql-paths-'));
  const file = join(dir, 'all-tables.json');
  const entity = id => ({ id, label: `node ${id}` });
  const selected = (source, sink) => [entity(sink), entity(source), entity(sink), 'message', entity(source), 'source', entity(99), 'event'];
  const data = (edges, tuples) => ({
    edges: { columns: [{ kind: 'Entity' }, { kind: 'Entity' }], tuples: edges.map(row => row.map(entity)) },
    '#select': { columns: ['Entity', 'Entity', 'Entity', 'String', 'Entity', 'String', 'Entity', 'String'].map(kind => ({ kind })), tuples },
  });
  const check = value => { writeFileSync(file, JSON.stringify(value)); return checkCodeqlPathResults(file); };
  try {
    assert.equal(check(data([], [])), 0);
    assert.equal(check(data([[1, 2], [2, 1], [2, 3]], [selected(1, 3), selected(2, 2)])), 2);
    assert.throws(() => check(data([[1, 2], [3, 4]], [selected(1, 4)])), /1 Actions selected/);
    assert.throws(() => check(data([[1, 2]], [selected(1, 3), selected(3, 3)])), /2 Actions selected/);
    assert.throws(() => check(data([[1, 2]], [selected(2, 1)])), /1 Actions selected/);
    for (const invalid of [{}, { ...data([], []), edges: null }, data([[1, -2]], []), data([], [[]])]) {
      assert.throws(() => check(invalid), /Malformed/);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('review exceptions bind rule, path, fingerprint, exact source and occurrence count', () => {
  const dir = mkdtempSync(join(tmpdir(), 'codeql-review-'));
  try {
    const source = 'export const fixture = "synthetic";\n';
    writeFileSync(join(dir, 'fixture.mjs'), source);
    const finding = { ruleId: 'test/rule', message: { text: 'fixture' },
      partialFingerprints: { primaryLocationLineHash: 'abc:1' },
      locations: [{ physicalLocation: { artifactLocation: { uri: 'fixture.mjs' } } }] };
    const entry = { ruleId: 'test/rule', path: 'fixture.mjs', fingerprint: 'abc:1', count: 1,
      sourceSha256: createHash('sha256').update(source).digest('hex'), reason: 'Synthetic test value',
      evidence: 'https://github.com/link-assistant/router/security/code-scanning/1' };
    const acceptedFile = join(dir, 'review.json');
    writeFileSync(acceptedFile, JSON.stringify([entry]));
    const check = (findings) => {
      writeFileSync(join(dir, 'analysis.sarif'), JSON.stringify(sarif(run(findings))));
      return checkCodeqlResults(dir, { acceptedFile, root: dir });
    };
    assert.equal(check([finding]), 1);
    for (const changed of [{ ...finding, ruleId: 'other' }, { ...finding, partialFingerprints: {} },
      { ...finding, locations: [] }]) assert.throws(() => check([changed]), /Unresolved/);
    assert.throws(() => check([finding, finding]), /Unresolved/);
    writeFileSync(join(dir, 'fixture.mjs'), source + '// changed\n');
    assert.throws(() => check([finding]), /Unresolved/);
    for (const entries of [[{ ...entry, path: '../fixture.mjs' }], [entry, entry], [{}], {}]) {
      writeFileSync(acceptedFile, JSON.stringify(entries));
      assert.throws(() => check([finding]), /accepted|Accepted/);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('SARIF gate rejects missing/invalid reports and checks every file/run/severity', () => {
  const dir = mkdtempSync(join(tmpdir(), 'codeql-results-'));
  const check = (expected) => {
    const result = spawnSync(process.execPath, [cli.pathname, dir], { encoding: 'utf8', timeout: 5000 });
    assert.equal(result.status === 0, expected, result.stdout + result.stderr);
    return result;
  };
  const write = (value, name = 'rust.sarif') => writeFileSync(join(dir, name),
    typeof value === 'string' ? value : JSON.stringify(value));
  try {
    check(false);
    for (const invalid of ['{', {}, sarif(), sarif({}), sarif({ ...run(), results: null }),
      sarif({ ...run(), invocations: [{ executionSuccessful: false }] }),
      sarif({ ...run(), invocations: [] }), sarif({ ...run(), results: [null] })]) {
      write(invalid); check(false);
    }
    write(sarif(run())); check(true);
    for (const level of ['error', 'warning', 'note', 'none', undefined]) {
      const finding = { ruleId: 'test/rule', message: { text: 'unresolved' }, level };
      write(sarif(run(), run([finding])));
      assert.match(check(false).stderr, /test\/rule/);
      write(sarif(run([{ ...finding, suppressions: [{ kind: 'inSource' }] }]))); check(false);
      write(sarif(run([{ ...finding, baselineState: 'absent' }]))); check(true);
    }
    write(sarif(run()));
    mkdirSync(join(dir, 'nested'));
    write(sarif(run([{ ruleId: 'test/second', message: { text: 'second file' } }])), 'nested/actions.sarif');
    check(false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('SARIF invocation diagnostics gate extraction even with no findings', { timeout: 20000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'codeql-notifications-'));
  try {
    const check = (invocations) => {
      writeFileSync(join(dir, 'analysis.sarif'), JSON.stringify(sarif({ ...run(), invocations })));
      return spawnSync(process.execPath, [cli.pathname, dir], { encoding: 'utf8', timeout: 5000 });
    };
    for (const field of ['toolExecutionNotifications', 'toolConfigurationNotifications']) {
      const diagnostic = { descriptor: { id: 'extract/failure' }, message: { text: 'Extraction failed' },
        locations: [{ physicalLocation: { artifactLocation: { uri: 'src/lib.rs' }, region: { startLine: 42 } } }] };
      for (const level of ['error', 'warning', undefined]) {
        const result = check([{ executionSuccessful: true },
          { executionSuccessful: true, [field]: [{ ...diagnostic, level }] }]);
        assert.equal(result.status, 1);
        assert.match(result.stderr, /extract\/failure/);
        assert.match(result.stderr, /"src\/lib.rs":"42"/);
        assert.match(result.stderr, /Extraction failed/);
      }
      for (const value of [null, {}, 'invalid', [null], [1], [{}], [{ level: 'note' }],
        [{ message: { text: 'bad level' }, level: 'unknown' }],
        [{ message: 'invalid' }], [{ message: { text: 12 } }], [{ message: { text: 'null level' }, level: null }]]) {
        const result = check([{ executionSuccessful: true, [field]: value }]);
        assert.equal(result.status, 1, JSON.stringify(value));
        assert.match(result.stderr, /Malformed SARIF notification/);
      }
      for (const level of ['note', 'none']) {
        const result = check([{ executionSuccessful: true, [field]: [{ ...diagnostic, level }] }]);
        assert.equal(result.status, 0, result.stderr);
      }
      assert.equal(check([{ executionSuccessful: true, [field]: [] }]).status, 0);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('SARIF collects malformed items, diagnostics and findings across files without workflow commands', () => {
  const dir = mkdtempSync(join(tmpdir(), 'codeql-all-problems-'));
  const payload = 'x\n::error title=spoof::fake\r::warning::fake';
  try {
    writeFileSync(join(dir, 'a.sarif'), '{');
    writeFileSync(join(dir, 'b.sarif'), JSON.stringify(sarif({ ...run([
      null, { ruleId: payload, level: payload, message: { text: payload },
        locations: [{ physicalLocation: { artifactLocation: { uri: payload }, region: { startLine: payload } } }] },
    ]), invocations: [{ executionSuccessful: false, toolExecutionNotifications: [null,
      { descriptor: { id: payload }, level: 'error', message: { text: 'diagnostic' } }],
      toolConfigurationNotifications: {} }] })));
    writeFileSync(join(dir, 'c.sarif'), JSON.stringify(sarif(run([
      { ruleId: 'malformed/location', message: { text: 'malformed object' },
        locations: [{ physicalLocation: { artifactLocation: { uri: { toString: null } },
          region: { startLine: { toString: null } } } }] },
      { ruleId: 'last/finding', message: { text: 'last file' } },
    ]))));
    const result = spawnSync(process.execPath, [cli.pathname, dir], { encoding: 'utf8', timeout: 5000 });
    assert.equal(result.status, 1);
    for (const text of ['Invalid SARIF report', 'Malformed SARIF notification:',
      'Malformed SARIF notification array', 'Malformed SARIF result', 'diagnostic', 'last/finding',
      'Missing or unsuccessful', JSON.stringify(payload), JSON.stringify(JSON.stringify({ toString: null }))]) assert.ok(result.stderr.includes(text), text);
    assert.doesNotMatch(result.stderr, /^::/m);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
