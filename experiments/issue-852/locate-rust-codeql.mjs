import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Diagnostic only: reuse CI's finalized database and its already installed
// query pack. Never download a different analyzer or alter the fatal gate.
export function locateRustTypeWarnings({ temporaryDirectory, codeqlBinary = 'codeql', execute = execFileSync }) {
  if (!temporaryDirectory) throw new Error('RUNNER_TEMP is required');
  const packs = JSON.parse(execute(codeqlBinary, ['resolve', 'qlpacks', '--format=json'], { encoding: 'utf8' }));
  const candidates = packs['codeql/rust-queries'];
  if (!Array.isArray(candidates) || candidates.length !== 1 || typeof candidates[0] !== 'string') {
    throw new Error('Expected exactly one installed codeql/rust-queries pack');
  }
  const output = join(temporaryDirectory, 'router-codeql-diagnostics');
  mkdirSync(output, { recursive: true });
  const directory = mkdtempSync(join(candidates[0], '.router-diagnostics-'));
  try {
    const query = join(directory, 'TypeMentions.ql');
    copyFileSync(new URL('./rust-type-mentions.ql', import.meta.url), query);
    const bqrs = join(output, 'rust-type-mentions.bqrs');
    execute(codeqlBinary, ['query', 'run', '--threads=2', '--ram=4096',
      `--database=${join(temporaryDirectory, 'codeql_databases', 'rust')}`,
      `--output=${bqrs}`, query], { stdio: 'inherit' });
    execute(codeqlBinary, ['bqrs', 'decode', '--format=csv', '--result-set=#select',
      `--output=${join(output, 'rust-type-mentions.csv')}`, bqrs], { stdio: 'inherit' });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  locateRustTypeWarnings({ temporaryDirectory: process.env.RUNNER_TEMP, codeqlBinary: process.env.CODEQL_BINARY });
}
