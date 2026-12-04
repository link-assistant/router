import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCodeqlPathResults } from '../../scripts/check-codeql-results.mjs';

// Preserve the original select, edge and node tables even when the CLI's
// path exporter omits results. Decoding evaluates no new query and supplies
// evidence only; it does not qualify the analysis or waive the result gate.
export function retainActionsPathResults({ temporaryDirectory, codeqlBinary = 'codeql', execute = execFileSync }) {
  if (!temporaryDirectory) throw new Error('RUNNER_TEMP is required');
  const input = join(temporaryDirectory, 'codeql_databases/actions/results/codeql/actions-queries/Security/CWE-349/CachePoisoningViaPoisonableStep.bqrs');
  if (!existsSync(input)) throw new Error('The original Actions cache-poisoning result is missing');
  const output = join(temporaryDirectory, 'router-codeql-diagnostics');
  mkdirSync(output, { recursive: true });
  execute(codeqlBinary, ['bqrs', 'decode', '--format=json', '--entities=all',
    `--output=${join(output, 'actions-cache-poisoning-tables.json')}`, input], { stdio: 'inherit' });
  return checkCodeqlPathResults(join(output, 'actions-cache-poisoning-tables.json'));
}

// Diagnostic only: reuse CI's finalized database, installed pack and resource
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
  const table = JSON.parse(readFileSync(join(output, 'rust-type-counts.json'), 'utf8'))['#select'];
  if (!Array.isArray(table?.columns) || table.columns.length !== 2 ||
      table.columns[0].kind !== 'String' || table.columns[1].kind !== 'Integer' ||
      !Array.isArray(table.tuples) || !table.tuples.length ||
      table.tuples.some(row => !Array.isArray(row) || row.length !== 2 || typeof row[0] !== 'string' ||
        !Number.isSafeInteger(row[1]) || row[1] < 0)) throw new Error('Malformed Rust diagnostic counts');
  const illFormed = table.tuples.filter(row => row[0] === 'Ill-formed type mention');
  if (illFormed.length !== 1) throw new Error('Expected exactly one ill-formed type count');
  // Other diagnostic kinds still fail the original SARIF gate. This locator
  // selects only ill-formed mentions, so a zero count cannot yield locations.
  if (illFormed[0][1] === 0) return;
  const packs = JSON.parse(execute(codeqlBinary, ['resolve', 'qlpacks', '--format=json'], { encoding: 'utf8' }));
  const candidates = packs['codeql/rust-queries'];
  if (!Array.isArray(candidates) || candidates.length !== 1 || typeof candidates[0] !== 'string') {
    throw new Error('Expected exactly one installed codeql/rust-queries pack');
  }
  // The aggregate query references an internal individual-results query that
  // is absent from the published 2.27.6 pack. Use the original focused locator
  // against the same installed library, with CI's actual resource allocation.
  const directory = mkdtempSync(join(candidates[0], '.router-diagnostics-'));
  try {
    const query = join(directory, 'TypeMentions.ql');
    copyFileSync(new URL('./rust-type-mentions.ql', import.meta.url), query);
    const bqrs = join(output, 'rust-type-mentions.bqrs');
    execute(codeqlBinary, ['query', 'run', `--threads=${threads}`, `--ram=${ram}`,
      `--database=${database}`, `--output=${bqrs}`, query], { stdio: 'inherit' });
    decode(bqrs, 'rust-type-mentions.json');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = { temporaryDirectory: process.env.RUNNER_TEMP, codeqlBinary: process.env.CODEQL_BINARY };
  if (process.env.CODEQL_LANGUAGE === 'actions') retainActionsPathResults(options);
  else locateRustTypeWarnings(options);
}
