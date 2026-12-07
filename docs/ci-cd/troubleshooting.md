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

Open the tagged run linked from **Confirm tagged release completed publication**
and inspect the earliest failed job. If the run failed at **Check release
credentials before tagged packaging**, a registry owner can repair the exact
publisher identity or permissions listed in the [preflight guide](registry-publishers.md#tagged-release-preflight).
If the run failed at a build, audit, or publication job, use that job's diagnostic
to decide whether the same tag is retryable. A fix to the source, lockfiles, or
workflow committed in the tag requires a new release tag. The normal changelog
release applies that fix and leaves the original tag and any staged assets intact.

For `v1.31.0`, the tagged run passed registry preflight and reached macOS
packaging. The pinned tool installer reported `toolchain_args[@]: unbound
variable` under macOS system Bash, leaving `cargo cyclonedx` unavailable. A rerun
of that tag still uses the original installer. The corrected workflow needs a
new patch release. [Failed macOS packaging job](https://github.com/link-assistant/router/actions/runs/47669656664/job/146168165387)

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

When a run may still be active, check the exact run before dispatching again.
After fixing a retryable failure that occurred before the verified assets were
ready, set `RELEASE_VERSION` to the exact version and dispatch publication from
its tag:

```bash
gh workflow run release.yml --repo link-assistant/router --ref "v${RELEASE_VERSION}" \
  -f release_mode=publish -f bump_type=patch
```

If the tagged run already passed provenance and recorded its applicable
macOS lifecycle policy, use the
[registry-only retry](registry-publishers.md#retry-an-existing-release) with its
run ID. Both recovery modes preserve the tagged source.

## Checks Were Cancelled After a Pull Request Update

Each PR workflow keeps its checks for the newest event on that PR. When you
push a new commit, GitHub cancels earlier checks in the same workflow and runs
the checks for the new head. The group uses the PR number and a dedicated
prefix. Events without a PR number keep a run-specific PR group. Main, tag and
scheduled releases keep their publication queues. The four active JavaScript
stages must pass for that head's merge commit before Rust starts.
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
