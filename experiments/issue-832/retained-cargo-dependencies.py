"""Explain version differences between the hosted Cargo locks and crates.io."""

import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import csv
import importlib.util
import json
from pathlib import Path
import tomllib
from urllib.request import Request, urlopen


spec = importlib.util.spec_from_file_location('registry_inventory', Path(__file__).with_name('registry-inventory.py'))
inventory = importlib.util.module_from_spec(spec)
spec.loader.exec_module(inventory)
ROOT = inventory.ROOT
REGISTRY = 'registry+https://github.com/rust-lang/crates.io-index'


def dependency_graphs():
    roots = ('Cargo.lock', 'rust/fuzz/Cargo.lock', 'experiments/issue-725/test-sharder/Cargo.lock')
    locks = [ROOT / path for path in roots]
    locks.extend(sorted((ROOT / 'scripts/ci/cargo-tools').glob('*/Cargo.lock')))
    for path in locks:
        packages = tomllib.loads(path.read_text())['package']
        by_name = defaultdict(list)
        for package in packages:
            by_name[package['name']].append(package)
        parents = defaultdict(list)
        for parent in packages:
            for dependency in parent.get('dependencies', []):
                parts = dependency.split(' ', 2)
                for child in by_name[parts[0]]:
                    if len(parts) > 1 and child['version'] != parts[1]:
                        continue
                    if len(parts) == 3 and f'({child.get("source")})' != parts[2]:
                        continue
                    parents[(child['name'], child['version'], child.get('source'))].append(parent)
        yield path, packages, parents


def metadata(name):
    request = Request(inventory.endpoint('cargo', name), headers={'User-Agent': 'Router-Dependency-Inventory/832'})
    with urlopen(request, timeout=30) as response:
        return name, {row['vers']: row for row in map(json.loads, response)}


def local_requirements(lock, parent, child):
    local_manifests = {'link-assistant-router': ROOT / 'rust/Cargo.toml',
                       'link-assistant-router-fuzz': ROOT / 'rust/fuzz/Cargo.toml'}
    manifest = local_manifests.get(parent, lock.with_name('Cargo.toml'))
    if not manifest.is_file():
        return []
    parsed = tomllib.loads(manifest.read_text())
    requirements = set()
    for table in (parsed, *parsed.get('target', {}).values()):
        for section in ('dependencies', 'dev-dependencies', 'build-dependencies'):
            for name, value in table.get(section, {}).items():
                package = value.get('package', name) if isinstance(value, dict) else name
                if package == child:
                    requirements.add(value.get('version', 'path/workspace') if isinstance(value, dict) else value)
    return sorted(requirements)


def parent_requirements(lock, parent, child, index):
    name, version = parent['name'], parent['version']
    published_tool = lock.parent.parent.name == 'cargo-tools' and name == lock.parent.name
    if parent.get('source') == REGISTRY or published_tool or name == 'faster-hex':
        entry = index[name].get(version, {})
        requirements = {dep['req'] for dep in entry.get('deps', []) if (dep.get('package') or dep['name']) == child}
    else:
        requirements = local_requirements(lock, name, child)
    return f'{name}@{version} ({", ".join(sorted(requirements)) or "local or patched source"})'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out', type=Path)
    args = parser.parse_args()
    locks = list(dependency_graphs())
    names = {package['name'] for _, packages, _ in locks for package in packages if package.get('source') == REGISTRY}
    names.update(lock.parent.name for lock, _, _ in locks if lock.parent.parent.name == 'cargo-tools')
    with ThreadPoolExecutor(max_workers=3) as executor:
        index = dict(executor.map(metadata, sorted(names)))
    latest = {name: inventory.newest(version for version, row in entries.items() if not row['yanked'])
              for name, entries in index.items()}
    rows = []
    for lock, packages, parents in locks:
        for package in packages:
            name, version, source = package['name'], package['version'], package.get('source')
            if source != REGISTRY or version == latest[name]:
                continue
            bounds = [parent_requirements(lock, parent, name, index)
                      for parent in parents[(name, version, source)]]
            published = latest[name]
            rows.append((str(lock.relative_to(ROOT)), name, version, published, '; '.join(sorted(set(bounds))),
                         index[name].get(published, {}).get('rust_version', ''), inventory.endpoint('cargo', name)))
    with args.out.open('w', newline='') as stream:
        writer = csv.writer(stream, dialect='excel-tab', lineterminator='\n')
        writer.writerow(('Lockfile', 'Package', 'Resolved version', 'Registry stable release',
                         'Resolved parent requirements', 'Latest Rust floor', 'Registry'))
        writer.writerows(sorted(rows))
    print(f'{len(rows)} distinct lockfile selections differ from the latest stable release.')


if __name__ == '__main__':
    main()
