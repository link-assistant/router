"""Run small built-in equivalents of the unavailable configured hook checks."""

import ast
from pathlib import Path
import re
import subprocess
import tomllib

ROOT = Path(__file__).resolve().parents[2]


def main():
    paths = subprocess.check_output(['git', 'diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'], cwd=ROOT).decode().split('\0')
    added = set(subprocess.check_output(['git', 'diff', '--cached', '--name-only', '--diff-filter=A', '-z'], cwd=ROOT).decode().split('\0'))
    errors, yamls = [], []
    for name in filter(None, paths):
        path = ROOT / name
        data = path.read_bytes()
        # Match check-added-large-files without --enforce-all: existing large
        # tracked files are not newly added files, including on a main merge.
        if name in added and len(data) > 500 * 1024:
            errors.append(f'{name}: exceeds check-added-large-files default limit')
        if b'\0' in data or name.endswith(('.gz', '.part01', '.part02', '.part03', '.part04', '.part05', '.part06')):
            continue
        try:
            source = data.decode('utf-8')
        except UnicodeError:
            continue
        if re.search(r'^(?:<{7} |={7}$|>{7} )', source, re.M):
            errors.append(f'{name}: merge conflict marker')
        excluded = name.startswith(('dev/log/', 'docs/case-studies/', 'experiments/', 'ui/dist/', 'rust/ui/dist/'))
        if not excluded:
            patch_context = name.startswith('docs/ci-cd/template-drafts/') and name.endswith('.patch')
            if not patch_context and any(line.rstrip(' \t') != line for line in source.splitlines()):
                errors.append(f'{name}: trailing whitespace')
            if data and name != 'CHANGELOG.md' and (not data.endswith(b'\n') or data.endswith(b'\n\n')):
                errors.append(f'{name}: end-of-file newline')
        if name.endswith(('.yml', '.yaml')):
            yamls.append(name)
        if name.endswith('.toml'):
            tomllib.loads(source)
        if name.endswith('.py'):
            tree = ast.parse(source, filename=name)
            for node in ast.walk(tree):
                if isinstance(node, ast.Import) and any(alias.name in ('pdb', 'ipdb') for alias in node.names):
                    errors.append(f'{name}: debugger import')
                if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == 'breakpoint':
                    errors.append(f'{name}: breakpoint')
    if yamls:
        subprocess.run(['ruby', '-ryaml', '-e', 'ARGV.each { |p| YAML.parse_stream(File.read(p)); YAML.safe_load(File.read(p), aliases: true) }', *yamls], cwd=ROOT, check=True)
    subprocess.run(['git', 'diff', '--cached', '--check'], cwd=ROOT, check=True)
    if errors:
        raise SystemExit('\n'.join(errors))
    print(f'Configured hook equivalents passed for {len(list(filter(None, paths)))} staged files (Ruby YAML parser; Python AST/TOML; Git diff; whitespace/newline/size/conflict checks).')


if __name__ == '__main__':
    main()
