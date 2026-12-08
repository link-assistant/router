# Release completion template comparison

Issue #860 compared the complete recursive file trees of the six CI/CD
templates. The review selected the GitHub configuration, scripts, release
metadata, and related test files from each tree. It covered workflow triggers,
change detection, checks and their dependencies, versioning, credential
preflight, publication, consumer verification, and recovery. The findings
below came from source review of the pinned revisions.

| Template revision | File tree / CI-related source files | Completion or recovery finding |
| --- | ---: | --- |
| [JavaScript](https://github.com/link-foundation/js-ai-driven-development-pipeline-template/tree/45c1edecd368202ba12969b4592c06ff56133ad4) | 571 / 145 | An existing npm version plus a GitHub draft or prerelease can skip recovery. [JavaScript #350](https://github.com/link-foundation/js-ai-driven-development-pipeline-template/issues/350) |
| [Rust](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/tree/7888b64da9b97206da6a932677133bb3efc918f1) | 384 / 93 | A GitHub draft or prerelease can satisfy completion once the crate and configured container tag exist. [Rust #309](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/issues/309) |
| [Python](https://github.com/link-foundation/python-ai-driven-development-pipeline-template/tree/e387d20da71be0d11b4d6865a62541e521daa1f8) | 352 / 62 | A prerelease can satisfy the GitHub requirement for an existing PyPI version. [Python #196](https://github.com/link-foundation/python-ai-driven-development-pipeline-template/issues/196) |
| [Java](https://github.com/link-foundation/java-ai-driven-development-pipeline-template/tree/ee25497cdc38c06c03352fced8822c5f7f44416c) | 212 / 33 | The next run can skip recovery after GitHub release creation succeeds and the JAR upload fails. [Java #44](https://github.com/link-foundation/java-ai-driven-development-pipeline-template/issues/44) |
| [Go](https://github.com/link-foundation/go-ai-driven-development-pipeline-template/tree/5ff2ceba14a3e8ef0b7a1f8b0d05e6b48e845e5b) | 40 / 30 | Release-page existence can skip recovery before the exact Go proxy version is checked. [Go #31](https://github.com/link-foundation/go-ai-driven-development-pipeline-template/issues/31) |
| [PHP](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/tree/92d88ffdf474aee86f13783b8df8cdd5d9f65daa) | 615 / 146 | The Packagist availability wait can return success when the exact version is absent at its deadline. [PHP #63](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/issues/63) |

Router applies the guide's dispatch receipt, bounded polling, and successful
consumer-visible outcome practices to its two-run release. It keeps publication
on the tag for source identity and registry trust, and gives the main workflow
an explicit success dependency on that tagged run. GitHub promotion depends on
the native builds, image and archive provenance, the applicable lifecycle
policy, and registry publication. A direct tagged dispatch also requires finalization
to pass. The summary distinguishes PR validation, scheduled auditing, and
changelog preparation from a selected release. [CI/CD best practices](https://github.com/link-assistant/hive-mind/blob/main/docs/CI-CD-BEST-PRACTICES.md)

The existing release prerequisites include path-based PR scope, lint and
dependency audit, changeset-style changelog fragments, merge-result validation,
same-SHA JavaScript gates, native architecture jobs, non-cancelling release
queues, registry preflight, and exact npm and PyPI consumer checks. Recovery
uses the immutable tag or verified tagged-run assets. See the [release provenance](release-provenance.md)
and [registry recovery](registry-publishers.md) guides.

For issue #871, the six recursive trees still resolved to the revisions above.
Their workflow and script sources have no invocation of Router's provenance
checker or its index comparison flag. Router now checks the versioned GHCR
image as part of core publication, compares it with `latest` when advancing
that channel, and mirrors the image to Docker Hub after stable promotion.
Reconciliation checks the exact stable release and public registry outputs
before marking earlier prereleases as superseded. The historical verifier
continues to require the original assets of older stable releases.
