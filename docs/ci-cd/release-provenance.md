# Release provenance: every artifact is built from the tag commit

## The failure this prevents

`v0.77.0` published an image whose OCI metadata disagreed with its own version:

```text
org.opencontainers.image.version  = 0.77.0
org.opencontainers.image.revision = 5d12735630a9d5168e2472e54367ce59dfa86dcb
refs/tags/v0.77.0 -> tag 62cdfbd... -> commit c36818b5386486ab74b88740f683076e4015c750
```

`5d127356` is the merge commit that *triggered* the release run; `c36818b5` is the
`chore: release v0.77.0` commit the automation created during that run. A consumer could
not prove the image content came from the tagged source (issue
[#191](https://github.com/link-assistant/router/issues/191)).

Root cause: `docker/metadata-action` derives `org.opencontainers.image.revision` from the
workflow context (`github.sha`). On a release run that context is frozen at the commit that
started the run, which is always one commit *before* the release commit — even though the
build jobs themselves check out the tag.

## The invariant

1. `create-github-release` resolves `refs/tags/vX.Y.Z^{commit}` (peeling the annotated tag)
   and publishes it as the `release-commit` job output.
2. Both image builds, all four binary targets, and the manifest job check out
   that commit by SHA and assert `git rev-parse HEAD` equals it.
3. Image labels pin `org.opencontainers.image.revision` to the resolved commit, and each
   build verifies the pushed config carries it before the digest is tagged.
4. `scripts/check-release-provenance.rs` compares the resolved tag commit with
   both GHCR platform manifests, checksum files, and SLSA attestations. The
   Docker Hub mirror copies the verified GHCR index after stable promotion
   and verifies the platform digests.
5. The same guard runs daily from `.github/workflows/verify-releases.yml` against the newest
   release, so drift is caught even if a run was patched afterwards.

`scripts/check-release-workflow.rs` asserts these wiring rules statically, and the lint job
runs it on every pull request.

## Stable publication and supplemental delivery

The main workflow dispatches publication for the immutable release tag and
records the run ID returned by GitHub. It requires successful GitHub, npm,
crate and finalization jobs in that run, then verifies the exact stable
GitHub page and the public, non-yanked crates.io version.

After tagged audit, build, and primary registry preflight pass, the tagged
workflow creates a stable page with `make_latest=false`. The crate and npm
jobs publish and verify their exact archives independently. Finalization
advances the GitHub channel after both jobs pass.

Each successful binary job attaches its attested archive, checksum and SBOM.
GHCR uses two architecture-specific job outputs to carry attested digests
and verifies the exact image before advancing `latest`. PyPI uses the
verified integration assets, and Docker Hub mirrors after core finalization
and GHCR verification. Scheduled Docker Hub recovery uses those same receipts
when binary or PyPI delivery is incomplete. The tagged run still fails when a
required supplemental delivery is incomplete. See the [recovery instructions](troubleshooting.md#tagged-publication-did-not-complete).

A scheduled verifier can observe the stable page while its exact tagged run
is still active. It reports pending delivery for that tag and checks the public
assets and registries again on the next schedule. Historical stable asset
failures remain visible during active publication.

The Docker dependency-cache stage creates every declared target from the Cargo
manifest, including custom benchmark, test and example paths. The final source
layer copies all real targets; `.dockerignore` excludes build output and local
state. The Docker Runtime Build workflow builds and runs the amd64 runtime on
pull requests affecting these inputs, without publishing images.

For the missing v1.16.0 images reported in issue #687, the fix carries a patch
changelog fragment. Merging it triggers the next patch release through this
pipeline; existing published crate and binary identities are retained.

## Checksum files are verifiable where they land

The `*.sha256` assets used to record `dist/…` paths, so the documented
`sha256sum -c link-assistant-router-<version>-<platform>.sha256` failed with
`No such file or directory` in the flat directory `gh release download` creates — the digests
were right, the paths were not. Checksums are now generated from inside `dist/`, so the names
are flat, the packaging job runs `sha256sum -c` immediately, and the post-publication guard
re-runs it on the actually downloaded assets.

If an interrupted upload leaves only a checksum missing, recovery verifies the
attestations on the existing assets and generates the checksum from those bytes
without rebuilding the package.

## Verifying a release yourself

```bash
VERSION=0.78.0
git fetch --tags
git rev-parse "refs/tags/v${VERSION}^{commit}"

# Image revision, per platform
docker buildx imagetools inspect "ghcr.io/link-assistant/router:${VERSION}" \
  --format '{{json .Image}}' | jq '.[].config.Labels["org.opencontainers.image.revision"]'

# Binaries
gh release download "v${VERSION}" --repo link-assistant/router --dir published
(cd published && sha256sum -c ./*.sha256)
gh attestation verify published/*.tar.gz --repo link-assistant/router
```

## v0.77.0

`v0.77.0` is left as published: replacing an immutable artifact in place would change digests
that users may already have pinned. The next release built by this pipeline carries the
correct revision label and flat checksum files; verify `0.77.0` against
`c36818b5386486ab74b88740f683076e4015c750` manually and prefer a later version when
attestation-based verification is required.
