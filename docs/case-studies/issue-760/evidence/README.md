# Evidence index

The GitHub Actions logs and artifacts were retrieved on 2026-11-30. The run IDs
are GitHub's database IDs and identify exact archived results. API snapshots
record the conclusion separately from the free-form job output.

| Path | Contents |
| --- | --- |
| `issue.json`, `issue-comments.json`, `subissues.json` | Original requirements and the full paginated comment and sub-issue responses. |
| `delivery/<run>.zip` | Original Actions log archive for each of the 19 consecutive October failures and the preceding success. |
| `delivery/<run>-state.zip`, `delivery/<run>-artifact-id.txt` | Original delivery-state artifact archive and its ID where available. Run 37991261861 published no delivery-state artifact. |
| `delivery/october-delivery-runs.json.gz` | Scheduled delivery run listings, October 1–12. |
| `delivery/<run>.log.gz` | Full `gh run view --log` output for the five latest scheduled main runs from the initial November investigation. |
| `releases/37999931681.zip.part-*`, `releases/38004133468.zip.part-*` | Original complete v1.24.0 preparation and tagged publication logs. Individual pieces are small enough for the repository's large-file check. |
| `releases/*-jobs.json`, `releases/october-*.json*` | Job listings and release run metadata linking the publication attempts and their source revisions. |
| `releases/v1.24.0.json`, `releases/*-1.24.0.json`, `releases/v1.24.0-http-status.tsv` | GitHub asset listing and public registry response bodies and status codes. Each registry returned HTTP 404. |
| `releases/v1.24.0-gate-input-tree.txt` | Git tree paths for the historical package and the two expected modern input roots. |
| `releases/46348204427-preflight.log.gz` | Full failed preflight job from the current v1.26.8 tagged release, after both JavaScript gates and the source audit succeeded. |
| `cancellation/` | October main release, Real Client Capture and Mutants cancellations, and PR #749 listings. The run archives preserve original logs, with empty ZIPs where GitHub retained none. Job and run metadata are gzip-compressed. |
| `hosted/` | Workflow fixture failure and passing follow-up, Dependency Review denial and passing comparison, JavaScript workflow admission failure, main and PR release audits, release terminology and coverage failures, cargo-deny and Actions CodeQL results, and the passing documentation scan. |
| `links/` | The first hosted Lychee failure report and the 19 URLs recovered by the retry. |
| `security/` | Initial Dependency Review denial, repository-level dependency graph enablement and verification, main branch rules, initial CodeQL alert inventory, and the crates.io sparse-index entries for the yanked SHA-2 release and its replacement. |
| `private-vulnerability-reporting.json` | Post-change repository setting returned by the GitHub API. |

From this directory, `sha256sum -c SHA256SUMS` verifies the listed evidence
files. Reassemble a release log with `cat releases/38004133468.zip.part-* >
/tmp/router-38004133468.zip`, then read the job files with `unzip -l` or
`unzip -p`. Use `gzip -dc` on an individual compressed text or JSON file.

The Actions archives contain GitHub's original masked log text. Current live
references and the evidence supporting each requirement are in the
[case study](../README.md).
