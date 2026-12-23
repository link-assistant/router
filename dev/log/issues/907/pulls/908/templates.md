# Template comparison

The recursive GitHub trees were untruncated. Each blob in the six source archives was checked against its tree ID, accounting for CRLF export of the Java wrapper. `trees/revisions.tsv` records language, main revision and truncation flag. The per-language compressed TSVs include every file. The Router comparison covers all 265 tracked files under .github and scripts at 9baa0c657.

Read with `zcat trees/js.tsv.gz`. Columns identify path, Git blob, candidate Router counterpart, mapping type and content indicators on each side. Identical and same-path matches use exact paths. Topic matches use names to locate the closest policy area. Tooling is the general workflow-policy entry point. Other files stay in the inventory even if unrelated to CI. Indicators flag references to deadlines, retries, provenance, scope, pins, permissions, staged publication, uploads, audits, runner acquisition, concurrency, skips and registries. A textual hit alone does not demonstrate behavior. Historical case studies in template trees are distinct from their active scripts.

| Template | All files | Workflows | Scripts | Finding and application |
| --- | ---: | ---: | ---: | --- |
| [JS/TS](https://github.com/link-foundation/js-ai-driven-development-pipeline-template/tree/72a3856ce59b7c71ffcc7a791da47fc5e707deaa) | 580 | 9 | 81 | github-release-state validates identity and public flags. Keep the equivalent exact-tag checks, distinguish unknown reads from absence and confirm suspect assets. Adopt explicit acquisition evidence from rerun-unacquired. |
| [Rust](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/tree/73cf342af3746784fd4605865765c9b97d1e9574) | 385 | 9 | 66 | check-release-needed requires registry evidence plus a stable page. Keep Router's stricter file, attestation and digest gates. Extend both Rust readers to reject empty uploads. Preserve the JavaScript gate and CI-only Rust execution. |
| [Python](https://github.com/link-foundation/python-ai-driven-development-pipeline-template/tree/d22a817e26884b15314a2244057d44caa358c09f) | 355 | 8 | 36 | check_release looks up the exact PyPI version but accepts missing GitHub flags. Router checks explicit booleans and exact identities. Reported [Python 218](https://github.com/link-foundation/python-ai-driven-development-pipeline-template/issues/218). |
| [Java](https://github.com/link-foundation/java-ai-driven-development-pipeline-template/tree/5d3964a869291580006eeb0da6adf42e99e7149b) | 215 | 4 | 17 | github-release-state enumerates JARs. Router uses per-tag matrices for archives, SBOMs and checksums. The Java script omits prerelease and coerces sizes. Reported [Java 52](https://github.com/link-foundation/java-ai-driven-development-pipeline-template/issues/52). |
| [Go](https://github.com/link-foundation/go-ai-driven-development-pipeline-template/tree/2f3d80425b8dd850b84f365db2bf5c8fd629742d) | 43 | 4 | 24 | runner-acquisition distinguishes cancelled jobs from actual capacity failures. Apply per-attempt paginated job and annotation reads and keep incidents open. The proxy visibility probe is analogous to Router's registry checks. |
| [PHP](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/tree/13d0284c110d151ca8565ebd31b0c8e6865f1268) | 617 | 7 | 46 | The exact Packagist check is useful. GitHub.php relies on CLI exit status alone. Require evidence after successful client commands in Router. Reported [PHP 85](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/issues/85). |

The earlier six publication reports are closed. Their status is in `template-issues.tsv`. No template contains the Router-specific Codex selector or listener test. The acquisition failure is a hosted capacity event. Scheduled reports use read-only check access. Retrying whole privileged release workflows for a cancelled job could repeat unrelated writes. The existing reconciler remains responsible for bounded retries on eligible tags.

## Hive Mind coverage

The [guide](https://github.com/link-assistant/hive-mind/blob/20b1c1cdd70fadd1ea39cc650a17d9426251f81a/docs/CI-CD-BEST-PRACTICES.md) supplies the following review checklist.

| Sections | Router implementation |
| --- | --- |
| 1–2, scope and size | ci-scope.mjs includes the new verifier and regressions. Keep check-file-size.rs and split compressed evidence under the pre-commit limit. |
| 3–5, formatting, static checks and ordering | Retain format and lint checks and the manual JavaScript prerequisite for native jobs on the same SHA. Independent matrix members finish even on failure. |
| 6–9, versioning, merge result, hooks and release | Patch fragment under changelog.d, integrated PR tree, staged-file hook checks, tagged release workflow with explicit primary and supplemental results. |
| 10–12, concurrency, secrets and docs | Keep grouped PR cancellation separate from queued release recovery, secret-scan.yml and documentation plus public links checks. Offline captures need no secrets. |
| 13–14, images and workflow lint | Retain native multi-platform packaging, digest verification, [actionlint](https://github.com/rhysd/actionlint), [zizmor](https://github.com/zizmorcore/zizmor) and exact observer permissions. No new action or library dependency. |
| 15–16, audit and preflight | Keep dependency audits, registry preflight and immutable tag verification fatal. Only report an upload complete with a positive integer size. |
| 17, external changes | Separate runner availability from assertion failures, pin the moving-client regression, require diagnostic uploads and named capture outcomes, re-read stale lists and surface exact historical gaps. Keep optional crash reproducers conditional. |

The reusable workflows, artifact transport, changelog, preflight and receipt logic already cover the applicable template roles. Example application releases, unrelated package managers and desktop distribution targets do not correspond to Router deliverables.
