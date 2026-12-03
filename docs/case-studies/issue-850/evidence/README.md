# Evidence index

The `runs-*.json` files retain workflow run inventories. The `jobs-*.json` files retain job and step statuses and timestamps selected through the paginated Actions API. Queued and in-progress runs are baseline snapshots. GitHub did not have complete logs for those runs at collection time. `pr-844-artifacts.json` retains public artifact metadata for the previous green release workflow. The two placeholder files retain the exact bytes as committed.

The compressed snapshots under `logs/` were obtained using `gh run view --log` for the relevant completed release, security, service, and scheduled check runs, and `gh run view --job --log` for the decisive tagged preflight. Very large logs are split into ordered parts so each tracked file fits the repository's pre-commit limit. From the repository root, restore a log to a temporary file with, for example:

```bash
cat docs/case-studies/issue-850/evidence/logs/run-47058814983.log.gz.* |
  gzip -dc > /tmp/router-850-run-47058814983.log
sha256sum /tmp/router-850-run-47058814983.log
```

Compare the digest to `logs/uncompressed.sha256`. The case-study line numbers refer to restored data.
