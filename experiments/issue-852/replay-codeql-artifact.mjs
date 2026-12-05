// Replay only retained SARIF/log validation; never execute CodeQL or Rust.
import { readdirSync, lstatSync, mkdtempSync, mkdirSync, linkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCodeqlResults, checkCodeqlPathResults } from '../../scripts/check-codeql-results.mjs';

const [directory, language] = process.argv.slice(2);
if (!directory || !['actions', 'rust', 'python', 'javascript-typescript'].includes(language)) {
  throw new Error('Usage: node experiments/issue-852/replay-codeql-artifact.mjs FLAT_ARTIFACT_DIRECTORY LANGUAGE');
}
const root = fileURLToPath(new URL('../..', import.meta.url));
const report = language === 'javascript-typescript' ? 'javascript.sarif' : `${language}.sarif`;
const temporary = mkdtempSync(join(tmpdir(), 'codeql-artifact-replay-'));
try {
  const reports = join(temporary, 'reports');
  const logs = join(temporary, 'logs');
  mkdirSync(reports);
  mkdirSync(logs);
  for (const name of [report, ...readdirSync(directory).filter(name => name.endsWith('.log'))]) {
    const source = join(directory, name);
    if (!lstatSync(source).isFile() || lstatSync(source).isSymbolicLink()) throw new Error('Expected an original regular artifact file');
    linkSync(source, join(name === report ? reports : logs, basename(name)));
  }
  if (language === 'actions') {
    console.log(`Original Actions selections with exportable paths: ${checkCodeqlPathResults(join(directory, 'actions-cache-poisoning-tables.json'))}`);
  }
  console.log(`Original ${language} SARIF reports accepted: ${checkCodeqlResults(reports, {
    root, acceptedFile: join(root, '.github/codeql/accepted-findings.json'), interpretationDirectory: logs,
  })}`);
} finally { rmSync(temporary, { recursive: true, force: true }); }
