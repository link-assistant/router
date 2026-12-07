# Registry publisher bootstrap and exact-asset recovery

The GitHub `contents: write`/`id-token: write` permissions do not grant npm
scope ownership or register a PyPI publisher. A signed provenance statement
also does not grant npm publication permission.

For this repository the approved workflow identity is:

| Field | Value |
| --- | --- |
| GitHub owner | `link-assistant` |
| Repository | `router` |
| Workflow filename | `release.yml` (under `.github/workflows/`) |
| GitHub environment | **Unset**; both publishing jobs currently have no environment |
| npm package | `@link-assistant/router` |
| PyPI project | `link-assistant-router` |

Do not enter `pypi` as the environment unless the workflow and publisher
configuration are both changed to use that exact environment. For PyPI,
`invalid-publisher` means the valid OIDC token did not match a configured
publisher. See [PyPI troubleshooting](https://docs.pypi.org/trusted-publishers/troubleshooting/).

## Bootstrap

1. Configure npm Trusted Publishing for `@link-assistant/router` with direct
   `npm publish` permission and the GitHub identity above. For a new package,
   the scope owner publishes the exact attested tarball using the owner-login
   procedure below. Normal releases use OIDC. See [npm trusted publishers](https://docs.npmjs.com/trusted-publishers/).
2. The approved PyPI account owner adds a publisher with the fields above.
   For a new project, add a [pending publisher](https://docs.pypi.org/trusted-publishers/creating-a-project-through-oidc/)
   named `link-assistant-router`. For an existing project, add the publisher in
   its Publishing settings.
3. Configure crates.io Trusted Publishing for `link-assistant-router` using
   the same repository and workflow. An approved recovery can set
   `CRATES_IO_TOKEN_FALLBACK=true` and supply `CARGO_REGISTRY_TOKEN` (or legacy
   `CARGO_TOKEN`). Scope the recovery token to this crate and revoke it after use.
4. Give the repository's workflow write access to the existing public GHCR
   package `ghcr.io/link-assistant/router`. Configure Docker Hub OIDC as below.
   An optional `DOCKERHUB_TOKEN` must have push access to the exact image.

### Docker Hub trusted publishing

Docker Hub supports GitHub OIDC for **organization namespaces only**, on eligible
Team, Business or Docker-Sponsored Open Source subscriptions. It cannot provide
OIDC sign-in for a personal namespace. An organization administrator must create
an active connection in Docker Home → Identity & auth → OIDC connections and
restrict it to the Router image and the intended workflow identities. See
[Docker's connection setup](https://docs.docker.com/security/authentication/oidc-connections/create-manage/)
and [rulesets and claims](https://docs.docker.com/security/authentication/oidc-connections/rulesets-claims/).

Set repository variable `DOCKERHUB_OIDC_CONNECTIONID` to the connection UUID and
`DOCKERHUB_USERNAME` to its organization namespace. The existing image remains
`konard/link-assistant-router`; verify that this namespace is an eligible
organization before configuring OIDC. Moving it to a different namespace requires
an explicit image migration and downstream updates; changing the username alone
does not move the image or grant access.

These jobs have no GitHub environment. Configure a narrowly scoped `sub` rule
for the actual GitHub subject used by release tags, with only **Image Push** on
the Router repository. Docker matches the subject string, not separate workflow
fields. A typical legacy subject is
`repo:link-assistant/router:ref:refs/tags/v*`; newer repositories or customized
subjects may include immutable owner/repository IDs. Copy the actual subject
format from the repository's OIDC configuration rather than assuming this example
matches. Add the exact `main` subject only if an approved recovery authenticates
from that ref. Never trust pull request subjects. Restrict changes to publishing
workflows through the repository's normal review protections.

`scripts/dockerhub-auth.mjs` requests the GitHub identity with audience
`https://identity.docker.com` and exchanges it at `/oauth/token` using Docker's
connection ID and RFC 8693 token-exchange fields. The 3600-second credential is
proved against `repository:konard/link-assistant-router:pull,push`. The protocol
matches the [pinned Docker login action](https://github.com/docker/login-action/blob/8aa5831fb8d48d8f76594c7ddde61ae58019f550/src/dockerhub.ts).
Each build and manifest job obtains its own credential immediately before login;
no short-lived token is passed between jobs. Approved tools come from the
workflow commit; release sources stay checked out at their verified tag commit.

If OIDC is absent, rejected, malformed, unreachable, or lacks image push access,
the resolver tries `DOCKERHUB_TOKEN` only when supplied. This fallback must pass
the same exact-image upload probe. An expired, read-only or wrong-image token
fails the job. A successful trusted exchange ignores an unused fallback secret.
Both absent or unusable credentials fail; there is no success-by-skip path.
Do not require delete permission just to cancel a probe upload.

The repository cannot provision Docker organization settings or infer a usable
secret from its name. Live OIDC and release recovery remain unverified until an
administrator configures trust and the tagged workflow passes. See the
[acceptance ledger](../development/issue-848-requirements.md).

### Tagged release preflight

Before building tagged artifacts, CI audits the immutable release source and
checks npm, PyPI, crates.io and GHCR. The probes exchange short-lived OIDC
credentials or test publish scope. GHCR must allow anonymous pulls and accept
an empty upload for the exact release image. A denied or unverified check
stops tagged packaging and the job summary names each failed registry.

Docker Hub credentials are tested by the mirror after core publication. The
personal `konard/link-assistant-router` mirror supports the `DOCKERHUB_TOKEN`
fallback and records failures in its own tracking issue.

Tagged Build Package waits for credential preflight alongside the native test
matrix, lint, and coverage. Preflight starts once the directly dispatched tag
passes the JavaScript gate and dependency audit so it can report publisher
problems independently of the native tests. Packaging still requires the
immutable release-source gates and the successful tagged build.

The probe tries to cancel the session when the registry returns a same-origin
URL under the image's upload path. Docker Hub can require repository delete
permission for cancellation, and GHCR can return a locator outside that path.
In these cases the summary reports the failed or skipped cancellation and the
empty session is left for the registry to expire. Keep the token scoped to
publishing. The release jobs still require successful image pushes and
provenance checks. See the [OCI cancellation contract](https://github.com/opencontainers/distribution-spec/blob/main/spec.md#cancel-a-blob-upload).

If GHCR is private, an owner must make the package public in its GitHub
package settings. If the publish check reports an unreachable or invalid
response, check registry status before diagnosing a credential.

### npm first publication (issue #805)

npm Trusted Publishing requires an existing package. When npm's public
metadata returns 404, the tagged workflow can still build and attest the
release asset. The npm publish job reports the required owner bootstrap.

An approved owner signs in with `npm login --auth-type=web`, runs
`scripts/bootstrap-npm-package.sh VERSION`, reviews the dry-run output,
and reruns it with `--publish`. The script verifies the tarball attestation against the
exact tag commit, checks the compressed size, publishes the existing file,
and verifies the registry bytes, integrity metadata and ordinary
exact-version installation. Use current npm with Trusted Publishing support.

Once the package exists, select **Trusted Publisher → GitHub Actions** in
npm package settings and enter `link-assistant`, `router`, `release.yml`,
with the environment field empty. Run the registry retry below to finish
delivery using the existing release assets.

### PyPI verification after attestation upload (issue #805)

`pypa/gh-action-pypi-publish` writes `*.publish.attestation` files next to
the uploaded distributions in `dist/`. The post-publication verifier used to
glob `link_assistant_router-VERSION*`, so it saw four files and rejected the
correct `v1.25.4` upload with `expected the exact attested Python wheel and
sdist`. It now selects exactly one wheel and the sdist by name. A missing
or extra distribution still fails.

PyPI can briefly return HTTP 404 for exact-version metadata after accepting
the upload (issue #812). The post-upload verifier backs off for up to three
minutes and makes a final lookup at the end of that window. An exact version
that is still absent fails the job. Authentication and network errors fail
immediately, and visible metadata must pass all identity and integrity checks.

## Retry an existing release

`release_mode=recover` uses main's current version. It cannot select an older
release. For an older tag, review the exact tag's availability for the
current same-SHA JavaScript gate and the publishing commands' effect on
registry defaults before dispatching `retry-registries`.

If the immutable tag now fails its dependency audit, update the affected
locks on main and publish a new patch release through the normal workflow.

The [automatic recovery controller](troubleshooting.md#tagged-publication-did-not-complete)
selects this mode after confirming the source run and published assets. For
manual diagnostics, the dispatch format is:

```sh
gh workflow run release.yml --repo link-assistant/router --ref main \
  -f release_mode=retry-registries -f release_version=1.18.2 \
  -f source_run=37578930768 -f bump_type=patch
```

For `v1.25.4` (issue #805) the tagged run is `45694212338`:

```sh
gh workflow run release.yml --repo link-assistant/router --ref main \
  -f release_mode=retry-registries -f release_version=1.25.4 \
  -f source_run=45694212338 -f bump_type=patch
```

The current approved workflow resolves the old immutable tag and verifies
that the supplied tagged run successfully completed both provenance and
macOS lifecycle gates. Current tags must pass the shipped-binary smoke and
local lifecycle checks. The workflow accepts either a successful configured
remote check or an explicit skip for unavailable QA secrets. Older tags
that required the remote check still need its successful result. See the
[macOS lifecycle verification](../testing-tiers.md#macos-release-lifecycle).
The retry downloads and reverifies the existing release's
attestations, archive checksums and image source identity. It never rebuilds,
reuploads or replaces those assets or changes the tag.

Each registry job checks the exact version before publishing. A 404 permits
publication of the attested distribution. An existing identical version
skips upload; registry network/auth errors or mismatched bytes fail. Python
must have both the exact wheel and source distribution. After publishing,
registry tarball/wheel/sdist bytes and metadata hashes must equal the
attested assets. Ordinary `npm install @link-assistant/router@VERSION` and
`pip install link-assistant-router==VERSION` plus import checks must succeed.

The final job compares an existing crates.io version to the verified Rust
source archive before choosing whether to publish. It waits for the exact
archive to be available, then promotes GitHub to stable/latest. Any registry error keeps
that job skipped and the prerelease intact. Do not use `--skip-existing` to
hide a different published distribution or promote a partially delivered
release manually.
