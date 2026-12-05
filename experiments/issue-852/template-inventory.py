"""Write complete pinned tree comparisons; source processing only, no peer execution."""

import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / 'dev/log/issues/852/pulls/853/templates'
OUTPUT = ROOT / 'docs/case-studies/issue-852'


def role(name, kind):
    if kind == 'tree':
        return 'directory', 'container; inspect child rows'
    if name.startswith(('docs/case-studies/', 'dev/log/')):
        return 'historical evidence', 'retain ancestry; not active CI'
    if name.startswith('.github/workflows/'):
        return 'workflow', '.github/workflows/; see control matrix'
    if name.startswith('.github/actions/'):
        return 'local action', '.github/actions/download-artifact; artifact contract'
    if name.startswith(('.github/', '.husky/')):
        return 'CI configuration', '.github/; scripts/check-release-workflow.rs'
    if any(term in name.lower() for term in ('release', 'publish', 'changelog', 'changeset', 'version', 'registry', 'packagist')) and name.startswith(('scripts/', 'ci/', 'components/')):
        return 'release helper', 'scripts/*release*; metadata-only writer; provenance'
    if name.startswith(('scripts/', 'ci/', 'components/ci', 'components/cicd', 'components/ci-cd')):
        return 'CI helper/fixture', 'scripts/; see control matrix and regression inventory'
    if name.startswith(('test', 'experiments/')) or '.test.' in name:
        return 'regression/experiment', 'rust/tests/; js/tests/; experiments/; language-specific cases'
    if name in ('LICENSE', 'COPYING', 'NOTICE'):
        return 'license', 'retain pinned license with copied source'
    if name.endswith(('.md', '.rst')) or name.startswith(('docs/', '.changeset/', 'changelog.d/')):
        return 'documentation/metadata', 'CONTRIBUTING.md; docs/; changelog.d/'
    if '/' not in name or name.endswith(('.json', '.toml', '.lock', '.xml', '.yaml', '.yml', '.ini')):
        return 'build/package configuration', 'Cargo.toml; js/; ts/; packages/; scripts/ci/'
    return 'application/generated asset', 'language-specific sample; Router native/generated-client tests'


def main():
    for language in ('js', 'rust', 'python', 'java', 'go', 'php'):
        inventory = json.loads((DATA / f'{language}-tree.json').read_text())
        closure = json.loads((DATA / f'{language}-closure-index.json').read_text())
        repo, pin = inventory['repository'], inventory['commit']
        lines = [f'# {language.upper()} template: complete tree comparison', '',
                 f'Pinned source: [{repo}@{pin[:12]}](https://github.com/{repo}/tree/{pin}).', '',
                 f'All {len(inventory["tree"])} recursive tree entries are listed. '
                 f'The source closure retains {closure["textFiles"]} text blobs; '
                 f'{len(closure["nontext"])} binary and {len(closure["nonRegular"])} nonregular entries are identified in its index.', '',
                 'This is a full path, blob and role comparison, not a claim that peer applications '
                 'execute in Router. “Different” compares immutable Git blob identity to the current '
                 'Router file at the same path. Family mappings describe applicability; the audit '
                 'report records behavior reviewed and adoption decisions.', '',
                 '| Pinned path | Role | Same path in Router | Router equivalent / decision |',
                 '| --- | --- | --- | --- |']
        for row in inventory['tree']:
            name = row['path']
            category, equivalent = role(name, row['type'])
            local = ROOT / name
            comparison = 'absent'
            if row['type'] == 'tree':
                comparison = 'directory' if local.is_dir() else 'absent'
            elif local.is_file():
                data = local.read_bytes()
                digest = hashlib.sha1(f'blob {len(data)}\0'.encode() + data).hexdigest()
                comparison = 'identical blob' if digest == row['sha'] else 'different blob'
            lines.append(f'| `{name.replace("|", "&#124;")}` | {category} | {comparison} | {equivalent} |')
        (OUTPUT / f'{language}-tree.md').write_text('\n'.join(lines) + '\n')


if __name__ == '__main__':
    main()
