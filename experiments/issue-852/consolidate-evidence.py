"""Consolidate evidence byte fragments without changing their original payloads."""

import hashlib
import gzip
import io
import json
from pathlib import Path
import tarfile

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / 'dev/log/issues/852/pulls/853'
LIMIT = 480 * 1024


def write_index(path, records):
    # One complete record per line keeps the growing machine-readable index
    # below the repository's file-length limit without changing any field.
    entries = [f'  {json.dumps(key)}: {json.dumps(value, separators=(",", ":"))}'
               for key, value in records.items()]
    path.write_text('{\n' + ',\n'.join(entries) + '\n}\n')


def split_bytes(payload, base):
    if len(payload) > 64 * 1024 * 1024:
        raise ValueError('Evidence container exceeds the bounded repacking limit')
    outputs = []
    for offset in range(0, len(payload), LIMIT):
        path = base.with_name(base.name + f'.part{len(outputs) + 1:02}')
        path.write_bytes(payload[offset:offset + LIMIT])
        outputs.append(path)
    return outputs


def consolidate(data):
    index_path = data / 'evidence-index.json'
    records = json.loads(index_path.read_text())
    # Keep historical API envelopes together so growing source repairs remain
    # reviewable through GitHub's 300-file PR diff. Preserve every original
    # filename and byte; this never removes workflow or case source.
    metadata = sorted((data / 'runs').glob('*.json'))
    if metadata:
        name = 'runs/historical-run-metadata.tar'
        if name in records:
            raise ValueError('Refusing to overwrite retained historical metadata')
        buffer = io.BytesIO()
        members = []
        with tarfile.open(fileobj=buffer, mode='w') as archive:
            for path in metadata:
                payload = path.read_bytes()
                if len(payload) > 500 * 1024 or buffer.tell() + len(payload) > 16 * 1024 * 1024:
                    raise ValueError('Historical metadata exceeds the bounded transport')
                info = tarfile.TarInfo(path.name)
                info.size, info.mode, info.mtime = len(payload), 0o644, 0
                archive.addfile(info, io.BytesIO(payload))
                members.append({'name': path.name, 'bytes': len(payload), 'sha256': hashlib.sha256(payload).hexdigest()})
        payload = buffer.getvalue()
        outputs = split_bytes(gzip.compress(payload, compresslevel=3, mtime=0), data / (name + '.gz'))
        records[name] = {'sha256': hashlib.sha256(payload).hexdigest(), 'bytes': len(payload),
                         'gzipParts': [str(path.relative_to(data)) for path in outputs], 'members': members}
        # Verify the durable parts before removing only their task-owned inputs.
        assert gzip.decompress(b''.join(path.read_bytes() for path in outputs)) == payload
        for path in metadata:
            path.unlink()
    for name, row in records.items():
        previous = [data / part for part in row['gzipParts']]
        if len(previous) < 2:
            continue
        if sum(path.stat().st_size for path in previous) > 64 * 1024 * 1024:
            raise ValueError('Evidence container exceeds the bounded repacking limit')
        payload = b''.join(path.read_bytes() for path in previous)
        if len(payload) > 64 * 1024 * 1024:
            raise ValueError('Evidence container exceeds the bounded repacking limit')
        outputs = split_bytes(payload, data / (name + '.gz'))
        row['gzipParts'] = [str(path.relative_to(data)) for path in outputs]
        row['gzipSha256'] = hashlib.sha256(payload).hexdigest()
        for path in set(previous) - set(outputs):
            path.unlink()
    write_index(index_path, records)

    templates = data / 'templates'
    for index_path in sorted(templates.glob('*-closure-index.json')):
        index = json.loads(index_path.read_text())
        if 'bundle' in index:
            continue
        language = index_path.name.removesuffix('-closure-index.json')
        members, previous = [], []
        buffer = io.BytesIO()
        with tarfile.open(fileobj=buffer, mode='w') as archive:
            for number in range(1, index['parts'] + 1):
                original = f'{language}-closure-{number:02}.json.gz'
                names = index.get('splitParts', {}).get(original, [original])
                for name in names:
                    path = templates / name
                    if path.stat().st_size > 500 * 1024 or path.parent != templates:
                        raise ValueError('Unexpected template evidence member')
                    payload = path.read_bytes()
                    if buffer.tell() + len(payload) + 1024 > 64 * 1024 * 1024:
                        raise ValueError('Template evidence exceeds the bounded repacking limit')
                    info = tarfile.TarInfo(name)
                    info.size, info.mode, info.mtime = len(payload), 0o644, 0
                    archive.addfile(info, io.BytesIO(payload))
                    members.append({'name': name, 'bytes': len(payload),
                                    'sha256': hashlib.sha256(payload).hexdigest()})
                    previous.append(path)
        payload = buffer.getvalue()
        outputs = split_bytes(payload, templates / f'{language}-closure.tar')
        index['bundle'] = {
            'format': 'tar', 'bytes': len(payload),
            'sha256': hashlib.sha256(payload).hexdigest(),
            'parts': [path.name for path in outputs], 'members': members,
        }
        index_path.write_text(json.dumps(index, indent=2) + '\n')
        for path in previous:
            path.unlink()

    consolidate_loose_evidence(data)


def consolidate_loose_evidence(data):
    """Keep old, unreferenced evidence members below GitHub's file-count limit."""
    index_path = data / 'evidence-index.json'
    records = json.loads(index_path.read_text())
    name = 'runs/initial-loose-evidence.tar'
    if name in records:
        return
    referenced = {part for record in records.values() for part in record.get('gzipParts', [])}
    selections = {
        'runs': ['*.failed.log', '*.txt', '*.tsv', '*.zip'],
        'templates': ['*-tree.json', '*-open-issues.json'],
        'continuation-20261205': ['*.log'],
    }
    paths = sorted({path for directory, patterns in selections.items() for pattern in patterns
                    for path in (data / directory).glob(pattern)
                    if str(path.relative_to(data)) not in referenced})
    if not paths:
        return
    buffer, members = io.BytesIO(), []
    with tarfile.open(fileobj=buffer, mode='w') as archive:
        for path in paths:
            if not path.is_file() or path.is_symlink() or path.stat().st_size > 500 * 1024:
                raise ValueError('Unexpected loose evidence member')
            payload = path.read_bytes()
            if buffer.tell() + len(payload) + 1024 > 16 * 1024 * 1024:
                raise ValueError('Loose evidence exceeds the bounded transport')
            info = tarfile.TarInfo(str(path.relative_to(data)))
            info.size, info.mode, info.mtime = len(payload), 0o644, 0
            archive.addfile(info, io.BytesIO(payload))
            members.append({'name': info.name, 'bytes': len(payload),
                            'sha256': hashlib.sha256(payload).hexdigest()})
    payload = buffer.getvalue()
    packed = gzip.compress(payload, compresslevel=9, mtime=0)
    outputs = split_bytes(packed, data / (name + '.gz'))
    if gzip.decompress(b''.join(path.read_bytes() for path in outputs)) != payload:
        raise ValueError('Durable loose evidence bytes differ')
    records[name] = {'sha256': hashlib.sha256(payload).hexdigest(), 'bytes': len(payload),
                     'gzipSha256': hashlib.sha256(packed).hexdigest(),
                     'gzipParts': [str(path.relative_to(data)) for path in outputs], 'members': members}
    write_index(index_path, records)
    for path in paths:
        path.unlink()


if __name__ == '__main__':
    consolidate(DATA)
