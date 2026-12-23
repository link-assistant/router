# CI/CD investigation for Router 907

[Issue](https://github.com/link-assistant/router/issues/907) · [Pull request](https://github.com/link-assistant/router/pull/908)

## Scope and evidence

The issue asked for a review of false positive and false negative results, warnings and errors across 21 runs, comparison of every template tree and CI file, adoption of applicable template and Hive Mind practices, and upstream reports for shared problems. It requested one PR. The initial snapshots contain no additional issue comments, required sub-issues, reviews or inline requests. The snapshot of the draft PR predates the changes. No credentials, paid inference, release edits or tag moves are necessary to replay the regression cases.

| Requirement | Evidence and decision |
| --- | --- |
| Inspect every run and identify failed and skipped work | `runs.tsv` contains IDs, UTC times, SHA, event, workflow, conclusion and attempt. `raw/` contains the 210 job outcomes and failing step names. There were 16 successful, four failed and one skipped workflow. |
| Inspect warnings, errors and false alarms | `annotations.tsv` records job, severity, step and message. `diagnostics.txt` indexes the two test streams and failure markers. There were no warning annotations. The six deployment/model fixture warnings in each of the test and coverage jobs are intentional. The cache notices report zero errors. |
| Detect false passes | Require named client cases, matching installed versions, selected SHA, target and skip evidence. Require nonempty uploads in recovery, delivery and release checks. Keep release inventory failure independent of a successful latest provenance job. |
| Address false failures | Remove cold connection setup from the lockout interval, accept the observed display name, recheck suspect inventory rows, identify confirmed runner starvation separately from executed failures. |
| Compare all six templates and apply the guide | See [comparison](templates.md) and `trees/`. Prior related reports and newly filed issues are indexed in `template-issues.tsv` and `upstream.txt`. |
| Verify and preserve the fix on one branch | See `focused.txt`, the workflow policy tests and the gated native tests. Historical recovery is blocked as detailed below. |

### Reading the logs

Run `zcat runs/51233775441-*.log.gz | sed -n '9537,9540p'` in this directory, substituting a run number and inclusive line range from `streams.tsv`. The table records the SHA-256 of each original job file and its name. Streams are in archive order, which can differ from timestamp order. Numbered gzip parts keep individual files below the repository limit. The job-level text includes the steps. Per-step duplicates and runner system metadata are excluded. Credential-shaped headers and signed query strings are filtered. Run 51236995977 has an empty archive. Its only job correctly skipped because the upstream event was a main push and the controller handles failed tagged dispatches.

The real-client artifact IDs and sizes are in `artifacts.tsv`. The matching result JSON and compressed capture logs retain the observed versions and outcomes. `codex.txt` is a readable rendering of the failing capture. The TypeScript deadline archive contributes its raw TAP and error logs. The older source run 36764352534 is included separately from the 21 issue runs. GitHub returned 410 for 32949273299.

## Sequence, reproduction and resolution

1. **August 14–September 30, 2026.** Seven historical stable releases have empty asset lists. Archived step records explain why each publication stopped. See the table below.
2. **December 7.** Run 47872204909 passed the JavaScript gate. The Keychain job was cancelled without a runner or any steps. GitHub recorded capacity notices and an explicit acquisition failure. See `keychain.json` and `keychain.txt`. Commit a1778343f subsequently retired this macOS check from active CI. Keep Linux validation and protected Darwin packaging. Scheduled incidents now link a job only when an empty runner, zero steps and the exact failure annotation agree. Retain all other failures and avoid retrying executed jobs or cancelled work blindly.
3. **December 22.** Run 51078379360 failed inventory at lines 3112 and 3158. Latest provenance succeeded. Reconciliation reported seven blocked stable releases, recorded in `blocked.txt`. Exact tag reads in `history.tsv` confirmed zero assets for every page. Reproduce with `gh api repos/link-assistant/router/releases/tags/v1.15.0 --jq '.assets | length'` and repeat for the other six tags. The legacy matrices require 54 files (two sets of 12 and five of six). Recovery and verification now use positive integer sizes. Suspect list rows receive bounded exact-tag reads. A 404 cannot clear an existing gap. The scheduled incident includes affected tags and the remediation.
4. **December 23, 03:02 UTC.** Main 84e446206 started the client and pipeline runs. Run 51233775160 failed at line 4050. In `codex.txt` lines 84–85 the 0.180.0 TUI had already loaded but displayed `GPT-5.6Codex` beside its prompt. The predicate waited for a wire slug. [Codex display-name tests](https://github.com/openai/codex/blob/cc8ab2ea5654c15673ca3095fee461c88429a0c3/codex-rs/tui/src/chatwidget/tests/model_display_name_tests.rs) separate rendering from model identity. Pin this regression alongside the earlier workspace-discovery release. Accept either footer, then require the exact alternate model and xhigh in the actual loopback request. Keep the moving-version lane.
5. **03:20 UTC.** Run 51233775441 lines 9527, 9537–9540 and 13912 show a 401 instead of 429 on the second unauthenticated attempt. The coverage run passed the same test. The first HTTP failure started a one-second window before the first TLS handshake. An expired window explains the result and is reproduced with the JavaScript clock. The original log lacks per-request timing, so this explanation remains an inference. Warm and drain both authenticated requests before the two failures. Keep the same threshold, expiry and retry header assertions. Set `ROUTER_LOCKOUT_TEST_TRACE=1` for elapsed times in the native regression. No production authorization change.
6. **03:22 UTC.** Publication was correctly gated by the failing prerequisite. The subsequent controller skip is expected. The other 16 successful workflows and event/commit boundaries are in the run index. None establishes that these two failed targets passed.

### Historical publication failures

Each immutable version commit identifies a single parent on main. The December 23 [parent jobs](parent-publications.tsv) match the run and job IDs in the [earlier step records](archived-steps.tsv) extracted from the [archived API responses](../../../857/pulls/858/github/historical-jobs). The five earliest runs now return empty step arrays. This explains the five missing source links in `blocked.txt`. The updated report can link one matching interrupted main push when its Auto Release job succeeded but its steps are unavailable. Only the version step can verify a legacy source run. The diagnostic link grants no authority to retry a release.

| Stable versions | Where publication stopped | Evidence and correction |
| --- | --- | --- |
| v0.72.0, v0.74.0, v0.75.0, v0.76.0 | Both architectures failed in the SBOM packaging step. | Each workflow supplied a filename ending in `.json` to a generator that appends the extension. The [v0.76.0 log](../../../184/pulls/185/ci-logs/ci-cd-pipeline-31883615151.log#L21092) confirms the expected file was absent at lines 21092 and 24968. The same cause for the earlier three is inferred from the identical step and source. [PR 185](https://github.com/link-assistant/router/pull/185) corrected the basename. |
| v0.73.0 | Run 31866291060 was cancelled during release creation. Publication was cancelled too. | [The earlier investigation](../../../184/pulls/185/analysis.md) records the release page backfill. PR 185 restricted cancellation to PRs. |
| v0.116.0 | Release creation failed in run 32949273299 and binary publication was skipped. | [PR 325](https://github.com/link-assistant/router/pull/325) records an oversized body and HTTP 422. [PR 326](https://github.com/link-assistant/router/pull/326) added release page backfill. |
| v1.15.0 | Run 36764352534 reached upload, where all four runners lacked `rust-script`. | Lines 3512, 5534, 7547 and 9556 of the retained stream. [The setup fix](https://github.com/link-assistant/router/commit/6364393c963b15f682486f4f2eca6be4496280dc) installs that tool in the native jobs. |

The historical `publish-release-artifacts` jobs created files in the runner's local `dist` directory for direct upload. Crates.io received source and the container workflows built their own images. Neither path retained copies of those native archives. The [September attestation bundles](../../../878/pulls/879/native-bundles.json) identify the twelve expected subjects. A candidate for restoration still needs signature, workflow identity, revision and digest verification. Earlier jobs that stopped before producing all files may have no originals to recover.

### Remaining historical evidence

[Scheduled incident 839](https://github.com/link-assistant/router/issues/839) remains actionable. Neither the empty artifact collection for 32949273299 nor the Docker build records and coverage for 36764352534 provide the required platform archives, SBOMs and checksums. The recorded lockfile findings prohibit replaying those immutable sources under the current audit. [GitHub limits reruns to 30 days](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs). A new patch can deliver current code but cannot establish historical provenance. Recovery requires original verifiable payloads from a trusted archive, validation against the exact tagged commit and publication receipts, upload of only missing files, then another full inventory and provenance pass. Do not waive these tags, substitute today's builds or close the incident based on the latest tag.

## Regression evidence

The focused Node command below passed 83 cases, including all seven original client artifacts, six accepted and one rejected. The pinned full job has 21 required offline captures. Filtered Claude and Codex jobs each require five. Host credential checks and absent optional tools are separate. A green process exit alone cannot establish that the named tests ran.

```sh
node --test --test-concurrency=1 experiments/issue-907/*.test.mjs \
  experiments/issue-857/{historical-releases,release-run-receipts}.test.mjs \
  experiments/issue-760/report-scheduled-workflow.test.mjs \
  experiments/issue-865/release-recovery.test.mjs \
  js/test/native-management-access.test.mjs scripts/test/ci-scope.test.mjs
```

The existing gated jobs run the native management test, Codex selector and Rust release-script cases. No Rust tool was run locally. The focused result does not certify CI, translation parity, historical release recovery or a credentialed tier.

## Additional dependency warning on push

GitHub reported [GHSA-q54r-jf2p-rfr2](https://github.com/advisories/GHSA-q54r-jf2p-rfr2) for the CI-only cargo-semver-checks lock. The 0.51.0 tool pulled gix 0.85.0. The [published 0.52.0 archive](https://crates.io/crates/cargo-semver-checks/0.52.0) requires patched gix 0.90.0. Its SHA-256 matched the crates.io index (`2f944dd6f5bc545c207bd3380f3175f1ee61e4bcf7a6c363b4bf9c8983422101`). The replacement uses that published lock, retaining compatible refreshed pins from Router's audited CI locks, including the Serde fixes and the existing faster-hex source patch. The unused heapless, hash32 and byteorder entries drop with that patch. Hosted dependency audit and locked installation remain required.

## PR verification

[Lint job 158444741712](https://github.com/link-assistant/router/actions/runs/51289882336/job/158444741712) on 57b619a82 failed at lines 1361–1375. See the extract under `pr-checks/`. Clippy treats `pub(super)` directly below the crate root as redundant crate visibility. The helper now uses the same `pub` spelling as the neighboring private test modules. The module stays private and no lint is suppressed.

The same PR head was tested on merge commit 89e073fdd6eff437e071712caa7cc1012ec0c829. [Ubuntu tests](https://github.com/link-assistant/router/actions/runs/51289882336/job/158447563666) passed both live listener lockout and footer cases at lines 8577 and 8951. [Codex 0.180.0](https://github.com/link-assistant/router/actions/runs/51289882317/job/158447160378) passed all five offline captures and the new footer test. The result and log in `pr-checks/` are from artifact 17645527274. The other five real-client jobs passed, including the full 21-capture matrix. The [locked semver installation and compatibility check](https://github.com/link-assistant/router/actions/runs/51289882317/job/158443819510) and the [dependency audit](https://github.com/link-assistant/router/actions/runs/51289882336/job/158444741675) passed. CodeQL initially reported absent configurations while those two analyses ran. All four analyses finished and the final check reported no new alerts.

[Pipeline 51289882336](https://github.com/link-assistant/router/actions/runs/51289882336) completed at 09:24 UTC with only the Clippy failure. The combined log extract records both successful executions of the listener test, including the instrumented coverage run at line 19307. Workflow policy, Security, Fuzz and Secret scan all passed at that head. These results precede the visibility correction.

### Additional archive search

On December 23 at approximately 09:27 UTC I enumerated all release pages for the missing names and found no misplaced files. The seven tag commit searches returned ten other runs. See `other-runs.tsv` and `other-artifacts.tsv` for their jobs and retained artifact names. Each delivery-state archive is only 512 bytes. The paginated repository-wide index in `artifact-index.tsv.gz` records 6,978 rows by name, workflow head SHA, run ID and expiration status. None supplied the historical payloads. The September logs contain successful build attestations, for example [Linux amd64](https://github.com/link-assistant/router/attestations/51594982), but the digests cannot reconstruct the missing bytes.

### Dependency review at a67364408

[Dependency Review](https://github.com/link-assistant/router/actions/runs/51297452410/job/158474854640) passed but warned on line 98 of `pr-checks/158474854640.log.gz`. The semver tool upgrade added winreg 0.56.0 via gix-path 0.14.2. The November 30 [OpenSSF assessment](https://api.scorecard.dev/projects/github.com/gentoo90/winreg-rs) was 2.8 against a threshold of 3. See `pr-checks/winreg.json` and [upstream report 87](https://github.com/gentoo90/winreg-rs/issues/87). The assessment concerns project practices and found no explicit job-level token write grants.

The semver tool keeps gix 0.90.0. Its compatible gix-command 0.12.1 and gix-config-value 0.21.1 allow gix-path 0.14.1, where winreg is a Windows test dependency only. All three archive SHA-256 values matched the crates.io index records in `pr-checks/crates.jsonl`. This selection for the Linux semver job forgoes the newer [path discovery optimizations](https://github.com/GitoxideLabs/gitoxide/blob/541b4db0a59644b617a8b706b83af23e0b17f7f3/gix-path/CHANGELOG.md). The existing cargo-audit lock requires newer companion versions through gix-prompt 0.19.2, and rust-script has its own Windows dependency. Neither lock changed in the PR. Keep the original review threshold, audit and hosted locked install.
