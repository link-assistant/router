"""Read-only annotation inventory for every pinned workflow and every check page."""

from concurrent.futures import ThreadPoolExecutor
import gzip
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / 'dev/log/issues/852/pulls/853'


def api(endpoint):
    result = subprocess.run(['gh', 'api', endpoint, '--paginate', '--slurp'],
                            check=True, text=True, capture_output=True)
    pages = json.loads(result.stdout)
    if not isinstance(pages, list):
        raise ValueError('Expected complete API pages')
    return pages


def collect(row):
    run = row.get('latest_completed')
    if not run:
        return {'path': row['path'], 'kind': row.get('kind', 'no completed main run')}
    suite = run['check_suite_id']
    pages = api(f'repos/link-assistant/router/check-suites/{suite}/check-runs?per_page=100')
    checks = [check for page in pages for check in page['check_runs']]
    for check in checks:
        if check['output']['annotations_count']:
            check['allAnnotations'] = [annotation for page in api(
                f"repos/link-assistant/router/check-runs/{check['id']}/annotations?per_page=100")
                for annotation in page]
            if len(check['allAnnotations']) != check['output']['annotations_count']:
                raise ValueError('Incomplete annotation collection')
    return {'path': row['path'], 'runId': run['id'], 'headSha': run['head_sha'],
            'createdAt': run['created_at'], 'conclusion': run['conclusion'], 'checks': checks}


def main():
    rows = json.loads((DATA / 'github/latest-workflow-runs.json').read_text())
    # Only network-bound reads overlap; never start tests or build processes.
    with ThreadPoolExecutor(max_workers=2) as pool:
        records = list(pool.map(collect, rows))
    payload = (json.dumps(records, indent=2) + '\n').encode()
    packed = gzip.compress(payload, mtime=0)
    if len(packed) > 480 * 1024:
        raise ValueError('Annotation evidence exceeds its bounded transport')
    (DATA / 'github/all-workflow-annotations.json.gz').write_bytes(packed)
    print(f'Collected {len(records)} workflow inventories, {len(payload)} raw bytes, {len(packed)} gzip bytes')


if __name__ == '__main__':
    main()
