#!/usr/bin/env python3
"""Read-only default-branch workflow evidence; never infer status from ordering alone."""
import json
from pathlib import Path
import subprocess

root = Path('dev/log/issues/852/pulls/853')
workflows = json.loads((root / 'github/workflows.json').read_text())['workflows']
current = {str(path): path for path in Path('.github/workflows').glob('*.yml')}
records = []
for workflow in workflows:
    path = workflow['path']
    if path not in current:
        continue
    if path.endswith(('javascript-first.yml', 'javascript-manual-development.yml')):
        records.append({'path': path, 'kind': 'reusable; results belong to callers'})
        continue
    result = subprocess.run(['gh', 'api', f"repos/link-assistant/router/actions/workflows/{workflow['id']}/runs?branch=main&per_page=5", '--paginate', '--slurp'], check=True, text=True, capture_output=True)
    pages = json.loads(result.stdout)
    runs = [run for page in pages for run in page['workflow_runs']]
    latest = next((run for run in runs if run['status'] == 'completed'), None)
    record = {'path': path, 'latest_completed': latest, 'pending': [run for run in runs if run['status'] != 'completed']}
    records.append(record)
    if latest and latest['conclusion'] not in ['success', 'skipped']:
        destination = root / 'runs' / f"{latest['id']}-latest.log"
        with destination.open('w') as log:
            fetched = subprocess.run(['gh', 'run', 'view', str(latest['id']), '--repo', 'link-assistant/router', '--log'], stdout=log, stderr=subprocess.PIPE, text=True)
        record['log_path'] = str(destination)
        record['log_download_error'] = fetched.stderr if fetched.returncode else None
    (root / 'github/latest-workflow-runs.json').write_text(json.dumps(records, indent=2) + '\n')
    print(path, latest['id'] if latest else 'never completed', latest['conclusion'] if latest else '', flush=True)
