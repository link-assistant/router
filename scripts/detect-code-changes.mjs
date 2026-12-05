import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { changedFiles } from './ci-changed-files.mjs';

export function isExcluded(file) {
  return file.endsWith('.md') || file === '.gitkeep' || file.endsWith('/.gitkeep') ||
    ['changelog.d/', 'dev/log/', 'docs/', 'experiments/', 'examples/'].some(prefix => file.startsWith(prefix));
}

export function classifyChanges(files, checkAll = false) {
  const included = files.filter(file => !isExcluded(file));
  return {
    'rs-changed': checkAll || included.some(file => file.endsWith('.rs')),
    'toml-changed': checkAll || included.some(file => file.endsWith('.toml') || file.endsWith('Cargo.lock')),
    'mjs-changed': checkAll || included.some(file => file.endsWith('.mjs')),
    'docs-changed': files.some(file => file.endsWith('.md')),
    'workflow-changed': checkAll || included.some(file => file.startsWith('.github/workflows/')),
    'audit-input-changed': checkAll || files.some(file => [
      'experiments/issue-725/test-sharder/Cargo.toml',
      'experiments/issue-725/test-sharder/Cargo.lock',
      'experiments/issue-781/package.json',
      'experiments/issue-781/package-lock.json',
    ].includes(file)),
    'any-code-changed': checkAll || included.length > 0,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { files, checkAll } = changedFiles(process.env);
  // JSON quotes names containing newlines or workflow commands before logging.
  console.log(`Changed files: ${JSON.stringify(files)}`);
  if (checkAll) console.log('::notice::Change range or previous code-check evidence unavailable; running all code checks');
  const output = Object.entries(classifyChanges(files, checkAll)).map(([key, value]) => `${key}=${value}\n`).join('');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, output);
  process.stdout.write(output);
}
