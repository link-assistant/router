# Issue #760 case study

[Issue #760](https://github.com/link-assistant/router/issues/760) records a
release stuck in partial publication, a run of unattended delivery failures,
and missing repository safeguards. [PR #830](https://github.com/link-assistant/router/pull/830)
carries this work. The issue has no comments or registered sub-issues. The
JavaScript-first transition in #759 and container memory in #745 are separate
work. [The template comparison](template-comparison.md) records the differences
with the shared starting point.

## Timeline

All times are UTC. Run creation timestamps come from the archived GitHub API
responses. The 19-run streak measures completed runs, since GitHub did not create
a run for every nominal hourly cron tick.

| Date and time | Event and evidence |
| --- | --- |
| 2026-10-05 07:12 | [37276463736](https://github.com/link-assistant/router/actions/runs/37276463736) was the last successful delivery run before the issue's observed streak. |
| 2026-10-05 16:12 through 2026-10-09 21:05 | The next 18 scheduled runs failed. The series spans different source revisions and releases. The saved states include a Docker diagnostic for v1.16.0, missing Linux artifacts starting with v1.17.0, a v1.20.0 merge awaiting delivery, and a v1.21.0 candidate. The run at 21:05 has a log and no delivery-state artifact. |
| 2026-10-09 23:22 | [37999931681](https://github.com/link-assistant/router/actions/runs/37999931681) prepared [v1.24.0](https://github.com/link-assistant/router/releases/tag/v1.24.0) at `d0a695b2aac8418f5c1eca1bbbaa31e005bf85a0` and dispatched the tagged publication workflow. |
| 2026-10-10 01:01 | The nineteenth failure, [38011488936](https://github.com/link-assistant/router/actions/runs/38011488936), inspected that exact source, found its tag and prerelease, then reported `artifacts_verified: false`, `state: partial-publication`, and `artifact_error: curl diagnostic failed; inspect saved delivery logs`. See lines 1108–1125 in the hosted `0_delivery.txt`. |
| 2026-10-10 01:06 | [38004133468](https://github.com/link-assistant/router/actions/runs/38004133468) finished. All four native publishing jobs completed, alongside integration builds, image manifest publication, release provenance, and the macOS client lifecycle. The npm job returned `ENEEDAUTH`, PyPI returned `invalid-publisher`, and the final crate publication and GitHub stabilization job was skipped. |
| 2026-11-29 16:36 | [46284978986](https://github.com/link-assistant/router/actions/runs/46284978986), lines 3902–3934, reported `delivered` for v1.26.5 with ancestry and all artifacts verified. The check can establish full delivery for a later version. |
| 2026-11-29 19:26 through 2026-11-30 11:59 | [46300870692](https://github.com/link-assistant/router/actions/runs/46300870692) captured v1.26.6 before its merge was released. [46338456265](https://github.com/link-assistant/router/actions/runs/46338456265), lines 3893–3907, and [46413615691](https://github.com/link-assistant/router/actions/runs/46413615691), lines 3926–3940, reported missing Linux amd64 assets for v1.26.7 and v1.26.8 respectively. The current latest stable release at the follow-up was v1.26.6. |
| 2026-11-30 | Read-only exact-version checks returned HTTP 404 from npm, PyPI, and crates.io for v1.24.0. GitHub still served a prerelease with 17 named assets. Repository settings confirmed and then enabled private vulnerability reporting. |

## Why v1.24.0 is partial

At the tagged revision, [`verify_registries`](https://github.com/link-assistant/router/blob/d0a695b2aac8418f5c1eca1bbbaa31e005bf85a0/scripts/check-delivery.rs)
runs `curl -fsSL` against exact-version endpoints in this order.

1. `https://registry.npmjs.org/@link-assistant%2Frouter/1.24.0`
2. `https://pypi.org/pypi/link-assistant-router/1.24.0/json`
3. `https://crates.io/api/v1/crates/link-assistant-router/1.24.0`

The first two responses feed the package and Python distribution identity and
digest checks. The final response must name the exact Rust crate version.
The command helper at the time discarded nonzero subprocess stderr. The old
delivery log therefore cannot identify the historical curl status or which URL
failed. The npm publish log, lines 300–304, says the command requires an npm
login. The PyPI log, lines 423–444, says the valid OIDC token did not match a
trusted publisher and records a tag ref, `release.yml`, and no environment.
The current HTTP 404 responses establish that all three exact public versions
remain absent. This is a real publication failure. The logs cannot distinguish
the historical reason for npm's missing authorization, such as publisher
configuration, workflow identity, or tooling support. See [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/) and [PyPI's diagnostic guide](https://docs.pypi.org/trusted-publishers/troubleshooting/).

The current verifier now reports each registry's URL, curl status and stderr
in both the job log and the state artifact. Each metadata request has a
10-second connect timeout and 45-second total timeout. A manual delivery
dispatch with `trace=true` also logs each request as it starts. It preserves
the original release ancestry, artifact, checksum and registry checks.

### Recovery and evidence required

The command in the original report, `release_mode=recover`, operates on the
version checked out on main. It cannot select v1.24.0. The current exact-asset
recovery takes `release_mode=retry-registries`, `release_version=1.24.0` and
`source_run=38004133468`. Its source provenance and macOS gates passed in that
tagged run. Its current same-SHA JavaScript gate additionally needs checked-in
inputs such as `js/package.json` and `scripts/ci/package.json`, which the tag
predates. Its subsequent audit and publication jobs also expect source and tool
installers absent from the immutable tag. Publishing through its current npm
command would move the default dist-tag backward, and its GitHub command
explicitly marks the release as latest.

Recovery requires a supported way to qualify the exact historical source using
the required gate, and a historical publishing path that preserves the newest
stable release and npm defaults. A publisher with authority over the exact
registry namespaces and a trusted identity must then publish the existing
attested artifacts. Re-running the old workflow, moving the tag, rebuilding
packages at a new commit, and merely promoting the GitHub prerelease would
violate parts of that recovery contract. The current workflow and policies are
documented in [Registry publisher bootstrap and exact-asset recovery](../../ci-cd/registry-publishers.md).
No historical publication was dispatched.

Main schedules use the default-branch source. The v1.26.8 tagged release
passed both JavaScript gates and the source audit, then stopped at
[registry preflight](https://github.com/link-assistant/router/actions/runs/46348204427/job/141629510377).
The workflow identity successfully authenticated to npm, PyPI and crates.io.
Docker Hub accepted opening an empty upload but returned HTTP 401 on cleanup.
GHCR accepted opening an empty upload but did not return a cleanup location
that the verifier could safely use. The registry preflight blocked packaging.
The GitHub prerelease therefore had zero assets at inspection. The preflight
now distinguishes missing, malformed, foreign-origin and wrong-path cleanup
locators without printing them. On an HTTP 401 from cleanup, it also reports
whether the authentication challenge explicitly requests delete permission for
the current image. Docker Hub's cleanup denial still requires a fresh
credentialed observation or registry authority to resolve. A new
default-branch run must report `state: delivered`, with its exact GitHub run
ID, source SHA, tag and verified registry evidence.

## Why runs appeared as cancelled

The October release workflow shared a concurrency group per ref and permitted
cancellation of running pull-request checks. GitHub's default queue also lets
new arrivals replace pending runs, even with cancellation of running jobs
disabled. The archived main release runs have no job records or runner logs,
which is consistent with pending cancellation. The original cancellation actor
does not appear in the retained evidence. Real Client Capture also allowed
running main jobs to be cancelled. Several runs ended before they produced
runner logs, while [37153069550](https://github.com/link-assistant/router/actions/runs/37153069550)
had jobs that logged cancellation after they started.

The five sampled Mutants schedules from October 6–10 show four shards ending
just after their configured 240-minute deadline. Their `cancelled` results are
consistent with the job deadline. The pull-request release runs and their exact
conclusions are recorded separately. Current push verification jobs use
per-run concurrency groups, and the release workflow preserves its serialized
publication group with GitHub's expanded queue. The check leaves existing job
deadlines in place.

## Repository security settings

Private vulnerability reporting is enabled. On PR #830, GitHub's Dependency
Review action initially returned HTTP 403 at the dependency comparison
endpoint. An attempted organization configuration scoped to this repository
also returned 403 because the credential lacked `admin:org`. The documented
repository administrator endpoint `PUT /repos/link-assistant/router/vulnerability-alerts`
returned HTTP 204. The dependency comparison for PR #830 and the repository
SBOM then returned HTTP 200. GitHub documents that the repository endpoint
enables both vulnerability alerts and the dependency graph. The workflow
now runs the official action directly, with errors failing the check. A
[hosted comparison](https://github.com/link-assistant/router/actions/runs/46472319408/job/142045604233)
completed and found no new high or critical vulnerabilities. See
[GitHub's endpoint documentation](https://docs.github.com/en/rest/repos/repos#enable-vulnerability-alerts)
and the [recorded requests](evidence/security/dependency-enablement.tsv).

The [terminology check](https://github.com/link-assistant/router/actions/runs/46469378514/job/142036230341)
also identified four references to the GitHub feature in the temporary
capability check and its documentation. The workflow calls the official
action directly after the repository setting change, and the case study
uses the feature's full name. The [first run of the direct job definition](https://github.com/link-assistant/router/actions/runs/46483593839/job/142077133653)
stopped at JavaScript admission because its event condition lacked the
parentheses required by the existing workflow auditor. The event check uses
the same guarded form as the other PR-only jobs.

The first CodeQL matrix completed for all four languages. Its Actions scan
flagged 15 steps following the manual JavaScript lane's `inputs.sha` checkout.
The workflow audit requires callers to pass the event commit, an exact release
commit resolved from its tag, or a resolved benchmark base. Each stage checks
that the checkout matches the supplied commit before running project commands.
Both setup actions now explicitly disable dependency caching in the reusable
lane. The Node setup action otherwise consults the checked-out package metadata
for automatic npm caching. The [next Actions scan](https://github.com/link-assistant/router/actions/runs/46472319408/job/142045604384)
reported the same 15 findings. The reusable workflow now also sets
`cache-mode: none` to disable read and write access at the cache-token level.
Its source policy rejects attempts to remove that restriction or override it
in a job. The pinned actionlint has a narrowly scoped exception for this
GitHub-supported field while [actionlint's parser update](https://github.com/rhysd/actionlint/pull/745)
is open. CodeQL tracks cache-mode support in its
[upstream issue](https://github.com/github/codeql/issues/23006).
See the [Actions query](https://github.com/github/codeql/blob/4076c29c01b84116efd1d7c3e3f9cf5cc7fdf3b3/actions/ql/src/Security/CWE-349/CachePoisoningViaPoisonableStep.ql)
and [GitHub's cache-token policy](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching#controlling-cache-access-with-cache-mode).

The first PR release audit and the [November 30 main audit](https://github.com/link-assistant/router/actions/runs/46467743547/job/142024273485)
rejected yanked `sha2` 0.11.2 in the workspace, fuzzing, and Cargo semver-checker
lockfiles. The crates.io index shows 0.11.3 retains the same runtime dependency
constraints and is available. The three operational locks use that version and
checksum without changing audit policy. The [next PR audit](https://github.com/link-assistant/router/actions/runs/46469378514/job/142036230221)
passed across the operational lockfile inventory.

The first cargo-deny policy run that reached the dependency graph accepted the
workspace registry sources. It identified MIT-0 in `borrow-or-share` and
CDLA-Permissive-2.0 in the WebPKI trust-store crates. The allow-list now includes
[MIT-0](https://spdx.org/licenses/MIT-0.html) and limits
[CDLA-Permissive-2.0](https://spdx.org/licenses/CDLA-Permissive-2.0.html) to
`webpki-roots` and `webpki-root-certs`. The [next root policy run](https://github.com/link-assistant/router/actions/runs/46472319408/job/142045604202)
passed. The fuzz check also found that its
standalone lockfile recorded Router 1.25.7 while the path dependency was
1.26.8. Release preparation now updates and commits both locks with the new
package version. The release automation regression inspects both committed
versions. The [coverage workflow](https://github.com/link-assistant/router/actions/runs/46472319319/job/142055220130)
found that an existing workflow test still expected the old single-file staging
statement. The test now checks that both locks are synchronized and staged,
alongside the behavioral regression that inspects the actual release commit.
The [next fuzz policy run](https://github.com/link-assistant/router/actions/runs/46472319408/job/142045604073)
accepted the locked sources and found that `libfuzzer-sys` bundles LLVM's
LibFuzzer under the [NCSA license](https://spdx.org/licenses/NCSA.html).
The license exception applies to that crate only.

Main's rules currently prevent branch deletion and non-fast-forward updates.
`Workflow policy required` is available on this PR, and needs to be added as a
required status check once the default branch emits it for every pull request.
Enabling it first would leave unrelated pull requests using the current
path-filtered workflow waiting on a check they cannot produce.

## Broken links and hosted workflow findings

The first live documentation scan found 1,871 links and reported 23
errors. Its bounded retry recovered 19. The four remaining links pointed to
old LiteLLM branch paths and an unavailable Axum API page. The maintained
documentation now points to LiteLLM's public provider, proxy and Anthropic
guides and the exact Axum version's method-routing source.

The first workflow-policy job passed actionlint, zizmor, the Rust workflow-tool
check and the scheduled reporter regressions. Its separate artifact fixture
then failed with `Artifact not found` within one second of the successful
upload, although GitHub's REST listing later returned the artifact by ID. This
matches [actions/download-artifact#505](https://github.com/actions/download-artifact/issues/505).
The workflow now starts the fixture upload before the offline checks and uses
its run-attempt number in the name. The [follow-up job](https://github.com/link-assistant/router/actions/runs/46469378400/job/142033829229)
downloaded the fixture, verified its digest and compared the extracted bytes.
The two results and suggested bounded retry are recorded in the
[upstream report](https://github.com/actions/download-artifact/issues/505#issuecomment-7286075479).

## Requirement and verification ledger

| Issue requirement | Root cause and implementation | Acceptance evidence |
| --- | --- | --- |
| 1. Diagnose, recover, and show the next hourly main pass | Historic command helper hid curl stderr. The tag's publication failed at npm and PyPI and could not reach the final crate and GitHub promotion. The verifier now prints per-registry failures and accepts default-off tracing. | Full tagged and scheduled logs plus registry checksums and status responses are archived. Rust regression source is registered in release CI. Historical recovery and the next passing main schedule are outstanding. |
| 2. One issue per scheduled workflow | Delivery, Verify GitHub Releases, and Fuzz produced Actions results without an issue writer. Each now has a terminal default-branch scheduled observer with job-scoped write access. It opens on the first failure, refreshes the same issue, closes it on success and reopens it for a new failure. It handles skipped checks after a gate failure, queued runs and stale reruns. | Mock API regression covers creation, update, close, reopen, pagination, stale attempts and API errors. Live publication of incidents requires the code on main and a scheduled failure followed by recovery. |
| 3. Workflow lint and security as a required check | Main gained actionlint and zizmor after the October report through #827. PR #830 adds the existing Rust per-job tool installation checker, its regression, and a single aggregate that covers all three checks and the same-SHA gate. | Verify `Workflow policy required` on the PR and GitHub's main branch rules. The aggregate is present on every PR and merge-group event. |
| 4. CodeQL, dependency review and Rust dependency policy | Release Cargo audit existed without routine independent execution or cross-language scanning. New security CI scans Rust, Python, JavaScript/TypeScript and Actions, reviews PR dependencies, runs the existing lockfile audit weekly and applies cargo-deny license and source policies. | Inspect all CodeQL matrix results and both cargo-deny jobs. The repository dependency comparison now returns HTTP 200, and the hosted action must complete. Weekly audit and release audit use the existing lockfile inventory. |
| 5. Documentation link checks | Main gained changed-document validation after the report. It cannot catch external links expiring in unchanged files. Whole maintained-docs scanning now runs on relevant changes and weekly, retries transient failures and suggests Web Archive replacements. | Inspect hosted Lychee output and fix or explicitly exclude current failures. Check the archived helper tests and that genuine broken links still fail. |
| 6. Repository hygiene | The pinned template and Router's baseline lacked the community health files. Router adds conduct and private reporting policies, issue forms and a PR checklist. | The repository API confirms private vulnerability reporting enabled. GitHub community templates should be read from the default branch after merge. |
| 7. Keep push runs on main | By the November baseline, existing workflows set `cancel-in-progress: false`; shared groups could still replace an already queued run. Push verification uses per-run groups. The release retains the maximum queue to serialize writes. | The JavaScript workflow auditor rejects cancellation and shared push groups that discard queued runs, with source mutations for both cases. |
| 8. Compare to the shared template | The October report drew on the Rust pipeline template. Router also has native release attestations, immutable JS admission, package registries, and specialized integration workflows. | See the [pinned comparison](template-comparison.md) for adoption and differences by feature. |

## Upstream components and observations

The [OCI Distribution Specification](https://github.com/opencontainers/distribution-spec/blob/main/spec.md#pushing-a-blob-monolithically)
allows an upload location to point at another server. The release preflight
keeps its registry bearer on the authenticated origin. The reference
[Distribution upload handler](https://github.com/distribution/distribution/blob/83264b36678b830a36faebd2d89a877fd207eeb0/registry/handlers/blobupload.go#L36)
uses `DELETE` to cancel an upload. Its [authorization handler](https://github.com/distribution/distribution/blob/83264b36678b830a36faebd2d89a877fd207eeb0/registry/handlers/app.go#L974-L1004)
requires `delete` for that method. Router requested a `pull,push` token, and
Docker Hub's HTTP 202 followed by 401 is consistent with a separate cleanup
scope. The archived response lacks the authentication challenge needed to
confirm Docker Hub's required scope. The diagnostic can report a matching
scope on a subsequent run while keeping the challenge header private. The
retained GHCR log groups a missing location and a rejected destination into one message, so it
cannot distinguish a registry protocol error from the client's narrower
credential policy. The new diagnostics separate those outcomes.

The [GitHub CodeQL language and build reference](https://docs.github.com/en/code-security/code-scanning/creating-an-advanced-setup-for-code-scanning/codeql-code-scanning-for-compiled-languages)
supports Rust's no-build mode. This avoids compiling the Router workspace to
extract CodeQL information. GitHub's [Dependency Review action](https://github.com/actions/dependency-review-action)
uses the dependency graph to compare the pull request to its base. RustSec's
[cargo-audit](https://github.com/rustsec/rustsec/tree/main/cargo-audit) checks
advisories while [cargo-deny](https://github.com/EmbarkStudios/cargo-deny)
enforces license and registry origin policy.

The existing [Lychee retry report](https://github.com/lycheeverse/lychee/issues/2297)
describes connection resets and TLS setup failures that may escape the original
retry path. The template's recheck script supplies a bounded workaround.
The Web Archive step suggests recovery links and leaves the live-link result
intact. The registry responses and historical logs identify repository publishing
and observability failures. They provide no reproducible new npm, PyPI, crates.io
or GitHub defect to report.

## Evidence bundle

See [the evidence index](evidence/README.md) for complete logs across the streak,
artifact IDs, exact-tag jobs, the API snapshots, and instructions to reassemble
the release logs.
