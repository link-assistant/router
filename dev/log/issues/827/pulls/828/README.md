# CI/CD investigation for Router #827

This directory records the baseline, release chronology, root causes, requirements, template comparison, and verification for [issue #827](https://github.com/link-assistant/router/issues/827) and [PR #828](https://github.com/link-assistant/router/pull/828).

- [Investigation and acceptance criteria](INVESTIGATION.md)
- [Six-template and Hive Mind comparison](TEMPLATE-COMPARISON.md)
- [Issue and PR snapshots](github/)
- [Run and job metadata](runs/)
- [Raw-log checksums](runs/SHA256SUMS)
- [Template issue reports](reference/template-reports.tsv) and [PHP generator report](reference/openapi-report.url)

The full public run logs are compressed under `runs/` in the investigation workspace. They are kept outside Git because the raw logs are large and can contain step output unsuitable for republishing. Each run metadata record gives its source URL and exact head SHA. To recover a baseline log locally, set `RUN_ID` to its numeric GitHub Actions run ID and run from this directory:

```bash
set -o pipefail
gh run view "$RUN_ID" --repo link-assistant/router --log | gzip -n -c > "runs/$RUN_ID.log.gz"
```

Use `gzip -dc` with the line range in the investigation to review the original output. GitHub can change log formatting or expiration. The checksums identify the downloaded copies.

For a `.failed.log.gz` entry, use `--log-failed` in place of `--log` and preserve the `.failed.log.gz` suffix. Line references for that file use the failed-job stream.

For a `.zip` entry in the checksum index, recover the original Actions archive with `gh api "repos/link-assistant/router/actions/runs/$RUN_ID/logs" > "runs/$RUN_ID.zip"`. List job and step names with `unzip -Z1` and read a selected member with `unzip -p`.

The `reference/` directory stores the recursive tree inventories and immutable pins of all six templates. Their complete source archives and the extracted workflow and CI script directories are available in the investigation workspace.
