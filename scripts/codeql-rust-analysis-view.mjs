import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// CodeQL 2.27.6 does not evaluate nested cfg_attr for item exclusion, and
// rust-analyzer cannot resolve a macro_export escaping a constant body. Keep
// the native oracles unchanged in Git and in the complete native test sweep.
// These two literal, closed expressions have equivalent analysis forms. This
// is deliberately not a general Rust rewriter or an extraction-warning waiver.
export const analysisViews = Object.freeze([
  {
    path: 'rust/tests/translation_active_conditional_source_draft.rs',
    sha256: '58959d2ecca8a4180b5576f7baf210d55c7ba92c402fd9f8e15c4dde5a4e8450',
    reason: 'all() is true and any() is false: the original item is unconditionally absent',
    substitutions: [[
      '#[cfg_attr(all(), cfg(any()), doc = "absent")]',
      '#[cfg(any())]                              ',
    ]],
  },
  {
    path: 'rust/tests/translation_expression_block_scopes.rs',
    sha256: 'd20305daae85f246c0943f49f7f384ebae679be85ea329bac236b72ce7a4b903',
    reason: 'the exported macro has no captures or inputs and expands only to the literal 11_u8',
    substitutions: [
      ['const EXPORTED_OBSERVATION: u8 = {\n', '\n'],
      ['    scope_exported_bang!()\n};\n', 'const EXPORTED_OBSERVATION: u8 = scope_exported_bang!();\n\n'],
    ],
  },
]);

const hash = source => createHash('sha256').update(source).digest('hex');
const ordinary = path => {
  if (!lstatSync(path).isFile()) throw new Error(`Expected an ordinary file: ${path}`);
  return readFileSync(path, 'utf8');
};

export function analysisSource(view, source) {
  if (hash(source) !== view.sha256) throw new Error(`Unreviewed Rust oracle source: ${view.path}`);
  let result = source;
  for (const [before, after] of view.substitutions) {
    if (result.split(before).length !== 2) throw new Error(`Ambiguous analysis substitution: ${view.path}`);
    result = result.replace(before, after);
  }
  if (source.split('\n').length !== result.split('\n').length) throw new Error('Analysis view changed line numbers');
  return result;
}

// Preflight every input before writing anything. Retain the original bytes and
// both hashes outside the checkout; restoration also refuses concurrent edits.
export function prepareAnalysisView(root, receipt) {
  const files = analysisViews.map(view => {
    const original = ordinary(resolve(root, view.path));
    const analysis = analysisSource(view, original);
    return { path: view.path, original, originalSha256: hash(original), analysisSha256: hash(analysis), reason: view.reason };
  });
  writeFileSync(receipt, JSON.stringify({ version: 1, files }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  for (let index = 0; index < files.length; index++) {
    writeFileSync(resolve(root, files[index].path), analysisSource(analysisViews[index], files[index].original));
  }
  return files.map(({ original, ...evidence }) => evidence);
}

export function restoreAnalysisView(root, receipt) {
  const data = JSON.parse(ordinary(receipt));
  if (data.version !== 1 || !Array.isArray(data.files) || data.files.length !== analysisViews.length) {
    throw new Error('Invalid Rust analysis receipt');
  }
  for (let index = 0; index < analysisViews.length; index++) {
    const view = analysisViews[index], file = data.files[index];
    if (file.path !== view.path || typeof file.original !== 'string' || file.originalSha256 !== view.sha256 ||
        file.analysisSha256 !== hash(analysisSource(view, file.original))) throw new Error('Unreviewed Rust analysis receipt');
    const current = hash(ordinary(resolve(root, view.path)));
    if (current !== file.analysisSha256 && current !== view.sha256) throw new Error(`Concurrent Rust source edit: ${view.path}`);
  }
  for (const file of data.files) writeFileSync(resolve(root, file.path), file.original);
  return data.files.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [mode, receipt, ...extra] = process.argv.slice(2);
  if (!receipt || extra.length || !['prepare', 'restore'].includes(mode)) throw new Error('Expected prepare|restore <new-receipt.json>');
  console.log(mode === 'prepare' ? JSON.stringify(prepareAnalysisView(process.cwd(), receipt)) :
    `Restored ${restoreAnalysisView(process.cwd(), receipt)} original Rust oracles`);
}
