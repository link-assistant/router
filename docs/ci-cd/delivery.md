# Merged-source delivery

PR checks and a merge do not establish publication. The read-only delivery
checker follows an exact merged SHA and fails until the release containing it
has verified artifacts:

```sh
git fetch origin main --tags
rust-script scripts/check-delivery.rs --source-sha MERGED_SHA --verify-artifacts
```

`target/verification/delivery.json` distinguishes `merged`,
`validated-candidate`, `partial-publication` and `delivered`, and includes run
timestamps, SHAs, required job receipts, failing step names, release identity,
source ancestry, asset digests, immutable image digest and the automatic
recovery workflow link. A validated candidate requires the same source SHA on
the release run and its required jobs. A successful scheduled or skipped release
job does not establish candidate validation. Omitting
`--verify-artifacts` cannot yield delivered. The scheduled/manual
`Merged Source Delivery` workflow saves this report and runs a separate
reconciliation job. On the hourly schedule, a matching active release run less
than three hours old is reported as pending. After an automated version bump, the schedule can use
the parent run's successful version-bump step until tagged publication
starts. The summary links the active run, and the next schedule checks again.
Only failed and verified observations update the tracking issue. Completed
failures, missing or stalled runs, and failed checks on a matching stable release
still report an incident. Only a verified delivery closes it. A manual run
returns the checker's strict result for the selected SHA.

A complete release requires all four platform archives, their SBOMs and
checksums, native executable versions, GitHub provenance/source agreement and
the two runtime image architectures at the recorded digest. Missing/disabled
triggers and failing checks produce actionable failure. A tag alone is
partial publication. A green PR with zero exact-SHA main runs remains merged.

The [all-registry investigation](registry-verification-investigation.md)
records which version checks run during publication and scheduled delivery.

The reconciliation job checks the exact tag and starts bounded recovery for
the newest eligible incomplete release. Its summary and [tracking issue](https://github.com/link-assistant/router/issues/865)
record the missing outputs, failed prerequisite, and recovery run.

When the macOS lifecycle credential step fails, configure the missing Actions
secrets named in the run so automatic recovery can proceed. The lifecycle gate
uses `ROUTER_SSH_TARGET`, `ROUTER_SSH_KEY`, `ROUTER_SSH_KNOWN_HOSTS`,
`ROUTER_REMOTE_ADDRESS` and `ROUTER_HOST_CLI_TOKEN`. The report records the
failed step and its run URL without reading secret values.

Recovery restarts failed tagged jobs or reuses verified artifacts for a
registry retry. It adds missing GitHub assets and retains existing attested
bytes. Existing versioned runtime manifests must pass provenance before `latest`
is moved to their immutable digest. Unknown registry inspection errors fail instead of
overwriting. A changed HEAD without an unconsumed release fragment is refused.
Conflicting partial artifact bytes require a reviewed resolution; recovery
does not silently overwrite them. Keep the existing changelog-driven version
process rather than editing Cargo versions in a PR.

Verify GitHub Releases checks whether version tags merged into `main` have
release pages. On the schedule, the newest version can be pending for up to
three hours while an exact tagged run is active, or while the confirmed version
creator is still handing off to that run. A pending observation leaves the
tracking issue open and keeps checking the latest stable release and older
tags. Missing, stale, and unsuccessful publication runs fail the check. Manual
verification on `main` requires stable publication.

The verifier lists older stable-version tags when their release is still staged
or their asset list is empty despite a native publication job at the immutable
tag. Reconciliation checks the tag identity, prerequisite receipts and
existing distribution before dispatching recovery. Known immutable defects
use a corrected patch from main and link the old tag to the verified release.
This includes the `v1.31.2` dependency pin affected by RUSTSEC-2026-0649 and
RUSTSEC-2026-0650, which a fresh audit rejects even though the original run
passed its dependency audit.

A main delivery run can confirm stable publication while the separate Docker
Hub mirror is queued. It still requires the exact tagged finalization job,
the stable release page, and the public crate.

GitHub documents suppression of most events created with `GITHUB_TOKEN` and
dispatch exceptions. This is one hypothesis for missing automatic handoff,
not an established cause of #633. Proving supported human/App/token merge
actors and interrupted publication requires an isolated acceptance repository.
The read-only checker and recovery unit tests do not establish those live
actor cases. See [the full requirement analysis](../plans/issue-642.md).
