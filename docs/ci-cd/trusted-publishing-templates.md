# Issue #848: trusted publishing across the recommended templates

This is a source audit, an unverified patch bundle and a remaining-work inventory,
**not a rollout or verification claim for the templates**. Router PR #854 cannot change another
repository's workflow. No template branch, pull request, registry setting, or
secret was changed by this checkpoint. The template rollout remains unfinished.

The scope is every repository in the
[Hive Mind template table](https://github.com/link-assistant/hive-mind/blob/main/docs/CI-CD-BEST-PRACTICES.md#recommended-cicd-templates),
including supported package registries as well as Docker Hub. The inventory below
pins the source reviewed; moving `main` branches are not verification evidence.

## Source inventory

All repository names below belong to `link-foundation`. Each pin links to the
reviewed tree, with workflow and helper paths relative to that tree.

| Template and source pin | Publication paths reviewed | Source finding and remaining work |
| --- | --- | --- |
| [JavaScript](https://github.com/link-foundation/js-ai-driven-development-pipeline-template/tree/45c1edecd368202ba12969b4592c06ff56133ad4) | `.github/workflows/release.yml`, `.github/actions/publish-dockerhub/action.yml`, `scripts/check-docker-publish.mjs`, `scripts/preflight-credentials.sh`, `scripts/publish-to-npm.mjs` | Docker's composite action requires a token and supplies it directly to login; configuration also requires it. Add trusted-first selection, optional proved fallback, caller OIDC permissions and matching manifest authentication. npm preflight can reject a supplied token after successful OIDC, or reject OIDC without trying a valid fallback. Select one successful path and validate its credential; retain package scope and fatal publication checks. |
| [Rust](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/tree/3af758dde8762d0380f3ef5c79344129e3a29939) | `.github/workflows/release.yml`, `scripts/preflight-credentials.sh`, `scripts/crates-publish-preflight.mjs` | Docker build and manifest logins use only the secret. crates.io OIDC is opt-in and a failed exchange prevents the following fallback step. Prefer the exchange, allow a supplied fallback only through the existing publish probe, and preserve the same-SHA JavaScript prerequisites before every Rust job. |
| [Python](https://github.com/link-foundation/python-ai-driven-development-pipeline-template/tree/d29dfc08c1fe1ca42e6adc52937089d3912fb8c9) | `.github/workflows/release.yml`, `scripts/preflight-credentials.sh`, `scripts/publish_to_pypi.py` | Docker configuration skips publishing when credentials are missing, and both login jobs use the secret. Fail a configured target without a usable credential; add trusted-first selection to preflight, builds and manifests. PyPI workflow publication uses trusted publishing without a token fallback. Add explicit selection and fatal validation/publication for any supplied fallback; audit the separate Twine entry point too. |
| [Go](https://github.com/link-foundation/go-ai-driven-development-pipeline-template/tree/bcb024b9e0b071f6b6667a4610b9f1389bf797b5) | `.github/workflows/release.yml` | Publishes Git tags and GitHub Releases with the job's GitHub token, then verifies module availability. No Docker Hub or external package-upload credential path was found in this workflow. Preserve these native credentials and verify the receiving repository before declaring this row complete. |
| [C#](https://github.com/link-foundation/csharp-ai-driven-development-pipeline-template/tree/1a6c8b030674b05c9cc3c3534169d3b721431cb5) | `.github/workflows/release.yml`, `scripts/nuget-auth.mjs` | Official NuGet/login is attempted when configured; its failure can reach the supplied-key fallback. The helper prefers a successful exchange and checks fallback validity, while leaving package authorization to the actual push. Source appears aligned; its own authentication regressions and complete receiving checks remain unrun here. |
| [Java](https://github.com/link-foundation/java-ai-driven-development-pipeline-template/tree/ee25497cdc38c06c03352fced8822c5f7f44416c) | `.github/workflows/release.yml` | Builds JARs and publishes GitHub release assets with the job token. No Maven Central upload or Docker Hub publishing path was found in this workflow. Do not invent a credential requirement for artifact builds; qualify the actual receiving workflow. |
| [C/C++](https://github.com/link-foundation/cpp-ai-driven-development-pipeline-template/tree/ea8492c7c03496e1aee173b22a756ec48ed0a57a) | `.github/workflows/release.yml`, `scripts/preflight-credentials.sh` | NuGet/login is preferred when configured, but exchange failure stops the job before the secret fallback. Preflight defers that exchange and reports unknown. Add explicit trusted-first selection and a validated supplied-key fallback in both automatic and manual release paths. Preserve package authorization checks. Conan authentication depends on the configured remote; do not claim a generic trusted publisher for arbitrary remotes. |
| [PHP](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/tree/e5c17d52cc81f894e28bc5264fde570935b30aa1) | `.github/workflows/release.yml` | Publishes the Git tag and GitHub release with the job token, then waits for Packagist to import the release. No Packagist upload token or Docker Hub login was found in this workflow. Retain the import and permission checks and qualify this source in its repository. |
| [Swift](https://github.com/link-foundation/swift-ai-driven-development-pipeline-template/tree/0d91d2c3debe528bf92222411806931f44559f40) | `.github/workflows/swift-release.yml`, `.github/workflows/swift-images.yml` | SwiftPM publication uses Git tags/GitHub Releases; GHCR uses the job's GitHub token. Preserve these supported native authentication paths, public pull verification and per-platform publication. No Docker Hub login was found in these workflows. Receiving checks remain required. |
| [Kotlin](https://github.com/link-foundation/kotlin-ai-driven-development-pipeline-template/tree/71ceb3d5a1f3ea3554e0f63b4f11e7f5fabe2b42) | `.github/workflows/ci.yml` | GitHub Releases and GHCR use the job token; optional Maven Central publication receives `CENTRAL_USERNAME`/`CENTRAL_PASSWORD`. Review Central's supported authentication against its current documentation before adding an exchange. No Docker Hub login was found in this workflow. Receiving checks and any supported Central trusted-publishing work remain open. |

## Required behavior for each changed publisher

1. Attempt the registry's supported trusted exchange when its required
   configuration is present. Merely having `id-token: write` proves nothing.
2. A successful exchange takes priority over an unused fallback secret. A bad
   unused secret must not turn a working trusted-publishing run red.
3. If trusted authentication fails or is unavailable, try only a supplied
   fallback. Prove what the registry actually exposes and fail closed when a
   required check is denied or unknown. Never label login or a nonempty string
   as proof of publishing authorization.
4. Use the selected credential in the actual publishing command. Keep login,
   upload, digest, availability and provenance failures fatal. Do not ignore a
   failed push merely because an authentication action succeeded.
5. Keep short-lived credentials within their job, mask them before output and
   exclude remote bodies, signed upload locators and exception strings from logs.
6. Preserve each template's opt-in publishing targets, automatic/manual release
   paths, deadlines, complete checks, source identity and public-consumer checks.
   An enabled target with no usable credential must fail instead of silently skip.

The [source draft bundle](template-drafts/README.md) contains proposed changes
for JavaScript, Rust, Python and C/C++. It includes Docker preflight and both
publishing stages, npm preflight selection, crates.io selection and proof, PyPI
selection in both workflow and standalone publication, and NuGet selection in
preflight and both release paths. Each draft retains the original complete
changed files and projected complete files, the upstream pin and license,
per-file patches, regression source and release fragments. Nothing was applied
or executed in a template repository. Existing fixture paths and probe APIs are
preserved; their complete receiving suites still need verification.

Router's `scripts/dockerhub-auth.mjs` and `scripts/registry-access.mjs` form one
complete Docker helper closure. Its independent regression source is
`experiments/issue-848/dockerhub-auth.test.mjs`. Adoption needs both modules,
receiving workflow wiring and receiving tests; copying a login snippet alone
would leave configuration and preflight inconsistent. Upstream adoption has not
been delivered by this PR.

The registry protocols are different. In particular, PyPI's upload handler
validates request metadata before package authorization; a deliberately malformed
upload returning 400 is not a token-validity proof. NuGet verification keys prove
credential validity without necessarily proving the original key's package glob.
The real upload must still enforce authorization. Consult the
[PyPI upload source](https://github.com/pypi/warehouse/blob/main/warehouse/forklift/legacy.py),
[NuGet trusted publishing documentation](https://learn.microsoft.com/nuget/nuget-org/trusted-publishing),
[npm trusted publishing documentation](https://docs.npmjs.com/trusted-publishers/),
[crates.io authentication action](https://github.com/rust-lang/crates-io-auth-action),
[Docker OIDC setup](https://docs.docker.com/security/authentication/oidc-connections/create-manage/)
and [Central API authentication](https://central.sonatype.org/publish/publish-portal-api/).

## Verification still required

For every supported publisher, draft and run independent cases for successful
trusted authentication with an invalid unused secret; unavailable/rejected
trusted authentication with a valid fallback; absent or invalid fallback;
wrong-package scope; malformed responses; redirects; bounded network failures;
and redaction. Include preflight and all actual publishing entry points. Tests
must establish both selection and the publishing command's failure behavior.

Finally run each receiving repository's complete required checks on its exact
candidate SHA, and perform configured live publication with recorded immutable
package/image identities. Router CI cannot certify workflows that only exist in
another repository. None of those receiving or live checks was run here.
