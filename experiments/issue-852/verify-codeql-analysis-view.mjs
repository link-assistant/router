import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { prepareAnalysisView, restoreAnalysisView } from '../../scripts/codeql-rust-analysis-view.mjs';

// Run only in the already admitted native CI job, after its complete original
// test sweep. The same independent assertions then check the analysis forms.
export function verifyAnalysisView(root, receipt, execute = execFileSync) {
  prepareAnalysisView(root, receipt);
  try {
    execute('cargo', ['test', '--locked', '--all-features',
      '--test', 'translation_active_conditional_source_draft',
      '--test', 'translation_expression_block_scopes'], { cwd: root, stdio: 'inherit' });
  } finally {
    restoreAnalysisView(root, receipt);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.env.GITHUB_ACTIONS !== 'true' || !process.env.RUNNER_TEMP) throw new Error('Native verification is CI-only');
  verifyAnalysisView(process.cwd(), resolve(process.env.RUNNER_TEMP, 'router-native-analysis-view.json'));
}
