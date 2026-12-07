# Router CI/CD investigation

Issue [#867](https://github.com/link-assistant/router/issues/867) was opened on 2026-12-07 at 07:28 UTC. Its snapshot lists 19 runs and three failures. [PR #869](https://github.com/link-assistant/router/pull/869) started with a placeholder commit on top of `582cc91caca05060a022d0cee8122978d1d15c8d`, the immutable source for `v1.31.2`. The intake recorded zero issue comments, zero sub-issues, and zero PR conversations, inline comments, or reviews. The GitHub JSON files preserve those responses and the timeline and release records.

- [Findings, timeline, and requirement-to-evidence map](analysis.md)
- [Comparison of all six template trees and all 17 CI/CD practices](templates/comparison.md)
- [GitHub run identities](github/run-receipts.tsv), [archive digests](github/log-archive-receipts.tsv), [failure excerpts](github/excerpts/), and [release inventory](github/release-inventory-summary.tsv)
- [Exact merged-source delivery artifact](github/failing-delivery-state.json)
- [Exact public registry observations](github/public-registry-observations.tsv)
- [Maintainer follow-up on cancelling superseded PR runs](github/maintainer-feedback-7476128329.json)

The local case folder contains 32 historical GitHub attempt ZIPs, subsequent branch verification archives, failed-log exports, REST job inventories, the maintainer's screenshot, and the original template archives and recursive trees. Raw archives and live receipts are ignored by Git to keep binaries, repeated job output, and post-publication receipts out of the source commit. The tracked excerpts retain their original line numbers. Archive receipts include run ID, attempt, size, and SHA-256. GitHub regenerates log ZIPs at download time, so regenerated archive bytes can differ from the captured archive. The archived runs establish historical facts. PR verification needs separate receipts for the final head.

To retrieve an original run attempt again from GitHub:

```bash
case_dir=dev/log/issues/867/pulls/869
run_id=47742446624
attempt=1
mkdir -p "$case_dir/github/runs"
gh api "repos/link-assistant/router/actions/runs/$run_id/attempts/$attempt/logs" \
  > "$case_dir/github/runs/$run_id-attempt-$attempt.zip"
gh run view "$run_id" --repo link-assistant/router --attempt "$attempt" --log-failed \
  > "$case_dir/github/runs/$run_id-failed.log"
```

Each template SHA appears in [pins.txt](templates/pins.txt). The full trees, per-file CI source indexes, and archive hashes bind the comparison to those revisions. The ZIP and source archive files contain the original data. The excerpts and tables are selections from those originals.
