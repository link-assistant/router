import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { locateRustTypeWarnings, retainActionsPathResults } from './locate-rust-codeql.mjs';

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
      if (args[0] === 'bqrs') writeFileSync(args.find(arg => arg.startsWith('--output=')).slice(9), 'original counts');
      if (args[0] === 'query') throw new Error('query failed');
    } }), /query failed/);
    assert.equal(readFileSync(join(root, 'router-codeql-diagnostics/rust-type-counts.json'), 'utf8'), 'original counts');
    assert.equal(existsSync(calls.at(-1).at(-1)), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('ambiguous analyzer pack selection fails before running another query', () => {
  const { root } = fixture();
  try {
    assert.throws(() => locateRustTypeWarnings({ temporaryDirectory: root, ram: '4096', threads: '2',
      execute: (_, args) => args[0] === 'resolve' ? JSON.stringify({ 'codeql/rust-queries': ['/one', '/two'] }) : '',
    }), /exactly one installed/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
