"""Read complete pinned workflow logs without executing repository code."""

import gzip
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / 'dev/log/issues/852/pulls/853/github/latest-workflow-runs.json'
DESTINATION = Path('/tmp/issue-852-main-log-audit')
WARNING = re.compile(rb'\b(?:[\w-]*warnings?|warn)\b|Unused model:|::error\b|\berror:|\[ERROR\]|No space left on device|Cache (?:(?:read|write) )?errors\s+[1-9]|\b[1-9]\d* (?:request|read|write) errors\b|Skipping file .+: File appears to be minified\.', re.I)
ANSI = re.compile(rb'(?:\x1b|\^\[)\[[0-?]*[ -/]*[@-~]')


def warning_record(line, number):
    text = ANSI.sub(b'', line)
    match = WARNING.search(text)
    if not match:
        return None
    preview = text if len(text) <= 4096 else text[:256] + b' ... ' + text[max(0, match.start() - 512):match.start() + 3072]
    record = {'line': number, 'text': preview.decode('utf-8', errors='replace').rstrip('\n')}
    if len(text) > 4096:
        record.update(excerpt=True, rawLineBytes=len(line), rawLineSha256=hashlib.sha256(line).hexdigest())
    return record


def main():
    DESTINATION.mkdir(exist_ok=True)
    records = []
    review_bytes = 0
    for row in json.loads(SOURCE.read_text()):
        run = row.get('latest_completed')
        if not run:
            continue
        record = {key: run[key] for key in ('id', 'head_sha', 'created_at', 'conclusion', 'html_url')}
        record.update(workflow=row['path'], matches=[])
        raw_hash = hashlib.sha256()
        packed = DESTINATION / f"{run['id']}.log.gz"
        error = DESTINATION / f"{run['id']}.download.stderr"
        count = size = 0
        with error.open('wb') as stderr, packed.open('wb') as output:
            process = subprocess.Popen(['gh', 'run', 'view', str(run['id']), '--repo',
                                        'link-assistant/router', '--log'], stdout=subprocess.PIPE, stderr=stderr)
            with gzip.GzipFile(filename='', fileobj=output, mode='wb', compresslevel=3, mtime=0) as archive:
                try:
                    while line := process.stdout.readline(4 * 1024 * 1024 + 1):
                        if len(line) > 4 * 1024 * 1024:
                            raise ValueError('Log line exceeds the bounded review size')
                        raw_hash.update(line)
                        archive.write(line)
                        count += 1
                        size += len(line)
                        finding = warning_record(line, count)
                        if finding:
                            review_bytes += len(finding['text'].encode())
                            if review_bytes > 16 * 1024 * 1024:
                                raise ValueError('Warning inventory exceeds the bounded review size')
                            record['matches'].append(finding)
                        if len(record['matches']) > 20000 or sum(item['gzipBytes'] for item in records) + output.tell() > 200 * 1024 * 1024:
                            raise ValueError('Log evidence exceeds the bounded collection size')
                except BaseException:
                    process.terminate()
                    process.wait()
                    raise
            status = process.wait()
        record.update(downloadExit=status, rawSha256=raw_hash.hexdigest(), rawBytes=size,
                      lines=count, gzipBytes=packed.stat().st_size)
        if status:
            record['downloadError'] = error.read_text()
        records.append(record)
        (DESTINATION / 'index.json').write_text(json.dumps(records, indent=2) + '\n')
        print(row['path'], run['id'], status, count, len(record['matches']), flush=True)
        if status:
            raise RuntimeError('Incomplete workflow log download')
        if sum(item['gzipBytes'] for item in records) > 200 * 1024 * 1024:
            raise ValueError('Aggregate evidence exceeds the bounded collection size')


def rescan_existing():
    """Reclassify retained bytes without downloading or running any workflow."""
    index = DESTINATION / 'index.json'
    records = json.loads(index.read_text())
    review_bytes = 0
    for row in records:
        digest, size, number = hashlib.sha256(), 0, 0
        matches = []
        with gzip.open(DESTINATION / f"{row['id']}.log.gz", 'rb') as stream:
            while line := stream.readline(4 * 1024 * 1024 + 1):
                if len(line) > 4 * 1024 * 1024:
                    raise ValueError('Log line exceeds the bounded review size')
                digest.update(line)
                size += len(line)
                number += 1
                finding = warning_record(line, number)
                if finding:
                    review_bytes += len(finding['text'].encode())
                    matches.append(finding)
                    if len(matches) > 20000 or review_bytes > 16 * 1024 * 1024:
                        raise ValueError('Warning inventory exceeds the bounded review size')
        if (digest.hexdigest(), size, number) != (row['rawSha256'], row['rawBytes'], row['lines']):
            raise ValueError('Retained log bytes changed')
        row['matches'] = matches
    index.write_text(json.dumps(records, indent=2) + '\n')
    print(f'Rescanned {len(records)} exact retained workflow logs')


if __name__ == '__main__':
    if sys.argv[1:] == ['--rescan']:
        rescan_existing()
    elif not sys.argv[1:]:
        main()
    else:
        raise SystemExit('Usage: collect-workflow-log-warnings.py [--rescan]')
