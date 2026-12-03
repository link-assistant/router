# Router CI resource use

[Issue #850](https://github.com/link-assistant/router/issues/850) asks Router to stop running full CI for an issue-solver placeholder cleanup, select the right checks for other changes, investigate current failure signals, retain the evidence, and report shared defects to the templates. [PR #851](https://github.com/link-assistant/router/pull/851) tracks the implementation and its verification.

## Timeline

| UTC | Event | Evidence |
| --- | --- | --- |
| 2026-12-01 17:51 | The Auto Release job generated v1.27.0, then failed to push when another change moved main. | [Run 46698756739](https://github.com/link-assistant/router/actions/runs/46698756739), raw lines 288617–288634 |
| 2026-12-01 18:11 | A later CI run passed, but Linux Rust test caching failed while compressing debug output. | [Run 46705736234](https://github.com/link-assistant/router/actions/runs/46705736234), raw lines 282658–282663 |
| 2026-12-01 19:14 | Manual tagged packaging verified npm, PyPI and crates.io. Docker Hub accepted the write probe and denied cleanup, while GHCR returned a cleanup path outside the probe's allowed path. Packaging stopped. | [Run 46717569272, preflight job](https://github.com/link-assistant/router/actions/runs/46717569272/job/142916522768), raw job log lines 197–203 |
| 2026-12-02 17:42 | Scheduled delivery verification found partial publication for v1.27.0. | [Run 46934030529](https://github.com/link-assistant/router/actions/runs/46934030529), raw lines 4040–4052 |
| 2026-12-03 05:09 | The scheduled dependency audit failed for yanked `pin-project-lite` 0.2.18. | [Run 47039752409](https://github.com/link-assistant/router/actions/runs/47039752409), raw lines 3649–3667 and 4696 |
| 2026-12-03 07:37 | Release verification found v1.27.0 without assets. | [Run 47058814983](https://github.com/link-assistant/router/actions/runs/47058814983), raw lines 4115–4120 |
| 2026-12-03 15:22 | The 14 workflows for PR #844 head `822ed26a` were created and later all reported success. The release workflow retained a TypeScript artifact naming tested merge commit `633273d7`. | [Prior workflow inventory](evidence/runs-822ed26a.json), [artifact names](evidence/pr-844-artifacts.json), [tested commit parents](evidence/pr-844-tested-merge.json) |
| 2026-12-03 17:57 | Commit `92f58a9b` removed only the root `.gitkeep` created by the issue solver. It contained a single generated comment. A second set of 14 workflows was created. | [Commit receipt](evidence/revert-commit.json), [exact marker](evidence/issue-844-placeholder.txt), [run inventory](evidence/runs-92f58a9b.json) |
| 2026-12-03 19:06 | The initial draft of PR #851 added only the analogous issue-solver placeholder and created six workflow runs. | [PR #851 initial run inventory](evidence/runs-0aa0f2b2.json), [exact marker](evidence/issue-850-placeholder.txt) |
| 2026-12-03 19:42 | The cleanup run for PR #844 failed on macOS. The bounded diagnostic returned a timeout but exceeded the existing two-second cleanup limit for a stalled descendant process. | [macOS test job](https://github.com/link-assistant/router/actions/runs/47168243508/job/144524547293), raw lines 7720–7733 and 13167–13169 |
| 2026-12-03 20:07 | The cleanup release workflow finished. Its detector reported no code change. Coverage and Rust tests still ran on Linux, Windows and macOS. Only the macOS test job failed. | [Detector](https://github.com/link-assistant/router/actions/runs/47168243508/job/144517236735), [pipeline summary](https://github.com/link-assistant/router/actions/runs/47168243508/job/144545316338), complete workflow archive `run-47168243508.log` |
| 2026-12-03 20:20 | The cleanup's benchmark workflow passed. Its comparison job ran for roughly 14 minutes. | [Benchmarks](https://github.com/link-assistant/router/actions/runs/47168243582), archive `run-47168243582.log` |
| 2026-12-03 20:26 | The new release selector selected the full JavaScript gate for source candidate `9fd81a14`. It compared tested merge `99f7effb` against `8baa0ad3` and found 122 changed paths. | [Source selector](https://github.com/link-assistant/router/actions/runs/47190481106/job/144554280929), raw line 176 |
| 2026-12-03 20:43 | The earlier source checkpoint passed 39 of 40 tests in the manual policy suite. The 301st-path fixture omitted the Rust deletion from its new push and therefore reused the earlier result. The revised fixture checks the complete merge on opening and includes the deletion in the new push on synchronization. | [Hosted lint](https://github.com/link-assistant/router/actions/runs/47186982975/job/144556374972), raw lines 393–416 |

The old release workflow installed Rust to classify the diff after the JavaScript gate. Its test and coverage conditions required that detection succeed, so the two jobs still ran when that detector had no code changes to report. Workflow-native path filters on supplemental suites examined the cumulative PR, so a late cleanup still matched earlier code edits. Secret scanning also depended on JavaScript even though it runs a standalone Gitleaks binary.

The previous successful run's PR head SHA `822ed26a` differs from the checked merge SHA `633273d7`. That difference matters when main changes between pushes. Router's final merge of PR #844 retained the old base and had the placeholder as its only tree difference from the earlier tested merge. The [direct Git comparison](evidence/pr-844-direct-merge-tree.diff) records that deletion. The workflow list, Git objects, and complete raw snapshots are retained below.

## Requirements and decision record

| Requirement | Implementation | Verification required |
| --- | --- | --- |
| Avoid full CI for the example and an initial placeholder-only PR | Detect ordinary empty `.gitkeep` additions or removals and the exact generated root marker. Reuse an earlier successful workflow only after comparing its recorded tested merge tree to the current one. Run the independent introduced-history secret scan. | Regression for the exact archived marker and merge ancestry. Live workflow observations for an in-scope change and a real follow-up cleanup. |
| Select checks across all change types | Classify the complete synthetic merge and route each workflow by its inputs. Keep shared gate inputs, Cargo inputs, workflow files and unfamiliar roots conservative. Inspect all push commits from the previous successful event where available. Always run the core main release lane, scheduled checks, merge queue and manual dispatch. | Cases for source, docs, provider evidence, changelog, shared files, mixed changes, more than 300 paths, failed and missing proof, and a moved base. Check same-SHA Rust admission in the affected workflows. |
| Retain a required workflow status | Always create Workflow policy runs. The terminal check accepts either all four selected successes or a successful scope decision with all four downstream checks skipped. | Mutation tests for bypasses and the actual GitHub job statuses. |
| Diagnose and repair current warnings and both false verdicts | Remove debug `target` from the release test cache while keeping sccache and dependency caches. Use an atomic branch and tag update for the verified SHA in automatic and instant releases. Separate successful blob-upload initiation from best-effort cleanup. | Active JavaScript regressions, hosted release test run, and the next authorized tagged release. A new authorized tag is needed to verify release delivery with the updated lockfile. |
| Fix repeated dependency-audit failure | Main commit `680fc3ff` already updates all six lockfiles to the unyanked 0.2.19. Keep the yanked-dependency audit fatal. | Same-head dependency audit. [Lockfile fix](https://github.com/link-assistant/router/commit/680fc3ff053d5d85b0d499c752c55f2d3b23f245) |
| Fix the latest macOS failure | Signal the Unix process group directly through Rustix and apply the existing diagnostic deadline to both output readers. Update both standalone release scripts that include the source. | Run the existing 100 ms timeout and two-second cleanup assertion on macOS and Linux, plus a fixture where a successful parent leaves inherited pipes open. |
| Preserve data and improve unexplained fallback diagnostics | Keep the workflow diff origin, decision, compared SHA and previous run in the job summary. The repository variable `ROUTER_CI_SCOPE_TRACE=1` adds the failed evidence phase without paths, command stderr, or credentials. | Scope job summary and default-off behavior. |
| Report defects that also affect the templates | Compare current JS and Rust template source and submit reproducible reports about the layers they share. | Linked reports below. |

The initial option was to combine GitHub `paths-ignore` with a last-commit diff. GitHub evaluates only the first 300 paths in a workflow filter, and a skipped workflow may leave a required status pending. The last commit can also hide unchecked changes in an earlier commit. Comparing every PR against its exact merge result fixes those false negatives but repeats work for the #844 cleanup. Router combines full merge comparison with direct evidence of unchanged workflow inputs. This includes a verified late documentation edit for a compiled-code workflow while documentation checks still run. A previous head-level success, unavailable history, and expired artifacts each lead to the full relevant checks.

A workspace graph detector such as the Hive Mind guidance's npm workspace selection works well for independently owned packages. Router has shared Cargo locks, generated assets, provider evidence and native checks with explicit source contracts. This PR applies workflow-specific rules and treats unclassified paths conservatively. More precise per-crate selection would need a dependency and runtime-input inventory before checks could be skipped safely.

A central required workflow could dispatch other workflows, but would need additional permissions, retries and result binding across runs. Reusable read-only jobs leave existing workflow identities in place and use one sparse checkout per selected caller. They still consume a small runner allocation per caller. Time savings for the final PR depend on observed GitHub job results and are not inferred from the old backlog.

In the macOS failure, the launch and cleanup timings were absent. The source launched a separate `/bin/kill` after the deadline and then joined both blocking pipe readers without a deadline. Either wait could outlast the test bound. Rustix can signal the existing process group directly without starting a helper. The capture now returns a deadline error without waiting on pipe readers when the leader timed out, and applies the same deadline to output collection when the leader finished. The regression retains the original two-second assertion and prints the elapsed cleanup time on failure. [Job evidence](evidence/job-144524547293.json), [Rustix process-group signalling](https://docs.rs/rustix/1.1.6/rustix/process/fn.kill_process_group.html).

## Best-practice review

The comparison uses Hive Mind revision `284977c3f0849590c30807d2868b3a25262a44ec` and JS and Rust template revisions `8e72538d579d904aff818c2447fb3c2413d3a989` and `1d29f5541bce3fd47925c0b498937aee19776121`. [Hive Mind guidance](https://github.com/link-assistant/hive-mind/blob/284977c3f0849590c30807d2868b3a25262a44ec/docs/CI-CD-BEST-PRACTICES.md), [JS release template](https://github.com/link-foundation/js-ai-driven-development-pipeline-template/blob/8e72538d579d904aff818c2447fb3c2413d3a989/.github/workflows/release.yml), [Rust release template](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/blob/1d29f5541bce3fd47925c0b498937aee19776121/.github/workflows/release.yml).

| Principle | Router policy and result |
| --- | --- |
| 1. Relevant changes | Move classification ahead of the four-stage JavaScript gate and preserve draft fast checks, ready supplements, and complete merge validation. |
| 2. File size limits | Preserve the existing source limit and repository file-size lint. Archive large evidence below the generic pre-commit limit per part. |
| 3. Formatting | Preserve the existing JavaScript lint and Rust formatting checks for selected changes. |
| 4. Static analysis | Preserve TypeScript, Clippy, dependency audit, and CodeQL jobs. |
| 5. Fast-fail order | Start with Git and Actions metadata. The complete same-SHA JavaScript result still gates Rust work. |
| 6. Changeset versioning | Retain the changelog fragment check for code changes and include a patch fragment. |
| 7. Actual merge | Use base-to-merge for the current PR and compare the earlier tested merge tree before reusing its result. |
| 8. Pre-commit | Run the configured generic source checks manually, recording any unavailable tool without silently bypassing an installed hook. |
| 9. Release automation | Keep the core main and tagged release lanes and make the verified branch and tag write atomic in both release entry points. |
| 10. Concurrency | Preserve existing queues and same-SHA requirements. Superseded main candidates leave fragments for the next current run. |
| 11. Secret detection | Scan introduced Git history independently, including changes reverted before the final tree. |
| 12. Documentation validation | Route docs and public links to their own checks. Keep Router's embedded provider reference material in runtime scope. |
| 13. Native container builds | Preserve native matrix runners and select them for matching Docker, source and shared inputs. |
| 14. Workflow lint | Keep the required status stable and retain actionlint, zizmor and tooling tests for relevant changes. |
| 15. Dependency audit | Preserve on-PR, main and scheduled enforcement and record the inherited lockfile fix. |
| 16. Publishing preflight | Keep real write probes and anonymous GHCR visibility checks. Report cancellation separately from write access. |
| 17. External state | Make selector fallback visible and preserve fatal dependency, publication, and provenance checks. Remove the evidenced redundant archive. |

Other primary references cover [Git raw diff records](https://git-scm.com/docs/git-diff), [GitHub's path comparison and limits](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#git-diff-comparisons), [required status checks](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks), and [OCI blob uploads and cancellation](https://github.com/opencontainers/distribution-spec/blob/main/spec.md#pushing-blobs).

GitHub's push receipt also reported four default-branch dependency alerts. Each belongs to the preserved `formal-ai` package manifest captured in the issue #759 research archive and lists DOMPurify 3.4.16. The operational dependency audit uses an explicit list of Router and CI lockfiles that excludes this historical manifest. Updating the captured bytes would invalidate the source evidence. The [alert inventory](evidence/default-open-dependabot-alerts.jsonl) preserves the distinction between the archived snapshot and the production dependency audit.

The existing v1.27.0 prerelease has no assets. Its immutable source `e1cb680a` still contains the yanked dependency. Retrying the old tag on today's audit cannot verify the lockfile fix or the new preflight. Evidence for a complete release requires a later authorized release from reviewed source. The scheduled provenance and delivery checks continue to fail if the latest release remains incomplete. [Release API receipt](evidence/release-v1.27.0.json), [tag source receipt](evidence/v1.27.0-source.json).

## Template reports

- Verified merge evidence in the [JavaScript template](https://github.com/link-foundation/js-ai-driven-development-pipeline-template/issues/335) and [the existing Rust scope issue](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/issues/272#issuecomment-7389853626).
- Separate registry write and cleanup outcomes in the [JavaScript template](https://github.com/link-foundation/js-ai-driven-development-pipeline-template/issues/334) and [Rust template](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/issues/289).
- [Duplicate Rust cache output](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/issues/291) and [atomic release publication](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/issues/290).

## Evidence and verification

The [evidence index](evidence/README.md) records how to restore the complete logs and locate the baseline. This source checkpoint was prepared without executing local tests, compilation or translation. Hosted check results and publication recovery remain pending.
