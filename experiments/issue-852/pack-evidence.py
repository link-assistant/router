"""Keep complete task evidence in small deterministic gzip byte fragments."""

import gzip
import hashlib
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / 'dev/log/issues/852/pulls/853'


def main():
    tracked = set(subprocess.check_output(['git', 'ls-files', '-z'], cwd=ROOT).decode().split('\0'))
    records = {}
    candidates = list((DATA / 'runs').glob('*.log'))
    candidates += list((DATA / 'codeql').glob('*.json'))
    candidates += [DATA / 'github/codeql-open-alerts.json', DATA / 'github/codeql-analyses.json']
    for path in candidates:
        if str(path.relative_to(ROOT)) in tracked or not path.exists():
            continue
        digest = hashlib.sha256()
        size = 0
        packed = path.with_suffix(path.suffix + '.gz')
        with path.open('rb') as source, packed.open('wb') as output:
            with gzip.GzipFile(filename='', mode='wb', fileobj=output, mtime=0, compresslevel=3) as archive:
                for block in iter(lambda: source.read(64 * 1024), b''):
                    digest.update(block)
                    size += len(block)
                    archive.write(block)
        names = [str(packed.relative_to(DATA))]
        if packed.stat().st_size > 500 * 1024:
            names = []
            with packed.open('rb') as source:
                for index, block in enumerate(iter(lambda: source.read(256 * 1024), b''), 1):
                    part = packed.with_name(packed.name + f'.part{index:02}')
                    part.write_bytes(block)
                    names.append(str(part.relative_to(DATA)))
            packed.unlink()
        records[str(path.relative_to(DATA))] = {'sha256': digest.hexdigest(), 'bytes': size, 'gzipParts': names}
        path.unlink()
    index = DATA / 'evidence-index.json'
    previous = json.loads(index.read_text()) if index.exists() else {}
    index.write_text(json.dumps({**previous, **records}, indent=2) + '\n')
    # Full closures supersede the earlier CI-only bundles; no ancestry is lost.
    for path in (DATA / 'templates').glob('*-sources.json.gz'):
        path.unlink()
    # Compact API envelopes preserve every field without oversized line counts.
    for path in (DATA / 'github').glob('*.json'):
        if str(path.relative_to(ROOT)) not in tracked:
            path.write_text(json.dumps(json.loads(path.read_text()), separators=(',', ':')) + '\n')


if __name__ == '__main__':
    main()
