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
assets, and the public registries. If a tagged job fails after staging, recovery
reruns its failed jobs. If provenance and the applicable lifecycle receipt
are recorded and only registry delivery is incomplete, recovery dispatches a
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

Recovery also selects a corrected patch if an older tag's immutable workflow
fails at a Docker Hub authentication step required for core publication.

Docker Hub has its own status in the release summary. The mirror runs after
stable promotion and copies the existing multi-platform GHCR image. If the
mirror fails, its tracking issue links the exact run and shows the prerequisite.
Scheduled reconciliation retries the mirror without rebuilding or republishing
the core release.
