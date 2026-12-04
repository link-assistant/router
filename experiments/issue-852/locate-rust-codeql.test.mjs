import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { locateRustTypeWarnings } from './locate-rust-codeql.mjs';

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'router-codeql-'));
  const counts = join(root, 'codeql_databases/rust/results/codeql/rust-queries/queries/diagnostics/TypeInferenceConsistencyCounts.bqrs');
  const query = join(root, 'pack/queries/diagnostics/TypeInferenceConsistency.ql');
  for (const path of [counts, query]) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, 'original'); }
  return { root, counts, query };
}

test('type diagnostics preserve existing counts before reusing the installed query and allocation', () => {
  const { root, counts, query } = fixture();
  const calls = [];
  try {
    locateRustTypeWarnings({ temporaryDirectory: root, codeqlBinary: '/installed/codeql', ram: '14570', threads: '4', execute(command, args) {
      assert.equal(command, '/installed/codeql');
      calls.push(args);
      if (args[0] === 'resolve') return JSON.stringify({ 'codeql/rust-queries': [join(root, 'pack')] });
      if (args[0] === 'query') {
        assert.equal(args.at(-1), query);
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
