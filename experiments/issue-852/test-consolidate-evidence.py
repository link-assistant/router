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
WARNING_SPEC = importlib.util.spec_from_file_location('warnings_inventory', Path(__file__).with_name('collect-workflow-log-warnings.py'))
WARNINGS = importlib.util.module_from_spec(WARNING_SPEC)
WARNING_SPEC.loader.exec_module(WARNINGS)


class EvidenceTransport(unittest.TestCase):
    def test_loose_records_keep_complete_names_bytes_and_existing_part_references(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'runs').mkdir()
            (root / 'templates').mkdir()
            (root / 'continuation-20261205').mkdir()
            originals = {'runs/old.failed.log': b'original failure\n', 'runs/empty.failed.log': b'',
                         'templates/js-tree.json': b'{"tree":[]}\n',
                         'continuation-20261205/focused-node.log': b'original passing cases\n'}
            for name, payload in originals.items():
                (root / name).write_bytes(payload)
            retained = root / 'runs/retained.zip'
            retained.write_bytes(b'original directly referenced part')
            original_record = {'gzipParts': ['runs/retained.zip'], 'sha256': 'original'}
            (root / 'evidence-index.json').write_text(json.dumps({'original': original_record}))
            MODULE.consolidate_loose_evidence(root)
            index = json.loads((root / 'evidence-index.json').read_text())
            self.assertEqual(index['original'], original_record)
            self.assertTrue(retained.exists())
            record = index['runs/initial-loose-evidence.tar']
            packed = b''.join((root / part).read_bytes() for part in record['gzipParts'])
            raw = gzip.decompress(packed)
            self.assertEqual(hashlib.sha256(raw).hexdigest(), record['sha256'])
            self.assertEqual(hashlib.sha256(packed).hexdigest(), record['gzipSha256'])
            with tarfile.open(fileobj=io.BytesIO(raw), mode='r:') as archive:
                self.assertEqual(set(archive.getnames()), set(originals))
                for member in record['members']:
                    expected = originals[member['name']]
                    self.assertEqual(archive.extractfile(member['name']).read(), expected)
                    self.assertEqual(member['bytes'], len(expected))
                    self.assertEqual(member['sha256'], hashlib.sha256(expected).hexdigest())
                    self.assertFalse((root / member['name']).exists())
            MODULE.consolidate_loose_evidence(root)
            self.assertEqual(json.loads((root / 'evidence-index.json').read_text()), index)

    def test_native_and_cli_escaped_warning_colors_remain_visible(self):
        for prefix, suffix in [(b'\x1b[33m', b'\x1b[0m'), (b'^[[33m', b'^[[0m')]:
            raw = b'job\tstep\t2026-12-04T00:00:00Z ' + prefix + b'warning' + suffix + b': dependency problem\n'
            row = WARNINGS.warning_record(raw, 42)
            self.assertEqual(row['line'], 42)
            self.assertTrue(row['text'].endswith('warning: dependency problem'))
        self.assertIn('Warnings:', WARNINGS.warning_record(b'Warnings:\n', 1)['text'])
        self.assertIn('Unused model: DoctorReport', WARNINGS.warning_record(b'  - Unused model: DoctorReport\n', 2)['text'])
        # Exact receiving-log shape: the filename has no warning/error keyword.
        skipped = b'[build-stderr] Skipping file /workspace/tools/translation/active-source.mjs: File appears to be minified.\n'
        self.assertIn('active-source.mjs', WARNINGS.warning_record(skipped, 3)['text'])
        self.assertIsNone(WARNINGS.warning_record(b'[build-stdout] Done extracting active-source.mjs (4 ms)\n', 4))

    def test_large_warning_lines_keep_identity_and_bounded_review_context(self):
        raw = b'job\t' + b'x' * 10000 + b' warning: diagnostic\n'
        row = WARNINGS.warning_record(raw, 9)
        self.assertTrue(row['excerpt'])
        self.assertEqual(row['rawLineSha256'], hashlib.sha256(raw).hexdigest())
        self.assertEqual(row['rawLineBytes'], len(raw))
        self.assertIn('warning: diagnostic', row['text'])
        self.assertLess(len(row['text']), 4096)

    def test_nonzero_cache_counters_remain_visible_in_both_report_formats(self):
        # The current reporter prints counts before their labels; the pinned
        # client's original text report puts labels before the counts.
        for raw in [b'Cache write errors 10\n', b'Cache read errors 3\n',
                    b'##[notice]60% hits (1108 hits, 748 misses), 0 request errors, 0 read errors, 1 write errors\n',
                    b'L0 (disk): 518 hits, 748 writes, 12 write errors\n',
                    b'0% hits (0 hits, 0 misses), 2 request errors, 0 read errors, 0 write errors\n',
                    b'0% hits (0 hits, 0 misses), 0 request errors, 4 read errors, 0 write errors\n']:
            self.assertEqual(WARNINGS.warning_record(raw, 17), {'line': 17, 'text': raw.decode().rstrip('\n')})
        for raw in [b'Cache errors 0\n', b'Cache write errors 0\n', b'Cache read errors 0\n',
                    b'60% hits (1108 hits, 748 misses), 0 request errors, 0 read errors, 0 write errors\n',
                    b'L1 (ghac): 590 hits, 0 writes, 0 write errors\n']:
            self.assertIsNone(WARNINGS.warning_record(raw, 18))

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
            history = b'{"originalSha":"unchanged","allPages":[1,2]}\n'
            (root / 'runs/original-api.json').write_bytes(history)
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
            history_index = json.loads((root / 'evidence-index.json').read_text())['runs/historical-run-metadata.tar']
            history_tar = gzip.decompress(b''.join((root / name).read_bytes() for name in history_index['gzipParts']))
            self.assertEqual(hashlib.sha256(history_tar).hexdigest(), history_index['sha256'])
            with tarfile.open(fileobj=io.BytesIO(history_tar), mode='r:') as archive:
                self.assertEqual(archive.getnames(), ['original-api.json'])
                self.assertEqual(archive.extractfile('original-api.json').read(), history)
            self.assertFalse((root / 'runs/original-api.json').exists())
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
