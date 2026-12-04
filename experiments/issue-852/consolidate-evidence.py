"""Consolidate evidence byte fragments without changing their original payloads."""

import hashlib
import io
import json
from pathlib import Path
import tarfile

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / 'dev/log/issues/852/pulls/853'
LIMIT = 480 * 1024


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
    index_path.write_text(json.dumps(records, indent=2) + '\n')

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


if __name__ == '__main__':
    consolidate(DATA)
