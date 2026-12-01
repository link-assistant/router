"""Query public OSV advisories for active lockfile pins without installing packages."""

import argparse
import csv
import json
from pathlib import Path
import tomllib
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parents[2]
OSV = 'https://api.osv.dev/v1/querybatch'


def packages():
    cargo_locks = [ROOT / path for path in ('Cargo.lock', 'rust/fuzz/Cargo.lock',
                                           'experiments/issue-725/test-sharder/Cargo.lock')]
    cargo_locks.extend((ROOT / 'scripts/ci/cargo-tools').glob('*/Cargo.lock'))
    for lock in cargo_locks:
        for entry in tomllib.loads(lock.read_text())['package']:
            if entry.get('source') == 'registry+https://github.com/rust-lang/crates.io-index':
                yield 'crates.io', entry['name'], entry['version']
    for entry in tomllib.loads((ROOT / 'packages/python/uv.lock').read_text())['package']:
        if 'registry' in entry.get('source', {}):
            yield 'PyPI', entry['name'], entry['version']
    go_module = ROOT / 'experiments/issue-697/http-clients/go.sum'
    for line in go_module.read_text().splitlines():
        name, version, _ = line.split()
        yield 'Go', name, version.removesuffix('/go.mod')


def query(pins):
    content = {'queries': [{'package': {'ecosystem': ecosystem, 'name': name}, 'version': version}
                           for ecosystem, name, version in pins]}
    request = Request(OSV, data=json.dumps(content).encode(), headers={
        'Content-Type': 'application/json', 'User-Agent': 'Router-Dependency-Inventory/832',
    })
    with urlopen(request, timeout=30) as response:
        result = json.load(response)['results']
    if len(result) != len(pins):
        raise ValueError(f'OSV returned {len(result)} entries for {len(pins)} pins')
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out', type=Path)
    args = parser.parse_args()
    pins = sorted(set(packages()))
    findings = []
    for start in range(0, len(pins), 100):
        batch = pins[start:start + 100]
        for (ecosystem, name, version), result in zip(batch, query(batch), strict=True):
            for advisory in result.get('vulns', []):
                findings.append((ecosystem, name, version, advisory['id'], advisory['modified']))
    with args.out.open('w', newline='') as stream:
        table = csv.writer(stream, dialect='excel-tab', lineterminator='\n')
        table.writerow(('Ecosystem', 'Package', 'Version', 'OSV advisory', 'Advisory timestamp'))
        table.writerows(findings)
    print(f'{len(pins)} active registry pins queried. {len(findings)} matching advisory rows.')


if __name__ == '__main__':
    main()
