import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { locateRustTypeWarnings } from './locate-rust-codeql.mjs';

test('type-warning diagnostics reuse the installed pack and finalized database', () => {
  const root = mkdtempSync(join(tmpdir(), 'router-codeql-'));
  const calls = [];
  try {
    locateRustTypeWarnings({ temporaryDirectory: root, codeqlBinary: '/installed/codeql', execute(command, args) {
      assert.equal(command, '/installed/codeql');
      calls.push([command, args]);
      if (args[0] === 'resolve') return JSON.stringify({ 'codeql/rust-queries': [root] });
      if (args[0] === 'query') {
        assert.ok(existsSync(args.at(-1)));
        assert.ok(args.includes(`--database=${join(root, 'codeql_databases', 'rust')}`));
        assert.ok(args.includes('--ram=4096'));
      }
      if (args[0] === 'bqrs') assert.ok(args.includes('--result-set=#select'));
    } });
    assert.deepEqual(calls.map(([, args]) => args.slice(0, 2)), [
      ['resolve', 'qlpacks'], ['query', 'run'], ['bqrs', 'decode'],
    ]);
    assert.deepEqual(readdirSync(root), ['router-codeql-diagnostics']);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('ambiguous analyzer pack selection fails before running a query', () => {
  assert.throws(() => locateRustTypeWarnings({ temporaryDirectory: tmpdir(),
    execute: () => JSON.stringify({ 'codeql/rust-queries': ['/one', '/two'] }),
  }), /exactly one installed/);
});
