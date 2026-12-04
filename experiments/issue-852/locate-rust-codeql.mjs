import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Diagnostic only: reuse CI's finalized database, installed query and resource
// allocation. Never download an analyzer or alter the fatal result gate.
export function locateRustTypeWarnings({ temporaryDirectory, codeqlBinary = 'codeql',
  ram = process.env.CODEQL_RAM || '4096', threads = process.env.CODEQL_THREADS || '2', execute = execFileSync }) {
  if (!temporaryDirectory) throw new Error('RUNNER_TEMP is required');
  for (const [name, value, maximum] of [['RAM', ram, 32768], ['threads', threads, 16]]) {
    if (!/^[1-9][0-9]*$/.test(String(value)) || Number(value) > maximum) {
      throw new Error(`Invalid bounded CodeQL ${name} allocation`);
    }
  }
  const database = join(temporaryDirectory, 'codeql_databases', 'rust');
  const output = join(temporaryDirectory, 'router-codeql-diagnostics');
  mkdirSync(output, { recursive: true });
  const decode = (input, name) => execute(codeqlBinary, ['bqrs', 'decode', '--format=json', '--entities=all',
    `--output=${join(output, name)}`, input], { stdio: 'inherit' });
  // Retain already computed counts before any further query can hit the fixed
  // five-minute step deadline. JSON preserves every result table and entity URL.
  const counts = join(database, 'results', 'codeql', 'rust-queries', 'queries', 'diagnostics', 'TypeInferenceConsistencyCounts.bqrs');
  if (!existsSync(counts)) throw new Error('The finalized Rust diagnostic counts are missing');
  decode(counts, 'rust-type-counts.json');
  const packs = JSON.parse(execute(codeqlBinary, ['resolve', 'qlpacks', '--format=json'], { encoding: 'utf8' }));
  const candidates = packs['codeql/rust-queries'];
  if (!Array.isArray(candidates) || candidates.length !== 1 || typeof candidates[0] !== 'string') {
    throw new Error('Expected exactly one installed codeql/rust-queries pack');
  }
  const query = join(candidates[0], 'queries', 'diagnostics', 'TypeInferenceConsistency.ql');
  if (!existsSync(query)) throw new Error('The installed Rust type diagnostic query is missing');
  const bqrs = join(output, 'rust-type-mentions.bqrs');
  execute(codeqlBinary, ['query', 'run', `--threads=${threads}`, `--ram=${ram}`,
    `--database=${database}`, `--output=${bqrs}`, query], { stdio: 'inherit' });
  decode(bqrs, 'rust-type-mentions.json');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  locateRustTypeWarnings({ temporaryDirectory: process.env.RUNNER_TEMP, codeqlBinary: process.env.CODEQL_BINARY });
}
