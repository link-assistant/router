# Template review

The six text files record the recursive GitHub tree revision, the API's
`truncated` flag (false for all six), then every file path. The matching
TSVs index the pinned contents outside historical `docs/` and `dev/`
trees, including **all 41 workflows**, local actions, hooks, policy files,
build metadata, scripts, experiments and tests. [Router](router.tsv) uses
all 25 workflows, all other `.github` files, scripts, pre-commit policy and
the issue 827 and 865 fixtures at the implementation checkpoint. SHA-256
identifies file contents. The last column is a search index of control
references such as checkout, full history, deadline, release and recovery.
It includes comments and tests. A mention alone does not demonstrate a check
passed. The comparison below follows the code that makes each decision.

| Source and inventory | Total files / indexed / workflows | Relevant comparison and decision |
| --- | ---: | --- |
| [JavaScript](https://github.com/link-foundation/js-ai-driven-development-pipeline-template/tree/454b633e495d842b9911106d26b712f3a43e50f6) [index](js.tsv) | 584 / 326 / 9 | Same-revision JS gate, runtime setup, lock audit, artifact transport and infrastructure reruns. Router keeps the four active fatal stages and suspended translation checks. Observe the owned process from spawn through teardown and retain errors on both runtimes. |
| [Rust](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/tree/8ce99390e1c7f3549106ae7921f0184be0aec0a0) [index](rust.tsv) | 388 / 195 / 9 | The infrastructure workflow and unacquired-jobs helper require an explicit annotation, missing runner and no steps. Router already uses annotation evidence in scheduled reports. Its release ledger permits three retries, so adding the template's two retries would create competing publishers. Preserve exact run identity and report interrupted jobs. |
| [Python](https://github.com/link-foundation/python-ai-driven-development-pipeline-template/tree/d22a817e26884b15314a2244057d44caa358c09f) [index](python.tsv) | 355 / 222 / 8 | Scheduled health reads paginated open PRs. Both projects separate policy tests on PRs from the repository-wide scan. Preserve the two independent thresholds and reject malformed rows. [Reported shared defect](https://github.com/link-foundation/python-ai-driven-development-pipeline-template/issues/224). |
| [Java](https://github.com/link-foundation/java-ai-driven-development-pipeline-template/tree/a18f6f431ebaffc490bdf299f50f8f853da16759) [index](java.tsv) | 217 / 71 / 4 | The release-state helper inspects tag identity, draft, prerelease and files. Router also checks nonempty uploads and the exact immutable matrix. Keep the current and historical decisions separate. Maven dependencies remain locked in the real-client fixture. |
| [Go](https://github.com/link-foundation/go-ai-driven-development-pipeline-template/tree/2f3d80425b8dd850b84f365db2bf5c8fd629742d) [index](go.tsv) | 43 / 43 / 4 | Git comparison and module availability distinguish diff inputs from published output. Router retains arbitrary history for release decisions and fetches the exact merge parents for contracts, semver and mutation scope. The generated client job still exercises Go. |
| [PHP](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/tree/a63813ad0cee1f7f7615a985461178a6696476ca) [index](php.tsv) | 618 / 122 / 7 | Credential preflight, bounded child cleanup, Packagist availability and dependency checks. Use graceful termination and a bounded force signal for the owned process. Keep publication credentials out of PRs. Update the PHP client tool without unrelated lock rewrites. |

The template runner recovery workflows in JS, Rust, Python, Java and Go already
cover the unassigned-runner condition. No equivalent managed Router daemon,
three-way contract matrix stall or exact Router release ledger was identified
in those templates. Full-history checkouts for provenance and general commit
comparisons alone do not demonstrate the downstream bug. Earlier publication
reports are linked in the [prior comparison](../../../../../../../docs/ci-cd/release-template-comparison.md).

## Applying the [CI/CD guide](https://github.com/link-assistant/hive-mind/blob/e77820aea1fd382d4010a8e39187dda1e7440ffb/docs/CI-CD-BEST-PRACTICES.md)

| Guide sections | Router implementation and constraints |
| --- | --- |
| 1–5 Scope, size, formatting, static checks, early failures | `ci-scope.mjs`, `check-file-size.rs`, lint, TypeScript and both JS runtimes precede native work. Preserve all matrix members, failure receipts and deadlines. |
| 6–10 Version, merge result, hooks, release, concurrency | Patch fragment, merge-ref checkout with both parents, pre-commit policy, release and recovery workflows. Keep serialized publication and bounded, deduplicated attempts. |
| 11–15 Secrets, docs, native images, workflow lint, dependencies | Secret scan, documentation and links profiles, native image builders, workflow tools, CodeQL, locked dependencies and the dedicated health policy. No additional package manager or hosted runner required. |
| 16–17 Publishability and independent observations | Registry preflight and exact public distribution probes, Docker Hub mirror, historical inventory and live Dependabot checks. Main reports missing external assets and stale PRs. Pull requests exercise fixtures without mutating releases or other PRs. |
