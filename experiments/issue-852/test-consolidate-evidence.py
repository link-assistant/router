"""Independent byte-preservation regression for the evidence transport only."""

import gzip
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest

SPEC = importlib.util.spec_from_file_location('consolidate', Path(__file__).with_name('consolidate-evidence.py'))
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class EvidenceTransport(unittest.TestCase):
    def test_exact_payloads_names_and_import_ancestry_survive_repacking(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'runs').mkdir()
            templates = root / 'templates'
            templates.mkdir()
            raw = b'original log\n' * 100
            packed = gzip.compress(raw, mtime=0)
            (root / 'runs/log.gz.part01').write_bytes(packed[:10])
            (root / 'runs/log.gz.part02').write_bytes(packed[10:])
            (root / 'evidence-index.json').write_text(json.dumps({'runs/log': {
                'sha256': hashlib.sha256(raw).hexdigest(), 'bytes': len(raw),
                'gzipParts': ['runs/log.gz.part01', 'runs/log.gz.part02'],
            }}))
            original = {}
            for number in (1, 2):
                name = f'js-closure-{number:02}.json.gz'
                original[name] = gzip.compress(json.dumps({'sources': {
                    f'src/{number}.mjs': "import { originalBinding } from './original.mjs';\n",
                }}).encode(), mtime=0)
                (templates / name).write_bytes(original[name])
            (templates / 'js-closure-index.json').write_text(json.dumps({'parts': 2, 'textFiles': 2}))
            MODULE.consolidate(root)
            index = json.loads((root / 'evidence-index.json').read_text())['runs/log']
            self.assertEqual(packed, b''.join((root / name).read_bytes() for name in index['gzipParts']))
            bundle = json.loads((templates / 'js-closure-index.json').read_text())['bundle']
            payload = b''.join((templates / name).read_bytes() for name in bundle['parts'])
            self.assertEqual(hashlib.sha256(payload).hexdigest(), bundle['sha256'])
            with tarfile.open(fileobj=io.BytesIO(payload), mode='r:') as archive:
                self.assertEqual(archive.getnames(), list(original))
                for name, expected in original.items():
                    self.assertEqual(archive.extractfile(name).read(), expected)
            MODULE.consolidate(root)  # Stable on a second invocation.
            self.assertEqual(json.loads((templates / 'js-closure-index.json').read_text())['bundle'], bundle)
            for path in root.rglob('*.part*'):
                self.assertLessEqual(path.stat().st_size, 500 * 1024)


if __name__ == '__main__':
    unittest.main()
