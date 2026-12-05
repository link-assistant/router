import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

export function checkWorkflowBudgets(workflows, exceptions) {
  const problems = [], used = new Set();
  for (const [file, workflow] of Object.entries(workflows)) {
    for (const [name, job] of Object.entries(workflow.jobs ?? {})) {
      if (job.uses && !job['runs-on']) continue; // Called local workflows are checked separately.
      const key = `${file}/${name}`, exception = exceptions[key], timeout = job['timeout-minutes'];
      let values = [timeout];
      if (timeout === '${{ matrix.timeout-minutes }}') {
        const matrix = job.strategy?.matrix;
        values = matrix?.['timeout-minutes'] ?? matrix?.include?.map(row => row['timeout-minutes']);
      }
      if (!Array.isArray(values) || !values.length || values.some(value => !Number.isInteger(value) || value <= 0)) {
        problems.push(`${key}: explicit positive numeric job deadline required`);
        continue;
      }
      const ceiling = Math.max(...values);
      if (ceiling <= 30) continue;
      if (!Number.isInteger(exception?.minutes) || exception.minutes <= 30 ||
          typeof exception.reason !== 'string' || !exception.reason.trim() || ceiling > exception.minutes) {
        problems.push(`${key}: ${ceiling} minutes needs a named, numerically capped exception`);
      } else used.add(key);
    }
  }
  for (const key of Object.keys(exceptions)) if (!used.has(key)) problems.push(`${key}: stale or invalid deadline exception`);
  if (problems.length) throw new Error(problems.join('\n'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const require = createRequire(new URL('./ci/package.json', import.meta.url));
  const { parseDocument } = require('yaml');
  const directory = new URL('../.github/workflows/', import.meta.url), workflows = {};
  for (const name of readdirSync(directory).filter(name => /\.ya?ml$/.test(name))) {
    const document = parseDocument(readFileSync(new URL(name, directory), 'utf8'), { uniqueKeys: true });
    if (document.errors.length) throw new Error(`${name}: ${document.errors.join('; ')}`);
    workflows[name] = document.toJS();
  }
  checkWorkflowBudgets(workflows, JSON.parse(readFileSync(new URL('./ci/workflow-budget-exceptions.json', import.meta.url), 'utf8')));
  console.log(`Checked explicit job deadlines in ${Object.keys(workflows).length} workflows`);
}
