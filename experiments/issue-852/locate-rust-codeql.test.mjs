import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { locateRustTypeWarnings, retainActionsPathResults } from './locate-rust-codeql.mjs';

const countsJson = (count = 1) => JSON.stringify({ '#select': {
  columns: [{ kind: 'String' }, { kind: 'Integer' }], tuples: [['Ill-formed type mention', count]],
} });
const decodedOutput = args => args.find(arg => arg.startsWith('--output=')).slice(9);
const writeCounts = (args, value = countsJson()) => writeFileSync(decodedOutput(args), value);

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'router-codeql-'));
  const counts = join(root, 'codeql_databases/rust/results/codeql/rust-queries/queries/diagnostics/TypeInferenceConsistencyCounts.bqrs');
  const query = join(root, 'pack/queries/diagnostics/TypeInferenceConsistencyCounts.ql');
  for (const path of [counts, query]) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, 'original'); }
  return { root, counts, query };
}

test('Actions diagnostics decode every original result table without running or replacing queries', () => {
  const { root } = fixture();
  const input = join(root, 'codeql_databases/actions/results/codeql/actions-queries/Security/CWE-349/CachePoisoningViaPoisonableStep.bqrs');
  const calls = [];
  try {
    assert.throws(() => retainActionsPathResults({ temporaryDirectory: root }), /original Actions/);
    mkdirSync(dirname(input), { recursive: true });
    writeFileSync(input, 'original full result');
    retainActionsPathResults({ temporaryDirectory: root, codeqlBinary: '/original/codeql', execute(binary, args) {
      calls.push([binary, ...args]);
      writeFileSync(decodedOutput(args), JSON.stringify({
        edges: { columns: [{ kind: 'Entity' }, { kind: 'Entity' }], tuples: [] },
        '#select': { columns: ['Entity', 'Entity', 'Entity', 'String', 'Entity', 'String', 'Entity', 'String'].map(kind => ({ kind })), tuples: [] },
      }));
    } });
    assert.deepEqual(calls, [['/original/codeql', 'bqrs', 'decode', '--format=json', '--entities=all',
      `--output=${join(root, 'router-codeql-diagnostics/actions-cache-poisoning-tables.json')}`, input]]);
    assert.equal(readFileSync(input, 'utf8'), 'original full result');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('type diagnostics retain counts and use the original locator with the installed pack allocation', () => {
  const { root, counts, query } = fixture();
  const calls = [];
  try {
    locateRustTypeWarnings({ temporaryDirectory: root, codeqlBinary: '/installed/codeql', ram: '14570', threads: '4', execute(command, args) {
      assert.equal(command, '/installed/codeql');
      calls.push(args);
      if (args[0] === 'resolve') return JSON.stringify({ 'codeql/rust-queries': [join(root, 'pack')] });
      if (args[0] === 'query') {
        assert.match(args.at(-1), /\.router-diagnostics-[^/]+\/TypeMentions\.ql$/);
        assert.equal(readFileSync(args.at(-1), 'utf8'), readFileSync(new URL('./rust-type-mentions.ql', import.meta.url), 'utf8'));
        assert.ok(args.includes(`--database=${join(root, 'codeql_databases', 'rust')}`));
        assert.ok(args.includes('--ram=14570'));
        assert.ok(args.includes('--threads=4'));
      }
      if (args[0] === 'bqrs') {
        writeCounts(args);
        assert.ok(args.includes('--format=json'));
        assert.ok(args.includes('--entities=all'));
        assert.ok(args.every(arg => !arg.startsWith('--result-set=')), 'decode every diagnostic table');
      }
    } });
    assert.deepEqual(calls.map(args => args.slice(0, 2)), [
      ['bqrs', 'decode'], ['resolve', 'qlpacks'], ['query', 'run'], ['bqrs', 'decode'],
    ]);
    assert.equal(calls[0].at(-1), counts);
    assert.equal(readFileSync(query, 'utf8'), 'original');
    assert.deepEqual(readdirSync(join(root, 'pack')), ['queries']);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('locator failure leaves decoded counts and removes its temporary pack source', () => {
  const { root } = fixture();
  const calls = [];
  try {
    assert.throws(() => locateRustTypeWarnings({ temporaryDirectory: root, ram: '4096', threads: '2', execute(_, args) {
      calls.push(args);
      if (args[0] === 'resolve') return JSON.stringify({ 'codeql/rust-queries': [join(root, 'pack')] });
      if (args[0] === 'bqrs') writeCounts(args);
      if (args[0] === 'query') throw new Error('query failed');
    } }), /query failed/);
    assert.equal(readFileSync(join(root, 'router-codeql-diagnostics/rust-type-counts.json'), 'utf8'), countsJson());
    assert.equal(existsSync(calls.at(-1).at(-1)), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('ambiguous analyzer pack selection fails before running another query', () => {
  const { root } = fixture();
  try {
    assert.throws(() => locateRustTypeWarnings({ temporaryDirectory: root, ram: '4096', threads: '2',
      execute: (_, args) => args[0] === 'resolve' ? JSON.stringify({ 'codeql/rust-queries': ['/one', '/two'] }) : writeCounts(args),
    }), /exactly one installed/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('zero ill-formed mentions retain counts without an unnecessary query or pack lookup', () => {
  const { root } = fixture();
  const calls = [];
  const data = JSON.parse(countsJson(0));
  data['#select'].tuples.push(['Escaping type parameter', 5108], ['Non-unique certain type information', 6980]);
  try {
    locateRustTypeWarnings({ temporaryDirectory: root, execute(_, args) {
      calls.push(args);
      assert.equal(args[0], 'bqrs');
      writeCounts(args, JSON.stringify(data));
    } });
    assert.equal(calls.length, 1);
    assert.deepEqual(JSON.parse(readFileSync(join(root, 'router-codeql-diagnostics/rust-type-counts.json'), 'utf8')), data);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('malformed, missing and duplicate counts cannot silently skip diagnostic work', () => {
  const { root } = fixture();
  const duplicate = JSON.parse(countsJson(0));
  duplicate['#select'].tuples.push(['Ill-formed type mention', 0]);
  const missing = JSON.parse(countsJson(0));
  missing['#select'].tuples = [['Other diagnostic', 0]];
  try {
    for (const data of ['{}', '{', countsJson(-1), countsJson('0'), JSON.stringify(duplicate), JSON.stringify(missing)]) {
      const calls = [];
      assert.throws(() => locateRustTypeWarnings({ temporaryDirectory: root, execute(_, args) {
        calls.push(args);
        assert.equal(args[0], 'bqrs');
        writeCounts(args, data);
      } }));
      assert.equal(calls.length, 1);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});
