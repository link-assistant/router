# CI/CD Troubleshooting Guide

This guide covers common CI/CD issues and their solutions for Rust projects using this template.

## Table of Contents

1. [Release Jobs Skipped](#release-jobs-skipped)
2. [Version Already Released (False Positive)](#version-already-released-false-positive)
3. [Tagged Publication Did Not Complete](#tagged-publication-did-not-complete)
4. [Crates.io Publishing Fails](#cratesio-publishing-fails)
5. [Secret Configuration Issues](#secret-configuration-issues)
6. [Multi-Language Repository Issues](#multi-language-repository-issues)

---

## Release Jobs Skipped

### Symptom
Release jobs (auto-release or manual-release) are skipped even though you expected them to run.

### Common Causes
On pull requests, CI validates the merge result and publication jobs are
skipped. In a release run, inspect the earliest failed prerequisite and
then the final job summary. Tag creation requires a successful dependency
audit. Tagged packaging also requires a successful audit of the immutable
tag and the [registry preflight](registry-publishers.md#tagged-release-preflight).
Run [registry retry](registry-publishers.md#retry-an-existing-release) when
publisher configuration changes after the completed tag assets were built.

### Reference
- [GitHub Actions Runner Issue #491](https://github.com/actions/runner/issues/491)

---

## Version Already Released (False Positive)

### Symptom
The release workflow says "version already released" but the package is not actually on crates.io.

### Root Cause
The workflow was checking git tags instead of crates.io. Git tags can exist without the package being published (e.g., from previous GitHub-only releases).

### Solution
This template now checks crates.io directly using the API:
```javascript
const response = await fetch(
  `https://crates.io/api/v1/crates/${crateName}/${version}`
);
const isPublished = response.ok && (await response.json()).version;
```

### Verification
Check if your package exists on crates.io:
```bash
curl -s "https://crates.io/api/v1/crates/YOUR_CRATE_NAME" | jq
```

### Reference
- [browser-commander Issue #29](https://github.com/link-foundation/browser-commander/issues/29)

---

## Tagged Publication Did Not Complete

Open **Reconcile unfinished releases** in the run summary. The controller checks
the newest affected tag against the exact GitHub release page, its published
assets, and the public registries. Recovery reruns failed jobs on the exact
tag, including supplemental jobs after primary publication. For legacy tags
with complete provenance and the applicable lifecycle receipt, recovery can dispatch a
[registry-only retry](registry-publishers.md#retry-an-existing-release).
The default-branch and scheduled runs also reconcile interrupted publications.

The controller reserves each attempt in [the publication tracking issue](https://github.com/link-assistant/router/issues/865)
before making a recovery request. The summary records the affected tag, its
commit, the missing deliverables, and the recovery run. Three automatic
attempts are allowed per tag. Exhaustion identifies the failed prerequisite.
For an authorization error, correct the publisher identity or permissions in
the [preflight guide](registry-publishers.md#tagged-release-preflight).

The macOS system Bash installer defect in `v1.31.0` and `v1.31.1` requires a
corrected patch from main. Recovery uses the reviewed fix and changelog
fragment. Once the successor's core release is verified, the old prereleases
show a link to it. Their tags and assets remain available. [Failed macOS packaging job](https://github.com/link-assistant/router/actions/runs/47669656664/job/146168165387)

For `v1.31.2`, GitHub accepted the prerelease creation, but the list endpoint
omitted the tag in the subsequent check. The tagged workflow then skipped
packaging. New tagged runs verify the GitHub page by exact tag, with a bounded
wait for visibility. Stable finalization also checks the exact prerelease flag.
The historical audit supplements the paginated list with exact reads for
omitted and staged releases, then checks each stable release against the
assets promised by its tag's workflow. To log the exact-tag attempts after
publishing, enable GitHub runner debug logging or set
`ROUTER_RELEASE_TRACE=1` when running the check outside Actions.
[Failed tagged publication](https://github.com/link-assistant/router/actions/runs/47742446624)

The immutable `v1.31.3` workflow requested an image index comparison with only
one image after Docker Hub was moved out of core delivery. Recovery selects a
patched release from main. The provenance step for GitHub assets verifies the
versioned GHCR image, and the separate GHCR channel check compares the versioned
image with `latest` when that channel advances.
[Failed provenance job](https://github.com/link-assistant/router/actions/runs/47980936885)

Reconciliation skips older prereleases when a newer merged tag is available.
Once the newer version has successful core finalization and public exact npm
and crate versions, it links older prereleases to that successor without
changing their tags or assets. For notes already at GitHub's body limit, the
supersession entry links to the changelog at the original tag. The historical
verifier reads supersession markers after reconciliation.

In the `v1.31.4` run, GitHub's artifact service returned HTML when finalizing
the amd64 image digest upload, and the Darwin amd64 binary did not reach its
packaging steps. The digest now travels as a job output and is reverified
against the tag before creating the container index. [Tagged run 48129301623](https://github.com/link-assistant/router/actions/runs/48129301623)

Recovery also selects a corrected patch if an older tag's immutable workflow
fails at a Docker Hub authentication step required for core publication.
It also checks an incomplete tag's committed `serde_json` pin before replaying
publication. Tags affected by RUSTSEC-2026-0649 or RUSTSEC-2026-0650 require a
patched lock on main. Once a newer patched release passes verification, the
controller marks affected prereleases as superseded and preserves their files.
[RUSTSEC-2026-0649](https://rustsec.org/advisories/RUSTSEC-2026-0649.html) · [RUSTSEC-2026-0650](https://rustsec.org/advisories/RUSTSEC-2026-0650.html)

If an older stable release is missing its original native assets, the audit
still fails for those files. Reconciliation names the files and links the
original version-creation run when its receipt is available. If the original
bytes are unavailable and the immutable dependency lock fails the current
audit, the corrected source can ship in a new patch. The old release's
missing files remain visible in both the audit and recovery summary.

Docker Hub has its own status in the release summary. The mirror runs after
stable finalization and copies the existing multi-platform GHCR image. If the
mirror fails, the tagged run fails its supplemental delivery and the tracking
issue links the exact run and shows the prerequisite.
Scheduled reconciliation retries the mirror without rebuilding or republishing
the core release.

## Checks Were Cancelled After a Pull Request Update

Each PR workflow keeps its checks for the newest event on that PR. When you
push a new commit, GitHub cancels earlier checks in the same workflow and runs
the checks for the new head. The group uses the PR number and a dedicated
prefix. Events without a PR number keep a run-specific PR group. Main, tag and
scheduled releases keep their publication queues. The four active JavaScript
stages must pass for that head's merge commit before Rust starts.
The aggregate skips when GitHub cancels the entire PR run, so a superseded run
does not wait for a runner to report its JavaScript stage results.
[GitHub Actions concurrency](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)

For an unexpected cancellation, check the run summary annotation first. A
workflow cancelled before it starts has no scope job log. Set the repository
Actions variable `ROUTER_CI_SCOPE_TRACE` to `1` to record the event, activity,
ref and PR number in scope jobs that do start. Unset the variable after
collecting evidence.

## Crates.io Publishing Fails

### Symptom
The "Publish to Crates.io" step fails with an error.

### Common Errors

#### "please provide a non-empty token" or authentication errors
Check the approved crates.io Trusted Publishing configuration and the
`Exchange crates.io identity before testing its publish scope` step.
The approved [fallback](registry-publishers.md#bootstrap) requires both an
explicit repository variable and a scoped recovery token.

#### "already uploaded" or "already exists"
The publisher handles an existing exact version. The release still
requires the post-publication registry and anonymous installation checks.

### Reference
- [browser-commander Issue #33](https://github.com/link-foundation/browser-commander/issues/33)
- [Cargo Publishing Documentation](https://doc.rust-lang.org/cargo/reference/publishing.html)

---

## Secret Configuration Issues

See [registry publisher bootstrap](registry-publishers.md#bootstrap) for
account permissions, OIDC identity, and container credentials. Keep the
credentials scoped to the publishing jobs. The registry preflight reports
the outcome of each probe without printing tokens.

For historical releases that ran the macOS lifecycle job, its summary records
any missing remote QA secret names. If SSH or the remote test failed, inspect
the corresponding step logs. Current CI retains the disabled job and the
locally runnable fixture. [macOS lifecycle verification](../testing-tiers.md#macos-release-lifecycle)

### Reference
- [GitHub Actions Secrets Documentation](https://docs.github.com/actions/security-guides/using-secrets-in-github-actions)

---

## Multi-Language Repository Issues

### Symptom
Scripts fail to find `Cargo.toml` or run in the wrong directory.

### Solution
This template auto-detects the repository structure:
- **Single-language:** `Cargo.toml` in repository root
- **Multi-language:** `Cargo.toml` in `rust/` subfolder

If auto-detection fails, you can explicitly configure the Rust root:
```bash
# Via environment variable
RUST_ROOT=rust rust-script scripts/publish-crate.rs

# Via CLI argument
rust-script scripts/publish-crate.rs --rust-root rust
```

### Workflow Configuration
For multi-language repos, ensure your workflow has the correct `working-directory`:
```yaml
defaults:
  run:
    working-directory: rust

steps:
  - name: Publish to Crates.io
    working-directory: .  # Override for scripts that handle paths themselves
    run: rust-script rust/scripts/publish-crate.rs
```

### Reference
- [browser-commander Issue #31](https://github.com/link-foundation/browser-commander/issues/31)

---

## General Debugging Tips

### 1. Check Job Dependencies
View the workflow graph in GitHub Actions to see which jobs depend on which.

### 2. Download Full Logs
```bash
gh run view <run-id> --repo owner/repo --log > ci-logs.txt
```

### 3. Enable Debug Logging
Add this secret to enable debug logging:
- Name: `ACTIONS_STEP_DEBUG`
- Value: `true`

### 4. Check crates.io Status
Sometimes crates.io has issues. Check: https://status.crates.io/

### 5. Verify Package Locally
Before pushing, verify your package builds and passes checks:
```bash
cargo fmt --all -- --check
cargo clippy --all-targets --all-features
cargo test --all-features
cargo package --list
```
