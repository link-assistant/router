# All-registry release verification

The tagged release checks all five registries before stable promotion. The
selecting run proposed in PR #861 confirms that the exact tagged run finalized,
then directly rechecks the GitHub release and crates.io. The scheduled checks
have a different gap. Neither independently verifies all five registries for a
specific stable tag after `main` advances. [Issue #862](https://github.com/link-assistant/router/issues/862) · [PR #861](https://github.com/link-assistant/router/pull/861)

This investigation reviewed `main` at
`48ec95c4fbcc1f036a7910b566344a6207328250`, the `v1.31.0` tag commit
`4ad843299fe8de652c28422bbbde1ac210eb43fc`, and the then-open PR #861 head
`abb44cf4ca61e9ba9b6e1d55f7fbb3bd8773a884`. The proposals below are the
outcome of the investigation. The workflow descriptions below refer to that
snapshot. [Current release and retry policy](registry-publishers.md)

## What each check establishes

| Target | Tagged publication | Selecting run in PR #861 | Scheduled verification today |
| --- | --- | --- | --- |
| npm `@link-assistant/router` | Verifies the tagged asset attestation, registers a new version with OIDC and provenance, and checks tarball bytes, `dist.integrity`, and an ordinary exact-version install. | Transitive through successful npm publication verification. | `Merged Source Delivery` compares exact-version metadata and `dist.shasum` with the GitHub tarball. |
| PyPI `link-assistant-router` | Verifies attested wheel and sdist, publishes with OIDC when needed, checks the exact distribution set and non-yanked status, compares SHA-256 and downloaded bytes, then runs an exact-version install and import. | Transitive through successful PyPI publication verification. | `Merged Source Delivery` compares version metadata and the SHA-256 of both expected filenames. It accepts extra files and ignores yank status. |
| crates.io `link-assistant-router` | Publishes with OIDC or explicit token fallback and waits for exact-version availability. PR #861 adds a public exact-name, exact-version, non-yanked check before stable promotion, including on registry retry. | Direct public check for the exact non-yanked version. | `Merged Source Delivery` checks the version number in exact-version metadata. It ignores yank status. |
| Docker Hub `konard/link-assistant-router` | Publishes the common runtime builds and checks the exact version's two platforms and revision and version labels with registry login in place. | Transitive through successful container publication and provenance jobs. | No Docker Hub check in either scheduled workflow. |
| GHCR `ghcr.io/link-assistant/router` | Checks the same platforms and labels, verifies GHCR build attestations by build digest, and checks that GHCR issues an anonymous pull token. | Transitive through successful container publication and provenance jobs. | `Merged Source Delivery` resolves the version tag and checks the image at that observed digest. `Verify GitHub Releases` logs in to GHCR and checks labels and platforms for the latest stable version tag. |
| GitHub Releases | Stages a prerelease. Tagged finalization requires successful artifacts, both container publications, provenance, macOS lifecycle, npm, PyPI, and crate publication. | Direct stable-page check after confirmation of a successful finalization job for the exact dispatched run. | `Merged Source Delivery` checks release ancestry, stability and assets. `Verify GitHub Releases` checks checksums and asset provenance for the highest stable tag and separately audits older GitHub release pages. |

[Tagged publication workflow](../../.github/workflows/release.yml) · [npm and PyPI distribution checks](../../scripts/registry-distributions.py) · [GHCR visibility probe](../../scripts/verify-ghcr-visibility.sh) · [Crate availability check](../../scripts/wait-for-crate.rs) · [PR #861 confirmation script](https://github.com/link-assistant/router/blob/abb44cf4ca61e9ba9b6e1d55f7fbb3bd8773a884/scripts/confirm-tagged-release.mjs)

`Merged Source Delivery` reads the package version from `origin/main` even
when given an older source SHA. It checks whether that source is included in the
version's tag. Required assets, GHCR verification and native checks precede the
npm, PyPI and crates.io requests, so an earlier failure can prevent these
requests. The observed image digest is recorded in that delivery run, with no
comparison to a digest recorded at publication. [Workflow](../../.github/workflows/delivery.yml) · [Delivery checker](../../scripts/check-delivery.rs)

`Verify GitHub Releases` selects the highest published stable version even
while `main` is preparing a later release. The latest-stable job reads GitHub
and GHCR. Its historical checker reports superseded staged releases and stable
releases with empty asset lists when the corresponding tag defined a native
artifact job. Both jobs have a path to success while npm, PyPI or crates.io is
missing for a stable tag. [Workflow](../../.github/workflows/verify-releases.yml) · [Stable tag selector](../../scripts/select-stable-release.mjs) · [Historical release checker](../../scripts/check-historical-releases.mjs) · [Image and asset provenance checker](../../scripts/check-release-provenance.rs)

## Read-only observations on 2026-12-06

| Evidence | `v1.30.0` | `v1.31.0` |
| --- | --- | --- |
| GitHub release | Stable, 17 assets | Prerelease, 11 assets, missing both macOS bundles and their checksums and SBOMs |
| npm exact-version metadata | HTTP 200, exact version with `dist.integrity` | HTTP 404 |
| PyPI exact-version metadata | HTTP 200, one wheel and one sdist, both non-yanked | HTTP 404 |
| crates.io exact-version metadata | HTTP 200, exact version and non-yanked | HTTP 404 |
| Docker Hub and GHCR exact-version indexes | Both HTTP 200, identical index bytes and digest | Both HTTP 200, identical index bytes and digest |

Both registries returned an OCI index with `linux/amd64` and `linux/arm64`
descriptors for each version. The raw body SHA-256 matched each response's
`Docker-Content-Digest` header.

| Version | Index digest on both registries |
| --- | --- |
| `1.30.0` | `sha256:1c960e40bf040eb65396cb00a93ace47b69ed6c4a3c728b91aaeb3cb0ebff7e6` |
| `1.31.0` | `sha256:a4de9b1586c6c2a7da962111787dcbdc336e59840654172cd5ce4188a6fae5c6` |

The authenticated publish jobs recorded the same digest for both version tags
in each run. The `1.30.0` pushes appear at log lines 1890 and 1898 and the
`1.31.0` pushes at lines 2131 and 2139. Both jobs also verified the platforms
and labels after pushing. The latter job moved both container `:latest` tags
while GitHub `v1.31.0` was staged and other registries were still missing that
version. An image channel can advance before stable finalization.
[v1.30.0 manifest job](https://github.com/link-assistant/router/actions/runs/47336286960/job/145098602551) · [v1.31.0 manifest job](https://github.com/link-assistant/router/actions/runs/47669656664/job/146174860591)

Docker Hub's repository API at
`https://hub.docker.com/v2/repositories/konard/link-assistant-router/`
returned HTTP 200 with `is_private: false`. Anonymous reads of the index used
a pull-scoped bearer token requested without account credentials. The earlier
HTTP 403 could not be reproduced. Its cause remains unknown. These reads
establish anonymous manifest access at the time of observation. They did not
fetch image layers or install packages. [Registry authentication](https://docs.docker.com/reference/api/registry/auth/) · [GitHub v1.30.0](https://github.com/link-assistant/router/releases/tag/v1.30.0) · [GitHub v1.31.0](https://github.com/link-assistant/router/releases/tag/v1.31.0)

To reproduce the package metadata observations, replace `VERSION` with
`1.30.0` or `1.31.0` in the following unauthenticated GET endpoints.

- `https://registry.npmjs.org/@link-assistant%2Frouter/VERSION`
- `https://pypi.org/pypi/link-assistant-router/VERSION/json`
- `https://crates.io/api/v1/crates/link-assistant-router/VERSION` (send a descriptive User-Agent)

For Docker Hub and GHCR, request anonymous tokens for
`repository:konard/link-assistant-router:pull` from `auth.docker.io/token`
(service `registry.docker.io`) and for `repository:link-assistant/router:pull`
from `ghcr.io/token` (service `ghcr.io`). Use each bearer token to GET
`/v2/<repository>/manifests/<version>` on its registry host
(`registry-1.docker.io` or `ghcr.io`). Accept the OCI index and Docker manifest
list media types. Save the raw response and digest header before formatting the
JSON so the byte comparison uses the registry response.

The selecting run reported success, but the separate tagged run completed with
failure. The macOS installer reported `toolchain_args[@]: unbound variable`
on arm64 (log line 2171) and amd64 (line 2188). Packaging then failed with
`no such command: cyclonedx` on arm64 (line 2241) and amd64 (line 2258).
Registry credential preflight and the Docker manifest job succeeded.
Provenance, macOS lifecycle, npm, PyPI and stable finalization were skipped.
The installer fix is already in scope for PR #861 under #860. The immutable
`v1.31.0` tag still contains the old installer. [Selecting run](https://github.com/link-assistant/router/actions/runs/47662614124) · [Tagged run](https://github.com/link-assistant/router/actions/runs/47669656664) · [arm64 job](https://github.com/link-assistant/router/actions/runs/47669656664/job/146168165325) · [amd64 job](https://github.com/link-assistant/router/actions/runs/47669656664/job/146168165387) · [Issue #860](https://github.com/link-assistant/router/issues/860)

## Proposed delivery contract

1. **Keep the selecting run bound to tagged finalization.** Keep PR #861's
   exact run and SHA identity, successful finalization, stable GitHub page and
   public non-yanked crate checks. Require the tagged workflow to produce
   evidence for each registry before promotion. Place the independent second
   round of public registry lookups in scheduled verification. This avoids
   rerunning the publisher's byte comparisons and installs in the selecting
   run. A skipped npm or PyPI **job** must block finalization. Skipping the
   upload **step** is valid when the exact existing distribution matches and
   post-publication verification still runs. This leaves PR #861 focused on
   the dispatch/finalization failure and the macOS packaging prerequisite.
2. **Make `Verify GitHub Releases` own post-release registry verification.**
   Query all five registries for the highest stable tag, using that tag's SHA
   and expected artifacts. Report each registry's result even when a sibling
   check fails. Offer exact-tag verification for an older stable
   release. Schedule bounded batches for older tags with publication evidence.
   Report older tags without that evidence as legacy and unverified, and keep
   reporting staged or incomplete GitHub releases separately. Keep `Merged
   Source Delivery` oriented around the question of whether an exact merged
   source has shipped. It can reuse the same checks for the release that
   contains the source.
3. **Check Docker Hub through the public Registry API.** Exercise the
   anonymous token flow in CI and compare the versioned index with the
   recorded digest. Distinguish missing versions, access denial, rate limiting,
   transient errors and digest mismatch in the report. Retry transient
   responses within a deadline and fail if verification remains unavailable.
   No `id-token: write` or Docker Hub secret is needed for public reads.
   If private delivery is ever approved, use a separately scoped read-only
   credential. Docker Hub Image Pull OIDC would require an eligible
   organization and an approved connection and subject, or use a scoped
   read token where OIDC is unavailable. The current `dockerhub-auth.mjs`
   requires push scope and opens an upload during its access probe. [Docker Hub authentication](registry-publishers.md#docker-hub-trusted-publishing) · [Docker OIDC scopes](https://docs.docker.com/security/authentication/oidc-connections/rulesets-claims/) · [Write probe](../../scripts/registry-access.mjs)
4. **Require one OCI runtime index digest for both registries for new
   releases.** Publish the same index to both registries and compare the two
   version tags with that digest before finalization, including paths that
   find pre-existing version tags. Verify the required child platforms and
   labels at the immutable digest. Compare the same media representation in
   both registries because serializing a different representation can change
   the index digest. Treat a conflicting version tag as an explicit incident.
   [Container publication workflow](../../.github/workflows/release.yml) · [Buildx index creation](https://docs.docker.com/reference/cli/docker/buildx/imagetools/create/)
5. **Record the publisher's expected digest in an attested release asset.**
   Bind the asset to the exact version and tag SHA, list both registry
   references, record the OCI index digest and required platform digests, and
   verify its provenance before trusting it. A later verifier can compare
   each current tag with the recorded digest and inspect the immutable
   references. Recording a digest obtained from a tag at check time cannot
   detect a prior change to that tag. Publisher receipts may also record
   package hashes and the exact checks completed for the same tag.
6. **Recover according to the failed prerequisite.** Use the decision table
   below. Keep `latest` and other default channels from moving backward
   when recovering an older tag.
7. **Share registry checks.** Continue using `registry-distributions.py` for
   npm and PyPI bytes and identities, with routine health checks sharing its
   identity rules and the publisher retaining install smoke tests. Reuse
   PR #861's exact public crate predicate and keep image platform and label
   checks in the existing provenance tools. Give both scheduled workflows a
   shared, read-only entry point that takes a tag, SHA and verified evidence.
   The selecting run can validate the tagged result without calling
   `check-delivery.rs`, whose version selection is tied to `origin/main`.
8. **Track the macOS blocker under #860 and PR #861.** The tagged logs and the
   installer change identify the same failure already covered there. A new
   audited patch with the installer fix can pass packaging and reach the
   registry checks.

### Recovery by failed prerequisite

| Failure | Existing recovery path |
| --- | --- |
| npm, PyPI or crates.io is missing, with successful tagged provenance and macOS lifecycle receipts | Use `retry-registries` on `main` for the exact version and the qualifying tagged run. It reverifies existing assets and both images without rebuilding. Fix invalid publishing configuration first. An identical existing npm or PyPI distribution can be reused. |
| Image version is missing or the qualifying tagged gates never finished | Rerun eligible tagged `publish` after correcting a transient or credential failure. `retry-registries` does not publish containers or generate missing native assets. The retry's current Docker Hub recheck is anonymous, so access denial can block it before package publication. |
| The exact tag contains broken packaging, as with `v1.31.0` | Fix packaging and publish a new audited patch. The registry-only retry cannot satisfy the missing provenance and lifecycle gates. |
| An immutable package version, release asset or image version conflicts with the expected content | Stop automatic recovery and review the registry's supported remediation. Use a new patch when the original version cannot be restored safely. Reserve manual publishing for documented authorization and immutable artifact recovery, including first-time npm bootstrap where applicable. |

[Registry-only retry documentation](registry-publishers.md#retry-an-existing-release) · [Retry source validation](../../scripts/prepare-registry-retry.py) · [Delivery recovery](delivery.md)

## Follow-up check coverage

| Check from issue #862 | Evidence and limits |
| --- | --- |
| Inspect delivery for `v1.31.0` or a Docker Hub HTTP 403 fixture | Source-order review shows the missing macOS assets would stop this version's checker at `complete_assets` before it looks up any packages. There is no Docker Hub request in the checker, so it cannot produce a Docker Hub failure. The release had not finalized and the checker was not executed. |
| Compare Docker Hub and GHCR after Docker Hub login in CI | Both existing authenticated manifest jobs recorded identical pushed index digests across registries. The direct anonymous reads established that the version tags still had those digests. |
| Look for skipped npm or PyPI jobs in PR #861 tests | The tests exercise a green tagged run with skipped finalization, but supply no independent skipped npm or PyPI job. The workflow source explicitly requires both jobs to conclude successfully. A future regression should present each skipped publisher independently and verify finalization is denied. |
| Exercise the stable-release verifier with GitHub and GHCR present and npm or PyPI missing | By source inspection, neither current job has an npm or PyPI input. Holding GitHub and GHCR evidence fixed while changing either package response cannot affect those jobs. A future shared verifier test should assert failure for each missing package in isolation. No modified workflow or fixture was executed. |

[Delivery checker](../../scripts/check-delivery.rs) · [PR #861 test source](https://github.com/link-assistant/router/blob/abb44cf4ca61e9ba9b6e1d55f7fbb3bd8773a884/scripts/test/release-pipeline-summary.test.mjs#L152) · [Latest-stable workflow](../../.github/workflows/verify-releases.yml)

Package Registry Manager's separate change detects Router's publishable
crate, Docker Hub and GHCR workflows, npm and PyPI, and their authentication
paths. That discovery concerns publication configuration. It supplies no
per-version delivery evidence and requires no Router manifest change.
[Package Registry Manager change](https://github.com/link-foundation/package-registry-manager/commit/a05ddeb63ad92ee17db6f77cafa7ab863974d758)
