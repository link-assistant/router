"""Collect dependency resolution baselines without installing a package tree."""

import argparse
import concurrent.futures
import csv
import json
from pathlib import Path
import re
import subprocess
import tomllib
from urllib.parse import quote
from urllib.request import Request, urlopen
import xml.etree.ElementTree as ET


ROOT = Path(__file__).resolve().parents[2]
NPM_SECTIONS = ('dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies')
STABLE = re.compile(r'^v?(\d+(?:\.\d+){1,3})(?:\+[\w.\d-]+)?$')
MAVEN_NAMESPACE = {'m': 'http://maven.apache.org/POM/4.0.0'}


def data(path):
    return (ROOT / path).read_text()


def snapshot():
    files = subprocess.check_output(['git', 'ls-files', '-z'], cwd=ROOT, text=True).split('\0')
    for path in sorted(files):
        name = path.rsplit('/', 1)[-1]
        if name == 'package-lock.json':
            for key, entry in json.loads(data(path)).get('packages', {}).items():
                if 'node_modules/' in key and 'version' in entry:
                    package = entry.get('name', key.rsplit('node_modules/', 1)[1])
                    source = entry.get('resolved', '')
                    market = 'npm' if not source or source.startswith('https://registry.npmjs.org/') else 'other'
                    yield market, path, key, package, entry['version']
        elif name == 'package.json':
            manifest = json.loads(data(path))
            for section in NPM_SECTIONS:
                for package, version in manifest.get(section, {}).items():
                    if version.startswith('npm:'):
                        package, _ = version.removeprefix('npm:').rsplit('@', 1)
                    market = 'other' if version.startswith(('file:', 'git', 'https:', 'workspace:')) else 'npm'
                    yield market, path, section, package, version
        elif name == 'Cargo.lock':
            for entry in tomllib.loads(data(path)).get('package', []):
                if source := entry.get('source'):
                    market = 'cargo' if source == 'registry+https://github.com/rust-lang/crates.io-index' else 'other'
                    yield market, path, source, entry['name'], entry['version']
        elif name == 'uv.lock':
            for entry in tomllib.loads(data(path)).get('package', []):
                if 'registry' in entry['source']:
                    yield 'pypi', path, 'lock', entry['name'], entry['version']
        elif name == 'pyproject.toml':
            manifest = tomllib.loads(data(path))
            tables = {'build': manifest.get('build-system', {}).get('requires', []),
                      'project': manifest.get('project', {}).get('dependencies', []),
                      **manifest.get('dependency-groups', {})}
            for section, requirements in tables.items():
                for requirement in requirements:
                    if isinstance(requirement, str):
                        match = re.match(r'^([\w.-]+)(.*)$', requirement)
                        yield 'pypi', path, section, match[1], match[2]
        elif name == 'go.mod':
            for package, version in re.findall(r'^\s*(\S+/\S+)\s+(v\S+)', data(path), re.M):
                yield 'go', path, 'require', package, version
        elif name == 'go.sum':
            for package, version in sorted({tuple(line.split()[:2]) for line in data(path).splitlines()}):
                yield 'go', path, 'checksum', package, version.removesuffix('/go.mod')
        elif name == 'composer.lock':
            manifest = json.loads(data(path))
            for section in ('packages', 'packages-dev'):
                for entry in manifest.get(section, []):
                    yield 'composer', path, section, entry['name'], entry['version']
        elif name == 'pom.xml':
            pom = ET.fromstring(data(path))
            properties = {entry.tag.split('}')[-1]: entry.text for entry in pom.findall('m:properties/*', MAVEN_NAMESPACE)}
            for kind in ('dependency', 'plugin'):
                for entry in pom.findall('.//m:' + kind, MAVEN_NAMESPACE):
                    fields = {child.tag.split('}')[-1]: child.text for child in entry}
                    if 'artifactId' not in fields or 'version' not in fields:
                        continue
                    version = fields['version']
                    if version.startswith('${'):
                        version = properties.get(version[2:-1], version)
                    group = fields.get('groupId', 'org.apache.maven.plugins')
                    yield 'maven', path, kind, group + ':' + fields['artifactId'], version


def newest(versions):
    return max((version for version in versions if STABLE.fullmatch(version)),
               key=lambda version: tuple(map(int, STABLE.fullmatch(version)[1].split('.'))), default='')


def endpoint(market, package):
    if market == 'npm':
        return 'https://registry.npmjs.org/-/package/' + quote(package, safe='') + '/dist-tags'
    if market == 'cargo':
        prefix = package[:2] + '/' + package[2:4] if len(package) >= 4 else ('3/' + package[0] if len(package) == 3 else str(len(package)))
        return f'https://index.crates.io/{prefix}/{package}'
    if market == 'pypi':
        return f'https://pypi.org/pypi/{package}/json'
    if market == 'go':
        escaped = re.sub('[A-Z]', lambda match: '!' + match[0].lower(), package)
        return f'https://proxy.golang.org/{escaped}/@latest'
    if market == 'composer':
        return f'https://repo.packagist.org/p2/{package}.json'
    if market == 'maven':
        group, artifact = package.split(':')
        return f'https://repo.maven.apache.org/maven2/{group.replace(".", "/")}/{artifact}/maven-metadata.xml'
    return ''


def query(key):
    market, package = key
    url = endpoint(market, package)
    if not url:
        return key, ('', url, 'Requires publisher-specific resolution')
    try:
        request = Request(url, headers={'User-Agent': 'Router-Dependency-Inventory/832'})
        with urlopen(request, timeout=15) as result:
            if market == 'cargo':
                rows = (json.loads(line) for line in result)
                version = newest(row['vers'] for row in rows if not row['yanked'])
            elif market == 'maven':
                version = newest(row.text for row in ET.parse(result).findall('./versioning/versions/version'))
            else:
                parsed = json.load(result)
                if market == 'npm':
                    version = parsed['latest']
                elif market == 'pypi':
                    version = parsed['info']['version']
                elif market == 'go':
                    version = parsed['Version']
                else:
                    version = newest(row['version'] for row in parsed['packages'][package])
        return key, (version, url, '-' if version else 'No matching stable release')
    except (OSError, KeyError, ValueError, ET.ParseError) as error:
        return key, ('', url, str(error))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out', type=Path)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    rows = sorted(set(snapshot()))
    keys = sorted({(market, name) for market, _, _, name, _ in rows})
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as executor:
        registry = dict(executor.map(query, keys))
    for market in sorted({row[0] for row in rows}):
        with (args.out / f'{market}.tsv').open('w', newline='') as stream:
            writer = csv.writer(stream, dialect='excel-tab', lineterminator='\n')
            writer.writerow(('Path', 'Location', 'Package', 'Baseline', 'Registry release', 'Source', 'Lookup exception'))
            for kind, path, location, name, pin in rows:
                if kind == market:
                    writer.writerow((path, location, name, pin, *registry[(market, name)]))
    print(f'{len(rows)} dependency rows and {len(keys)} distinct registry lookups')


if __name__ == '__main__':
    main()
