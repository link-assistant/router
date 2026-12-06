# Evidence index

The six failed-job logs are complete GitHub Actions job downloads, compressed
without changing their contents. The run summaries and compressed job
inventories record the event, commit, job conclusions and every reported
step. The three delivery JSON files are the original uploaded
`delivery-state` artifacts.

| Workflow run | Failed job | Primary error in the uncompressed job log |
| --- | --- | --- |
| [47498266287](https://github.com/link-assistant/router/actions/runs/47498266287) | [145616629458](job-145616629458.log.gz) | Lines 1221–1222, five missing secrets |
| [47506581123](https://github.com/link-assistant/router/actions/runs/47506581123) | [145643634533](job-145643634533.log.gz) | Lines 1213–1214, five missing secrets |
| [47565909944](https://github.com/link-assistant/router/actions/runs/47565909944) | [145835378914](job-145835378914.log.gz) | Lines 1305–1306, five missing secrets |
| [47511850813](https://github.com/link-assistant/router/actions/runs/47511850813) | [145649568472](job-145649568472.log.gz) | Line 1350, no successful delivery for the revision |
| [47559443739](https://github.com/link-assistant/router/actions/runs/47559443739) | [145798007678](job-145798007678.log.gz) | Line 1346, no successful delivery for the revision |
| [47594861403](https://github.com/link-assistant/router/actions/runs/47594861403) | [145910214816](job-145910214816.log.gz) | Line 1338, no successful delivery for the revision |

Two complete tagged macOS job logs are copies of the previous investigation's
archives. The [v1.29.0 job](v1.29.0-macos-lifecycle-144928435803.log.xz) shows
the green result after the remote check skipped. The [v1.30.0 job](v1.30.0-tagged-macos-lifecycle-145112134796.log.xz)
and [latest stable metadata](latest-stable-at-investigation.json) establish
the last known release before the affected pushes. The [prior configuration
receipt](prior-qa-config-receipt.json) contains secret-name counts only.
The [source issue](issue-855.json), [comments](issue-855-comments.json),
[sub-issues](issue-855-sub-issues.json) and [timeline](issue-855-timeline.json)
were collected through the GitHub API.

Verify archive integrity and inspect the original lines from this directory.

```bash
sha256sum --check archives.sha256
gzip -dc job-145835378914.log.gz | nl -ba | sed -n '1299,1306p'
xz -dc v1.29.0-macos-lifecycle-144928435803.log.xz | nl -ba | sed -n '627,661p'
```

GitHub serves the original logs at each run URL. The source endpoint used
for the complete affected job logs was
`gh api repos/link-assistant/router/actions/jobs/JOB_ID/logs --allow-escape-sequences`.
