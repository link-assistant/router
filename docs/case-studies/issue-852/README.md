# CI/CD audit for issue #852

This audit belongs to [issue #852](https://github.com/link-assistant/router/issues/852)
and [PR #853](https://github.com/link-assistant/router/pull/853). The maintainer's
[release recovery request](https://github.com/link-assistant/router/pull/853#issuecomment-7415428804)
is included. The initial issue has no required sub-issues. The recovered commit
`a6984ea039448c81167fd0f006c86c2a92e10daf` contains investigation evidence, not
an implementation. Its logs are historical, not verification of this PR.

## Requirements and implementation

| Requirement | Implementation / evidence | Verification boundary |
| --- | --- | --- |
| Investigate every current CI workflow, including green runs with warnings | Latest completed run per tracked runnable workflow in `github/latest-workflow-runs.json`; original failure logs and selected full green-job logs | Run timestamps and head SHAs distinguish old failures from current results |
| Fix false-negative change detection | Checked synthetic PR merge; cumulative event push range only with exact preceding successful code-job receipts; NUL paths; uncertainty runs all code jobs | Independent mocked cases and a real tiny Git history regression in `detect-code-changes.test.mjs` |
| Avoid a skipped workflow masquerading as passed code checks | `ci-previous-head.mjs` requires every named code job, exact latest run attempt, head and branch; rejects skipped/missing/duplicate jobs | `ci-previous-head.test.mjs`; PRs never reuse historical incremental evidence |
| Fix cache disk exhaustion and duplicate immutable writers | Rust caches retain registry/Git sources, drop `target`, and use new namespaces; test job owns the shared OS source cache; CodeQL TRAP disabled; setup-node implicit caches disabled | `workflow-regressions.test.mjs`; no test command or platform removed |
| Detect security findings behind green SARIF delivery | Fail-closed SARIF gate requires successful extraction and no unreviewed finding; preserve raw and fingerprinted reports | `check-codeql-results.test.mjs`; four CodeQL languages retained |
| Resolve false-positive findings explicitly | Individual rule/path/fingerprint/source-SHA256/occurrence reviews in `.github/codeql/accepted-findings.json` with pinned source and reasons | Changed source, extra occurrences and missing fingerprints invalidate acceptance; no query-wide exclusion |
| Repair real URL regex performance findings | Linear trailing-slash removal shared within JavaScript and paired native TypeScript source | `url-text.test.mjs`, including bounded long strings |
| Make release inventory correct | Paginated published release tags; drafts cannot satisfy a tag; highest numeric stable version excludes drafts/prereleases | `select-stable-release.test.mjs`, `published-release-tags.test.mjs` |
| Prevent historical retries moving consumer defaults backward | Per-registry serialized channel writers; highest published canonical version, including unfinished pages, bounds `latest`; older npm version uses a version-specific tag | `release-channels.test.mjs`; unknown inventory fails closed |
| Adopt job deadline policy without weakening suites | Every concrete workflow job needs an explicit numeric cap; documented numeric exceptions preserve existing long complete jobs | `check-workflow-budgets.mjs`, exceptions and independent object fixtures |
| Compare all six complete template trees and CI source closures | Six complete path/blob/role inventories linked below, pinned source bundles and licenses | Source comparison, not execution or claimed cross-language parity |
| Report shared template defects | Nine source-evidence reports and existing Java/JavaScript issues linked below | No peer test execution was claimed |
| Prepare release normally | Patch changelog fragment; existing metadata-only release writer retained | No manual version bump, retagging or release protection bypass |

## Complete template comparison

All recursive tree entries, including directories, are compared by exact path,
Git blob identity and applicability. Every UTF-8 text blob is retained at its
immutable pin, including local imports, test fixtures and license files. Binary
and nonregular entries are enumerated separately. No template was installed,
built or executed. Full source retention and path comparison do not establish
behavioral equivalence of sample applications; CI adoption is assessed below.

| Template | Pin | Recursive entries | Complete text blobs | Detailed comparison |
| --- | --- | ---: | ---: | --- |
| JavaScript | `45c1edecd368202ba12969b4592c06ff56133ad4` | 642 | 555 | [all paths](js-tree.md) |
| Rust | `3af758dde8762d0380f3ef5c79344129e3a29939` | 435 | 349 | [all paths](rust-tree.md) |
| Python | `d29dfc08c1fe1ca42e6adc52937089d3912fb8c9` | 381 | 350 | [all paths](python-tree.md) |
| Java | `ee25497cdc38c06c03352fced8822c5f7f44416c` | 242 | 212 | [all paths](java-tree.md) |
| Go | `bcb024b9e0b071f6b6667a4610b9f1389bf797b5` | 49 | 40 | [all paths](go-tree.md) |
| PHP | `e5c17d52cc81f894e28bc5264fde570935b30aa1` | 691 | 607 | [all paths](php-tree.md) |

The reproducible source collectors and tree-report writer are in
`experiments/issue-852/`. Raw evidence lives under
`dev/log/issues/852/pulls/853/templates/`. Each `*-closure-index.json` enumerates
text parts, binary entries and archive transformations. Its `bundle` lists
ordered TAR fragments and each original member's byte count/SHA256. Concatenate
the bundle fragments, check its hash, and read its members with a TAR reader
without extracting or executing them. Each original `.json.gz` member yields
JSON with repository, commit and original path-to-source bindings. For
`splitParts`, join the named member bytes before gzip-decompressing. The
consolidation preserves every original gzip byte and member name; its independent
transport regression runs in workflow policy. The Java archive transforms
`mvnw.cmd`; its original Git blob was fetched independently and verified instead.
No external binding was renamed in copied source. The adapted CodeQL gate and
its original complete regression ancestry retain the Rust template's Unlicense.

## CI control comparison and best-practices adoption

The reference is the complete 675-line Hive Mind
[CI/CD best-practices document](https://github.com/link-assistant/hive-mind/blob/284977c3f0849590c30807d2868b3a25262a44ec/docs/CI-CD-BEST-PRACTICES.md),
also retained in this investigation. The matrix covers workflow entry points,
local actions, their helper/import/test closure, package/lock/config files,
release metadata and repository conventions. Language sample applications,
vendored artifact transport, generated clients and historical case studies are
identified in the complete file inventories rather than copied over Router.

| Control family | Template observations | Router decision / source |
| --- | --- | --- |
| Relevant changes and last green evidence | JS has careful Git path/placeholder handling; Rust uses successful-run metadata; Python/Go/PHP extension lists miss inputs; Java swallows comparison errors | Implement cumulative checked-merge detection and exact code-job receipts. Preserve Router's explicit docs/evidence exclusions. Any other input counts as code. Unknown history widens checks. Do not copy peer false-negative lists. |
| Draft and ready checks | Templates split fast commit checks from ready gates; some cancel superseded PR work | Preserve Router's required same-SHA four-stage manual JavaScript lane and complete Rust suites. Add `ready_for_review` to the release caller; keep existing PR events and never cancel main/ready acceptance. Translation strict stages remain suspended and preserved. |
| Status aggregation | JS checks aggregate coverage; Go/PHP status helpers distinguish infrastructure cancellation from failure | Individual fatal checks and the workflow conclusion retain failed prerequisites; the pipeline summary explains them. The workflow-policy required job rejects unsuccessful prerequisites with explicit expected skips. Preserve same-SHA JavaScript aggregate; skipped code jobs are not previous-head evidence. |
| Deadlines | Templates enforce 30-minute ordinary budgets with explicit bounded long-job exceptions and warning wrappers | Add structural numeric deadline enforcement for all 22 workflow files, including matrix rows and the suspended strict lane. Retain every original complete command, matrix member and deadline. |
| Formatting, file size and hooks | Templates check full repository formatting/line limits and staged hooks | Retain Router `fmt --check`, Clippy, file-size/changelog checks in gated CI. New files stay below 1000 lines; archived/generated oversized files are not reformatted as a CI repair. Pre-commit-equivalent checks are recorded separately. |
| Whole source, lock and compiler checks | Rust template uses locked tools and independent JavaScript provenance; Python avoids false-success Git failures; Java audits plugin closure | Router keeps exact source checkout, committed tool locks, strict TS/declaration checks and no local Rust tools. No dependency tree or compiler installation was added locally. |
| Release metadata and queue | JS/Go/Python/PHP helpers separate human source from version/changelog/lock metadata and retry rebases; Java has open fragment-loss/concurrency findings | Preserve Router serialized `version-and-commit.rs`, fragment collection, actual merge ancestry, ordinary push/rebase retries and no force push. Add distinct noncancelling queues for mutable channel writers. |
| Registry access | PHP proves Git receive-pack/Packagist access; JS/Rust/Python use registry-specific preflights and bounded visibility retries | Router already proves crates.io, npm OIDC, PyPI mint/burn, Docker Hub and GHCR write paths. The #847 cleanup correction is already present: do not reintroduce a false denial when upload cleanup is outside token scope. Unknown access remains fatal. |
| Recovery and exact artifacts | Peer helpers check existing versions, immutable package bytes and observable registry availability | Preserve Router exact-version receipt, hash and attestation checks; source-commit and macOS lifecycle gates remain fatal. Add stable/published inventory separation and monotonic channel selection. An older immutable tag cannot inherit a repaired workflow silently. |
| Native container builds | JS/Rust local actions support Buildx acquisition and Docker publication | Router already builds amd64 and arm64 on native runners, verifies manifest platforms/labels, DNS/runtime behavior and attestations. No QEMU or architecture removal. |
| Cache ownership | Rust source caches omit compiled target output; JS has an open implicit npm-cache writer report; Python fixed schedule-only TRAP writes | Drop Router target caches that exhausted disk, change namespaces, preserve source-cache writer ownership, disable TRAP and implicit setup-node package caches in changed jobs. No dependency/build cache deletion hook. |
| Secrets and untrusted logs | JS/Go log helpers protect Actions workflow-command parsing; Rust secretlint adapts fixtures; PHP protects process boundaries | Router secret scan remains read-only/redacted; changed paths and SARIF diagnostics are JSON-quoted; shell/API calls pass validated structured values. No credential values are retained in the audit. |
| Dependency vulnerability and policy checks | All templates audit resolved locks on changes/schedules; Java's release audit gating is tracked upstream | Preserve all operational/CI Rust and npm locks, locked Python audit, dependency review, cargo-deny licenses/sources and Dependabot health. Do not replace locked audits with metadata-only checks or skip an immutable failing tag. |
| Security scan completeness | JS/Rust/Python have SARIF result gates; PHP upload alone does not reject findings | Adopt and extend the Rust gate, including extraction diagnostics, malformed results, all severities, explicit individual reviews and safe diagnostics. Keep four languages and all original query packs. |
| Workflow lint and supply chain | Templates pair actionlint/ShellCheck/Pyflakes with medium-confidence zizmor and immutable actions | Router already uses those analyzers, pinned action digests, minimal job permissions and checkout credentials disabled. Preserve explicit same-repository annotations; new deadline policy and focused tests join this existing lane. |
| Documentation and public links | JS/Rust/Python/PHP retry transient links, retain reports and treat archive advice separately from actual failure | Router already distinguishes transport retries, unsafe/private endpoints, missing required docs and genuine broken public links. Existing scheduled reporters use exact run IDs and do not manufacture passing status. |
| Artifact transport and static sites | JS/Python own complete artifact implementations; Rust has safe independent extraction; language examples include Pages/desktop applications | Keep Router pinned official upload/download plus bounded safe extraction and round-trip regression. Do not import template Pages/desktop release artifacts that Router does not ship. Generated Java/Go/PHP clients remain covered by `bindings.yml`; no unrelated Maven/Packagist module publication is invented. |

## Confirmed findings and original evidence

- **Release drift:** run [47359170729](https://github.com/link-assistant/router/actions/runs/47359170729)
  was created after the issue's original failing verifier and identifies only
  `v1.28.1` as an orphan. In its retained full log, lines 5345 onward name that
  tag. The separate latest-stable provenance job succeeds for `v1.30.0`.
- **Cache disk exhaustion hidden in a green run:** Linux job `145010252732` of
  [47318367910](https://github.com/link-assistant/router/actions/runs/47318367910)
  reports `zstd` error 70 / `No space left on device` at lines 14694–14698.
  The cached `target` tree is the source of the oversized cache, not a failing
  test assertion. Remove it from CI caches rather than increase host disk needs.
- **Old audit failures:** the old `pin-project-lite 0.2.18` failures are not
  evidence against current main. Direct source review of the `v1.28.1` root
  and fuzz lockfiles shows `0.2.19`; no new audit of that tag has yet been run
  in this draft. Preserve immutable tagged audits rather than infer a result.
- **Old registry preflight failures:** run `47219265822`, preflight log lines
  197–203, rejected upload cleanup after successful upload initiation. #847's
  existing source correction handles cleanup scope separately. Its historical
  macOS runner-acquisition failure is independent of package correctness.
- **Green security delivery:** exported pinned SARIF contains 244 reported
  occurrences: Rust 148, JS/TS 83, Actions 12, Python 1. Four URL regex sites
  are repaired; an implicit npm cache site is repaired; 239 remaining occurrences
  have individual source-bound reviews. Eleven Actions occurrences were already
  dismissed upstream but are still explicitly accounted for locally. Exported
  API SARIF omits invocation evidence and is not passed off as complete raw
  analysis. CI retains the action's raw and fingerprinted SARIF instead.
- **Source comparison is not execution:** complete trees and original import/test
  ancestry support review. They do not prove a receiving repository or translation
  compiler is qualified, and this PR does not certify translation or strict parity.

The complete historical check-annotation inventory is retained as
`github/all-workflow-annotations.json.gz`, with its read-only collector in
`experiments/issue-852/collect-workflow-annotations.py`. It covers all **177**
checks of the **16** completed main-branch workflow runs, from the 22 tracked
workflow inventories (reusable workflows report through callers; six entries
have no independent completed main run). Every check page and every annotation
page was collected, with exact count agreement. The 15 annotations comprise:

- One warning: the already diagnosed oversized Cargo-cache save failure.
- One failure: the already diagnosed orphan release page for `v1.28.1`.
- Thirteen notices: six runner-capacity advisories, six compiler-cache statistics
  (including the visible errors investigated above), and one truthful statement
  that the ordinary pipeline did not promote a release.

Runner queue capacity is a GitHub infrastructure advisory, not a passing native
test or a code failure. Preserve every requested platform and its original cap.
Annotations complement the retained full logs; their absence does not prove a
scanner analyzed every file or that a green job emitted no warnings.

## First checkpoint results and coordinated repairs

The first published checkpoint is `eaf2caae2240029606a63fbf3acad595004e53df`.
Its four manual JavaScript stages pass in every active caller; Linux, macOS
and Windows tests also pass. All nine workflow runs are complete (three
supplemental callers skip draft PRs). The following
failures are retained as evidence, not silently replaced by local results:

| Failure | Exact evidence | Repair / remaining boundary |
| --- | --- | --- |
| Workflow policy's existing tagged-crate regression rejects the later tools checkout | `workflow-policy-47372288876.log`, lines 4182–4198 | Assert immutable source on the first checkout; independently permit the isolated policy checkout after crate publication. All 15 existing issue-805 cases pass locally. |
| Terminology scanner flags original upstream filenames in the complete template inventories | `lint-145181618058.log`, lines 1886–1899 | Allow only the three exact upstream filenames; retain all other terminology rejection and add native regression source. Native execution remains CI-only. |
| JS CodeQL cannot parse the deployment verifier's substitution placeholder | `codeql-javascript-145180682309.log`, lines 31656 and 31691–31692 | Use a valid JavaScript identifier as the Rust substitution marker; independent regression parses static/rendered source and executes mocked removed-route probes. |
| Rust CodeQL reports 112 incomplete-analysis diagnostics | `codeql-rust-145180682133.log`, lines 1663–1775; complete fingerprinted SARIF retained | 103 files are outside loaded manifests, six macro expansions fail, two sibling includes fail, and one type-inference diagnostic has no location. Load the existing sibling fixtures into the analyzer VFS and retain a bounded query locating the type warning. These changes remain unverified until fresh CI; do not suppress diagnostics or claim complete analysis. |
| Coverage measures 86.54% against newer main's 86.59% floor | `coverage-145182895767.log`, lines 12785–12798 | The published source's floor was 86.535367; main advanced it to 86.586790 with new request-cost tests in #846. Merge main's tests and floor together; do not lower or exempt the ratchet. Fresh CI must verify the combined source. |
| Compiler cache writes fail in an otherwise successful compile | `lint-145181618058.log`, lines 1920–1922 | Read-only compiler caches by default; only the first normal main-push test attempt writes. This narrows concurrent writers, but the original backend cause was not captured and is not claimed as proven. |

Main `14360b554cfdb70a2e71e6b9a09c8d4176c0f61b` was merged normally.
Seven accepted synthetic findings in three changed files were individually
re-reviewed against that source; the underlying reported operations are
unchanged. Six synthetic SSH-test findings were similarly re-reviewed after
the deployment marker edit. Source hashes and pinned evidence were updated
only after reading those changes.

## Second checkpoint results and repair draft

Checkpoint `9cb75e23aa367fe8f8db5ed62c0b2783f947b443` passes workflow policy,
lint, coverage, all three native platforms, all four Nix platforms, Python and JavaScript CodeQL. The entire second cycle is complete; Security is its only failing workflow. The four manual JavaScript stages
pass before every admitted native job. These are results for that checkpoint;
they do not verify its later source repairs. Full security logs and the original
Actions/Rust SARIF ZIP artifacts are retained beside the first-cycle evidence.
The archived per-job logs preserve the line numbers below. Decompress
`runs/second-checkpoint-job-logs.tar.gz` and read its named TAR members without
extracting or executing them; the evidence index retains every member hash.
The same archive records removal of 126,634,458 bytes of inactive temporary log
duplicates after matching both raw and retained compressed evidence hashes.

| Finding | Exact second-cycle evidence | Coordinated source repair / open limit |
| --- | --- | --- |
| Actions identifies tool installation after checking out a release tag | Actions job `145211998278`, log lines 1425–1427; fingerprint `360cb39c677bff1d:1` | Install audit tools in the isolated workflow checkout before checking out the tag to a separate directory. Audit all three committed lock ecosystems from that tag directory. This is a real ordering repair, without a new finding exemption. |
| Actions SARIF export prints 32 flow-export errors | Same job, lines 1358–1389: an end-node flow-export error for `Run Step` | Preserve the original reports. SARIF records successful invocations without these errors, so upload success is insufficient evidence. The fresh run must establish whether the ordering repair also removes this query/export defect; it is not claimed resolved. |
| Rust has 93 incomplete-analysis diagnostics, down from 112 | Rust job `145211998220`, line 1650 onward | Loading sibling fixtures removes both include failures, four macro failures and 13 unbound-source warnings. The remaining set is 90 unbound files, two macro warnings and one unlocated type warning. Broaden the existing VFS input to the complete translation source closure and expose all 28 real executable scripts through `rust-script --package` manifests pointing at original source. Shared `release-status.rs` retains its callers' actual imports. No local Rust invocation or invented source wrapper is used. |
| The type-warning locator exceeds its fixed five-minute deadline | Same Rust job, lines 1769–1775: 52.1 seconds compiling a private query, then timeout | Decode the already computed diagnostic counts first. The third cycle proves that the individual-results query is absent from the published pack, so restore the original focused locator against its installed libraries and CI's actual `CODEQL_RAM`/`CODEQL_THREADS` allocation. Keep all tables, entity URLs, the original deadline and fatal gate. Execution remains unverified. |
| Two Rust macro warnings contradict valid native cases | `translation_active_conditional_source_draft.rs:25` and `translation_expression_block_scopes.rs:37`; Ubuntu native tests pass | The first deliberately disables `compile_error!` through `cfg(any())`; the second tests a const-block macro's explicit export. Preserve these regression cases and the warnings. No incomplete analysis is accepted as complete. |
| Read-only compiler cache reports every miss as a failed write | Lint job `145214764310`, lines 2776 and 2787: 1,639 misses / 1,639 write errors | The pinned sccache v0.20.1 read-only backend intentionally rejects `put`. Use its documented `disk,gha` hierarchy with a 512 MiB writable ephemeral front cache. Read-only remote levels are skipped; `all` keeps real writable-backend errors fatal. The first normal main-push test attempt remains the only shared writer. Fresh CI must verify the statistics. |

The sccache diagnosis is based on the pinned implementation's
[`readonly.rs`](https://github.com/mozilla/sccache/blob/v0.20.1/src/cache/readonly.rs)
and [`multilevel.rs`](https://github.com/mozilla/sccache/blob/v0.20.1/src/cache/multilevel.rs),
plus its [configuration contract](https://github.com/mozilla/sccache/blob/v0.20.1/docs/Configuration.md).
This explains the second-cycle read-only miss pattern; it does not retroactively
prove the uncaptured first-cycle backend failure had that same cause.

## Third checkpoint and complete-log warning audit

The complete third cycle for `75bc753f6884b5bb93523fb7fe63c5627fe1cbbb`
passes the four manual JavaScript stages, workflow policy, Linux and Windows
native tests, coverage, all four Nix platforms, and Python/JavaScript CodeQL.
The macOS job never acquired a runner: GitHub reports “The job was not acquired
by Runner of type hosted even after multiple attempts,” plus an arm64 capacity
notice. Preserve the platform and deadline; this is unfinished platform evidence.
The draft-only supplemental workflows are skipped, which does not qualify them.

The indexed `runs/third-checkpoint-job-logs.tar` retains complete Security logs,
raw and readable failed-job logs, both original SARIF ZIPs, all job metadata,
macOS annotations, and the focused-check output. Its metadata records the
separate complete 211-member pipeline-log download and each member's exact
hash; no macOS log exists. The cycle has these remaining failures:

| Finding | Exact third-cycle evidence | Source repair / open limit |
| --- | --- | --- |
| Three terminology occurrences in new audit notes | Lint job `145247715604`, readable log lines 2057–2059 | Reword the notes; keep every original diagnostic in retained logs. |
| Rust extraction has 17 fatal diagnostics | Rust job `145245794882`, readable log lines 1965–1982 | Expose twelve original experiment binary/test/library targets through their actual manifests and imports. Exclude only the two exact frozen foreign crate captures. Preserve both valid macro regressions and the unknown type warning as unresolved. |
| The individual type query is not shipped | Same job, lines 2010–2013 | Restore the original focused query inside a temporary installed-pack directory, preserve aggregate counts first, and use CI's allocation with the unchanged five-minute deadline. |
| Actions flags the gated tag audit | Actions job `145245794861`, lines 1430–1431, fingerprint `b7600be9b80a7d9e:1` | This source resolves repository-owned immutable tags and requires separate same-SHA gates. The audit executes tag dependencies; review that exact trust boundary without describing it as execution-free. No new exemption has been added. |
| Actions omits paths while exporting results | Same job, lines 1364–1395: 32 export errors | Decode all original BQRS select/edge/node tables in the next CI run. This executes no new query, suppresses no original query, and does not qualify the incomplete analysis. |

The cache repair has direct CI evidence: lint log lines 2084–2085 and
2156–2157 report **zero cache errors and zero cache write errors**, including
734 successful disk writes and 148 hits. The remote read-only level makes no
write attempts. This resolves the second cycle's 1,639 failed writes.

The separate indexed `github/main-workflow-log-warnings.json` inventories all
**491,407 lines** from the sixteen pinned completed main workflows, with raw
log hashes, sizes and every matching diagnostic. Readable ANSI and escaped
ANSI colors are both handled. The full logs reveal warnings omitted from the
annotation API:

- Fuzz: two implicit-toolchain warnings and the native Gemini handler's nightly
  auto-trait recursion warning. Select the installer toolchain explicitly; draft
  an explicit boxed Send future boundary and an independent Axum Handler oracle.
- Mutants: each of sixteen shards reports deprecated `filetime` usage and a
  normal `test-log` dependency used only by tests. Patch the checksum-verified
  original release to use the standard-library mtime API and move that binding
  to development dependencies. Keep the committed locked dependencies and release pin.
- Security: the root manifest does not contain `libfuzzer-sys`, so its NCSA
  exception is unused. Keep that exception only in the separate fuzz policy;
  preserve every other license/source restriction and both matrix checks.
- Downstream contracts: all 60 unused-model recommendations refer to intentionally
  exported CLI/report components. Preserve those public schemas and complete
  validation. The pinned upstream generator's OpenAPI 3.1 beta notice appears
  for all three generated clients and stays visible; changing the public format
  would not establish generator support. Version 7.28.0 remains its latest
  published release at the fresh source review. This tool capability notice is
  not represented as repaired.
- Negative CLI, login, model and deployment fixtures intentionally emit rejection
  diagnostics inside passing cases. Preserve their outputs and assertions.

At head `5e7799f26`, both explicitly dispatched fuzz targets pass. Their full
2,804,494-byte log has no compiler, implicit-toolchain or recursion warnings.
Both manifest-specific license checks pass. This qualifies the production
Send boundary on nightly; all three native platforms and coverage also pass,
including the independent Handler oracle. All sixteen mutation jobs install the
patched tool and pass the original full mutation work: 566 tested, 507 caught
and 59 unviable, without missed mutants or timeouts. Source application of the checksum-verified patch succeeds
with zero fuzz, and independent mocked-installer/TOML cases pass.
The first hook-equivalent check rejected whitespace in unified-diff blank
context; a zero-context patch preserves the exact mutations and passes both
source application and the configured whitespace check. No hook was bypassed.
Historical run API envelopes are now stored as an indexed TAR with every
original filename, byte and hash, keeping GitHub's full PR diff reviewable.

## Fourth-cycle findings and fifth repair draft

Head `5e7799f26` passes the four active manual JavaScript stages, workflow
policy, documentation, public links and secret scanning. Security and all four
Nix platforms finish with failures. The complete native pipeline finishes:
Linux, macOS, Windows and coverage pass; its only failure is the exact Gemini
oracle formatting below. The full mutation matrix finishes successfully at
21:11:26 UTC. That completes the published head's entire CI cycle before the
next checkpoint push; it does not qualify the new repair head.

The new Gemini Handler oracle needs the exact multiline formatting reported
by CI. Apply that patch manually; no local Rust tool is used. It is the only
Nix failure across all four platforms (full log lines 6076, 8374, 11274 and
14613 identify the same formatting difference).

Rust CodeQL now has **zero ill-formed type mentions**, no unbound original
script/experiment contexts, and two remaining extraction warnings (Rust job
log lines 1949–1950): deliberately inactive `compile_error!` in the recursive
conditional-attribute oracle and the globally exported macro defined inside a
constant block. Preserve those original semantics and keep completeness fatal.
The locator still spends five minutes searching for ill-formed mentions when
its own retained count is zero (lines 1981–1983 and the timeout immediately
afterward). Validate the original table and skip only that impossible lookup;
other diagnostic kinds still fail the original gate. Upstream CodeQL #19982
was closed for its original case; it is not evidence that these two remaining
cases are fixed.

The original Actions tables contain **386 selections and 562 edges**. Of those,
128 selections have no source-to-sink path; 32 end at an absent sink and produce
the printed export errors. All cross YAML step aliases. Expand those aliases
into explicit identical steps. An independent parser compares the entire new
workflow against the frozen exact predecessor, not just selected commands.
The original built-in security query remains unchanged.

SARIF alone misses these export errors. Retain the CLI interpreter logs and
make missing evidence, error/warning records and unrecognized severity records
fatal. Logs without recognizable interpretation records also fail.
Independently reject disconnected selections in the original all-table decode.
The precise immutable owned-tag audit finding is separately reviewed against
its source hash and single fingerprint: its dependencies do execute, but the
source is a repository-owned immutable tag qualified by the same-tag JavaScript
gate, verified after isolated checkout; it neither restores nor saves an Actions
cache. No query-wide exemption is added. Every newly revealed finding still
requires fresh review after complete analysis.

The requested single-file mutation dispatch unexpectedly selected the whole
configured module set: cargo-mutants unions `--file` with `examine_globs`.
Every current shard is retained through completion. Draft an explicit config
that replaces only that list with one literal tracked Rust file and preserves
all exclusions, profile and timeout settings. Reject globs, escaping paths,
untracked sources, symlinks, stale output and unrecognized configuration.

All **51 focused Node cases** now pass sequentially in 6.182 seconds, including
three independent Python mutation-config cases. The three separate Python
evidence cases pass. The new path checker correctly rejects all 128 disconnected
rows in the retained original CI tables without running any query. These are
focused results for the draft, not complete receiving or final-head CI evidence.
The new interpretation-log format and alias workaround still require actual CI.

The complete pipeline log archive has 91 members and 190,202,443 uncompressed
bytes. Every member is streamed in full, hashed and scanned with the retained
ANSI-aware warning collector. Aggregate job logs duplicate individual step logs;
reviewing the individual steps classifies 2,995 compiler commands containing
warning flags, 86 warning-policy environment lines and 20 passing/ignored test
names. The remaining 269 matches are expected negative CLI/deployment/model
regression diagnostics, echoed policy commands, Git advice and a tar option.
They reveal no additional compiler failure. Original member hashes, line numbers
and the complete match inventory are retained separately from the CI conclusion.

The full mutation log contains 24,606 lines and 3,081,780 bytes. Every one of
its 81 generic diagnostic matches is reviewed: 20 Git initialization notices,
four echoed commit titles, one tar option and 56 Rust error-type names in mutation
descriptions. None is a compiler warning. All sixteen summary rows account for
the 566 tests as 507 caught plus 59 unviable. The complete log, exact line numbers,
final job metadata and classification are retained in the fourth-cycle archive.

## Fifth-cycle trigger policy repair

At published head `9ef013f4bf48db4e41c07f965e7ae673023daba9`, the
[explicit single-file mutation dispatch](https://github.com/link-assistant/router/actions/runs/47427743232)
passes TypeScript, Bun and Node but fails manual lint. The retained readable
lint log for job `145372596542`, lines 379–398, identifies the exact reviewed
supplemental trigger policy: `mutants.yml` includes the new literal-file helper
path, while its immutable policy predecessor does not. The aggregate correctly
blocks native execution; this dispatch does not verify the mutation helper.

Keep the archived predecessor immutable and extend only its expected mutation
PR path list by the exact helper filename. An independent integrated regression
checks the entire trigger object and refuses the old missing-helper trigger,
an extra path, a glob, a changed schedule and a changed dispatch default. This
repair is **UNVERIFIED**: the locked YAML dependency is absent locally, so the
complete original manual regression requires receiving CI. No local dependency
tree or Rust tool is used. Every workflow in the fifth cycle is now complete:
all eight active runs pass TypeScript, Bun and Node, then fail on this same
lint assertion. The aggregates correctly refuse native admission. Complete logs
contain 22,236 lines and 57 diagnostic matches: 32 Git initialization notices,
eight echoed tar warning flags, sixteen lint/aggregate failures and the workflow
policy's required-status failure. No separate source failure was found. The
fifth-cycle evidence archive retains all eight full logs and final job metadata
before publishing this coordinated repair.

The remaining Rust extractor boundary was also reviewed against the source of
the latest published CLI, `2.27.6`, at immutable CodeQL commit
`ddc0325ff08acb437bfaf503904ab96360fb169a`. Its
[`should_be_excluded` implementation](https://github.com/github/codeql/blob/ddc0325ff08acb437bfaf503904ab96360fb169a/rust/extractor/src/translate/base.rs#L487-L519)
handles direct `cfg` metadata, without recursively evaluating `cfg_attr`.
That source review explains a likely cause of the deliberately inactive
`compile_error!` warning. The
[macro expansion path](https://github.com/github/codeql/blob/ddc0325ff08acb437bfaf503904ab96360fb169a/rust/extractor/src/translate/base.rs#L418-L480)
delegates resolution of the const-block export to rust-analyzer. Its root-scope
registration needs further investigation. These are source inferences, not an
executed or qualified custom-extractor repair. Both original native oracles and
the fatal completeness gate remain intact; neither warning is resolved.

## Release recovery and dependency alerts

The existing immutable `v1.28.1` tag now has a clearly marked
[pending prerelease page](https://github.com/link-assistant/router/releases/tag/v1.28.1),
following the repository's existing historical recovery convention. It has no
artifacts and does not claim successful registry publication. Direct npm, PyPI
and crates.io metadata requests returned 404 for that version. Its annotated
tag still resolves to commit `62d22eebac5605faad80aec67d18f6c510685cb2`.

The authorized main-branch
[release verification run 47373812731](https://github.com/link-assistant/router/actions/runs/47373812731)
passes completely: all **217** version tags have release pages (tag-job log,
line 1075), and `v1.30.0`'s 17 assets plus both native Docker platforms retain
the expected source-commit provenance (stable-job log, lines 1460–1483).
Fresh metadata requests confirm both `v1.29.0` and `v1.30.0` are published in
npm, PyPI and crates.io. The historical `v1.28.1` publication remains unfinished: its old immutable
workflow would move newer default channels backward, while the current retry
lane correctly requires already qualified artifacts and tag-bound provenance.
No retagging, fabricated artifacts, provenance relaxation or old publishing
workflow dispatch was used. The repaired channel policy protects future retries.

All five open Dependabot alerts were confined to the preserved, unused
DOMPurify manifest in
`docs/case-studies/issue-759/raw/sources/formal-ai/files/package.json`.
The active Router UI/JavaScript dependencies do not use that package. Each alert
was individually reviewed and dismissed as `not_used`, with a comment requiring
reopening if that snapshot becomes executable. A fresh API read reports zero
open alerts. Original source ancestry is retained; no active vulnerability is
exempted by this historical-snapshot decision.

## Shared defects reported upstream

Source-only reports explicitly distinguish evidence from unexecuted peer tests:

- Go: [extensionless/shell input false negatives](https://github.com/link-foundation/go-ai-driven-development-pipeline-template/issues/29).
- PHP: [composer.lock false negative](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/issues/57),
  [CodeQL findings/extraction gate](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/issues/58).
- Python: [uv.lock false negative](https://github.com/link-foundation/python-ai-driven-development-pipeline-template/issues/187),
  [repeated default-branch TRAP writer](https://github.com/link-foundation/python-ai-driven-development-pipeline-template/issues/188),
  the latter explicitly follows the existing schedule fix in #181.
- Rust: [previous-run success without code-job receipts](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/issues/295),
  [conditional repeated TRAP cache writer](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/issues/296),
  [CLI export errors omitted from SARIF](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/issues/297).
- JavaScript: [CLI export errors omitted from SARIF](https://github.com/link-foundation/js-ai-driven-development-pipeline-template/issues/345).
- Existing Java [failed comparison false success](https://github.com/link-foundation/java-ai-driven-development-pipeline-template/issues/30)
  and JavaScript [implicit npm-cache writer](https://github.com/link-foundation/js-ai-driven-development-pipeline-template/issues/344)
  are referenced rather than duplicated. Other open Java release/security/concurrency
  findings were considered; Router retains its stronger existing audited metadata
  writer and receipt gates rather than importing those implementations.

Large new logs are losslessly compressed in bounded byte fragments. The
`evidence-index.json` maps each original filename to its SHA256, uncompressed
size and ordered gzip parts. Concatenate parts, then decompress to recover the
original log and line numbering. Original tracked recovery logs are preserved.
Fragments are capped at 480 KiB; template members are bundled to keep the
pull-request file count below GitHub's 300-file diff limit. This changes evidence
transport only, without removing source, logs, licenses or import ancestry.
Four existing evidence containers are recompressed at gzip level nine, reducing
their total by eight fragments. Every original raw size and SHA256 is preserved;
read-back verification confirms the same payload before old fragments are removed.

## Verification record

The complete implementation/regression draft preceded local checks. Under Node
26.13.1, all **51 focused Node tests pass**, run sequentially after the repair
draft. Earlier runs exposed a repository-name
validator accepting `../router` and a custom profile key escaping the manifest
refusal. Both defects were fixed before the passing rerun. The manifest draft
moves only the pinned generator's complete default release profile to the
workspace root and refuses custom profiles, avoiding ignored-member warnings.
Fifteen existing issue-805 cases and twelve scheduled-report/preflight cases also pass.
All three independent Python evidence/diagnostic cases pass separately. The separate manual
workflow regression cannot load because the lockfile-installed `yaml` dependency
is absent locally; this is recorded as an environment failure, not a pass. CI
installs the existing lock before running it. No new local dependency tree was
created. All 22 workflow files parse with system Ruby YAML and pass the new
numeric budget checker, including after merging main. The exact locked parser
and every active manual JavaScript stage passed in first-checkpoint CI; the
repair head still requires its own complete CI evidence. The second checkpoint
also passes workflow policy, lint and coverage. The complete third-cycle results
and the still-unverified fourth repair batch are recorded above.
After the interpreter-log check was extended to every logger channel, its six
affected CodeQL gate cases pass again. A further source review finds that
uppercase-only severity matching could miss lowercase, empty or numeric tags.
The matcher now captures every bracketed severity and checks the explicit
nonfatal allowlist. All six affected cases pass again in 4.120 seconds, including
independent refusals for those three forms. The original 51-case run and both
focused reruns are separate evidence; no local Rust tool was used.

No local Rust command, compilation, translation experiment or full suite was run.
Configured hook equivalents and exact published-SHA CI/review evidence are
recorded separately. Evidence for older commits is never substituted for this
PR's final head.

## Sixth receiving cycle and remaining diagnostic limits

At `26e666dc8477b9fcb68136b5eeecf32f033a7e5f`, the complete thirty-case
manual-workflow regression passes. Actions job `145411094851` rejects 191 benign
`SPAMMIER` query-resolution/path-timing records; Python job `145411094943`
rejects the same previously unrecognized CLI level. The repair admits only
that observed verbose level and keeps all warning/error/unknown-level refusals.
Its independent regression retains both query-resolution and interpretation
records. All seventeen affected cases pass in 5.123 seconds, including the
actual workflow command refusing an original finding absent from its upload.
Replaying the retained original artifacts passes Actions, Python and JavaScript;
Rust refuses exactly its two existing macro diagnostics. These are validator
checks, not a new CodeQL analysis. Receiving CI remains required for this source.

The original Actions tables now contain 570 edges and 386 selected paths. The
CLI exports them without any of the earlier 32 export errors. The retained raw
SARIF contains thirteen findings, but the post-processed upload contains one.
The pinned action's
[post-processing source](https://github.com/github/codeql-action/blob/915412ff23e8b7659517e607487dbeae018f2934/src/upload-lib.ts#L646)
filters by PR diff before adding upload fingerprints. Gate the original SARIF
and explicitly disable diff-informed queries using the action's
[feature flag](https://github.com/github/codeql-action/blob/915412ff23e8b7659517e607487dbeae018f2934/src/feature-flags.ts#L133).
Review the twelve exact manual-workflow fingerprints against the complete
unchanged source, replacing three obsolete alias fingerprints with four actual
expanded-step fingerprints. Every exception still binds its exact source hash,
rule, path, fingerprint and count. The integrated command regression includes
the exact predecessor's false success with an empty filtered upload.

The single-file mutation dispatch
[47436207846](https://github.com/link-assistant/router/actions/runs/47436207846)
finishes all sixteen shards: exactly three mutations of `rust/src/admin_auth.rs`,
two caught and one unviable, with no missed mutants or timeouts. The unviable
mutation changes a let-chain `&&` to unsupported `||`; its original compiler
log explains the rejection. Thirteen empty-shard warnings are expected for
this deliberately narrow probe. The successful baseline and exact outcomes
must not be described as three caught mutations or a warning-free full run.

The complete fourth-cycle Nix logs also retain external diagnostics: sixteen
installer `useradd` warnings for build-user UIDs above `SYS_UID_MAX`, the
Nixpkgs notice that 26.05 ends x86_64-darwin support, and two packaged-rustc ELF
symbol-table warnings. Preserve the four-platform matrix and installer security
policy. These remain visible limitations, alongside the generator's three
OpenAPI 3.1 beta notices, the two valid Rust macro extraction gaps and unfinished
historical v1.28.1 packaging. No unsupported capability is certified as fixed.

The full sixth-cycle JavaScript log contains **1,057** minified-heuristic skips,
including 969 `tools` files, active CI collection and translation code, and
regression tests. A generic warning search found only nine because those nine
filenames contain diagnostic words. Review all original extraction output. The
[released extractor](https://github.com/github/codeql/blob/ddc0325ff08acb437bfaf503904ab96360fb169a/javascript/extractor/src/com/semmle/js/extractor/ScriptExtractor.java#L41)
rejects average line length above 200 by default. Enable its supported
[`CODEQL_EXTRACTOR_JAVASCRIPT_ALLOW_MINIFIED_FILES` option](https://github.com/github/codeql/blob/ddc0325ff08acb437bfaf503904ab96360fb169a/javascript/extractor/src/com/semmle/js/extractor/EnvironmentVariables.java#L105)
and preserve the existing explicit frozen-evidence exclusions. The integrated
workflow regression guards this environment setting; receiving extraction must
prove that these files are no longer skipped. All eleven workflow cases pass in
1.837 seconds and all three evidence cases pass in 0.010 seconds after this draft.
New analysis remains UNVERIFIED.

All four sixth-cycle Nix jobs pass, including x86_64-darwin. Their complete log
retains sixteen installer UID warnings, three Intel Darwin deprecation notices,
two packaged-rustc symbol-table warnings and four expected notices about each
runner omitting the other systems. The complete matrix checks all four systems;
these notices do not establish a missing platform. The external installer and
packaged-toolchain diagnostics remain visible and are not claimed repaired.

Revisit all six pinned template Security workflows after the completeness
repair. JavaScript and Python already disable diff-informed queries and gate
original SARIF; Router adopts that stronger setting. The existing Rust
[large-PR analysis report](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/issues/302)
is retained as related context, without duplicating it or implying its normal
PR policy guarantees whole-source acceptance. The JavaScript template has no
current authored JavaScript file above the released extractor's density
threshold. No claim is made that its current tree reproduced Router's 1,057
skips, and no speculative duplicate template defect is reported.

The entire sixth cycle ends at **23:07:06 UTC**. Linux, macOS, Windows and
coverage pass; only the audit terminology phrase fails native lint. All 227
pipeline ZIP members are streamed and hashed (191,338,319 original bytes),
without extracting that volume. The 6,984 diagnostic matches distinguish
compiler warning-policy commands, expected negative CLI/model/deploy fixtures,
metadata and the two copies of that same lint failure. Preserve its original
job log and the full ZIP member/diagnostic inventory. All other seven active
workflow logs, all four original SARIF artifacts and their interpretation logs
are retained separately. The complete fifteen-minute review window has no new
conversation/inline/review feedback. Source commits `1f83cb1cb` and `07e1578e0`
still require their own receiving CI after the next checkpoint push.

## Seventh full-source receiving analysis

At `363f5d598d82ab97ed6394c994a8aacce1f66f3a`, JavaScript extraction reports
**zero skipped files**, including zero minified-heuristic skips. Original and
uploaded SARIF agree: Actions thirteen findings, Python one, Rust 148 and
JavaScript 125. Actions exports all 386 selected paths. The original Rust
reports still contain exactly the two known fatal macro extraction diagnostics;
they remain unfinished. Workflow policy passes all 52 Node and three Python
cases, including the actual workflow command and extraction environment guards.

Review all 48 newly visible JavaScript findings against their source and
reported flows. Forty identify JSON serialization of fixed repository URLs,
fixed-mode data or temporary paths in bounded child-program fixtures. Five
identify intentional insertion at the first AST-selected import delimiter;
one identifies a deliberately malformed duplicate-schema refusal fixture.
The remaining two identify a fixed fake cookie from a loopback-only hostile
upstream fixture, whose assertions require the bridge to strip it. Preserve all
fixtures and their original assertions. Add 25 exact fingerprint/source/count
reviews, retaining all 225 previous entries without changes. This source review
remains UNVERIFIED until focused validator checks and original artifact replays;
it does not waive new findings, changed source, extraction warnings or Rust gaps.

The complete six-case validator suite then passes in 3.790 seconds. Replaying
all four original seventh-cycle artifacts passes Actions, Python and JavaScript,
including every one of the 125 JavaScript findings. Rust refuses exactly its
two existing macro diagnostics. These checks execute only retained SARIF/log
validation. Receiving CI for the new manifest remains required; no new query,
Rust compilation or translation validation ran locally.

The whole seventh cycle completes at **00:17:19 UTC on 2026-12-05**. Of its
seven active workflows, six pass and only Security fails. Linux, macOS, Windows,
coverage, lint and the release package build all pass; all four Nix platforms
also pass. The six draft-only workflows retain their expected skips. The full
pipeline ZIP is streamed without extracting its 193,698,091 original member
bytes: all 246 members are hashed, and all 7,902 diagnostic matches are reviewed.
These include 6,858 compiler command lines, 430 warning-policy environment
records, 530 expected negative fixture diagnostics and duplicated metadata.

Two actual cache-service warnings occur in the Ubuntu source-cache restore
(step log lines 35–36), duplicated in its aggregate log: HTTP 429 and a two-second
service reset notice. The build continues without that optional archive and
passes. The pinned action is the latest released `actions/cache` v6.1.0; its
reviewed inputs expose no retry/backoff override. Preserve this transient
external diagnostic as unfinished, alongside the previously recorded external
limits. No service-warning suppression or weakened acceptance claim is added.
The entire seventh cycle and review window finish before the next publication.

## December 5 workaround and main integration

The maintainer's [latest instruction](https://github.com/link-assistant/router/pull/853#issuecomment-7434800335)
authorizes upstream patches and workarounds. The current continuation merges
main `7e98e02de` without discarding its scope selector, immutable audit-input
snapshots, macOS release lifecycle, native process checks, or cache reporting.
The snapshot audit supersedes the earlier second checkout: it reads only
committed dependency declarations and runs tooling from the workflow commit.
Mutation-helper changes remain relevant to the scoped workflow. All new changes
remain UNVERIFIED by receiving CI until its complete current-SHA cycle finishes.

`scripts/codeql-rust-analysis-view.mjs` provides an explicit analysis workaround
for exactly two immutable test sources. It expands the literal always-active
`cfg_attr(all(), cfg(any()), ...)` to `cfg(any())` and moves the capture-free,
argument-free macro returning `11_u8` to crate scope. The native original still
tests export from the constant body. Every independent assertion is unchanged;
line counts stay fixed. These equivalences are specific to those expressions.
The script refuses changed source hashes, ambiguous substitutions, source
symlinks, existing receipts, altered receipts and concurrent source edits.

CodeQL analyzes the equivalent views and retains original source bytes, both
hashes and the reason in `router-codeql-analysis-view.json`. It restores the
original sources after analysis, including a failed result gate. No query,
diagnostic, source file, native test or platform is excluded. Its unchanged
fatal gate must still reject any unresolved finding or extraction warning.
This workaround does not establish native support in the released extractor;
it also does not qualify arbitrary Rust source transformation or translation.

After the full original native sweep, each admitted native matrix member runs
the two transformed targets against their original independent assertions and
restores the original bytes even when Cargo fails. This step uses the existing
build and same-SHA JavaScript admission. No local Rust tool runs. Five focused
Node cases pass initially; all 57 existing/new issue-852 Node cases pass after
the first integration draft. The expanded manual policy remains CI-only because
its lockfile-installed YAML package is absent locally; no dependency tree was
installed. Later focused results and actual receiving evidence must be recorded
separately. Pre-commit is unavailable and no hook is installed; any commit must
record the manually performed equivalents and disclose a bypass if one is used.

The final focused draft has 58 passing Node cases, including all six analysis-view
cases and the independent parsed-workflow wiring check. Original CLI diagnostics
are reported in [CodeQL issue 23369](https://github.com/github/codeql/issues/23369);
its report retains the original failing CI and distinguishes the two small
source-reviewed reproductions from a separately executed native reproduction.

Configured hook equivalents pass across the 992 staged integration paths before
publication (Ruby YAML, Python AST/TOML, whitespace, EOF, size, conflict and Git
diff checks). No hook bypass is used. Full same-SHA CI is still required.

The first integration cycle at `ad83f2ffb` completes all 17 workflows: one
success, nine draft-only skips and seven failures of the same JavaScript lint
stage. Original complete failure logs and their raw hashes are retained in the
indexed `continuation-20261205/integration-cycle-one.tar.gz` parts. Workflow
policy log lines 1087–1111 identify both causes: the new supplemental test passed
a string instead of change records, and main's conditional CodeQL assertion
predates unconditional full analysis. Repair both tests; keep full analysis.
No native job is admitted by this failed JavaScript gate. All 62 focused issue
Node cases and the 16 standalone scope cases pass after the repair draft.
The lockfile-dependent manual suite remains for receiving CI.

Also draft a Linux Nix installer workaround for the reported
[Nix UID policy mismatch](https://github.com/NixOS/nix/issues/16953). Select an
unoccupied contiguous range within the existing `SYS_UID_MIN`/`SYS_UID_MAX`
policy, preserving ordinary account IDs and the pinned action's two builders
per CPU. Export only Nix's supported `NIX_FIRST_BUILD_UID`; do not change host
policy, user accounts or the installer. Four independent policy, collision,
refusal and workflow cases pass without running Nix or touching local accounts.
All four platforms, verified installer, daemon and trust settings stay intact.
Actual installation remains UNVERIFIED until receiving CI.

Re-review the release audit's one exact Actions fingerprint after merging main:
the workflow SHA is checked before fixed declarations are snapshotted from the
owned immutable tag, tools execute only from the workflow checkout, dependency
execution is intentional, permissions remain read-only and no caches are used.
Bind the existing precise record to the reviewed current bytes and immutable
source link. Other changed fixture reviews stay stale unless new analysis
actually finds an occurrence; main now supplies Secure/HttpOnly fake cookies.

At integrated head `b39d7fef5`, [Rust CodeQL job 145616755164](https://github.com/link-assistant/router/actions/runs/47501281555/job/145616755164)
passes its unchanged fatal gate. Original and upload SARIF each contain all
148 reviewed findings and no warning/error notifications. Its receipt binds
both original source hashes and both analysis hashes; the log confirms both
original sources are restored after the gate. Independent replay of the retained
original SARIF and interpretation log passes. The Ubuntu native job first runs
the original complete sweep, then passes both transformed targets against their
unchanged assertions (raw job log lines 15202–15244). Other platforms still need
their receiving results; this does not establish upstream extractor support.

Both [x86_64 Linux](https://github.com/link-assistant/router/actions/runs/47501281546/job/145616589830)
and [aarch64 Linux](https://github.com/link-assistant/router/actions/runs/47501281546/job/145616589814)
Nix jobs pass installation, the locked flake checks and both CLI entrypoints.
They allocate the unchanged eight builders at UIDs 113–120 and 112–119,
respectively, without the previous `useradd`/`SYS_UID_MAX` warnings. The verified
workaround is documented in the [upstream report](https://github.com/NixOS/nix/issues/16953#issuecomment-7435424271).
The two Rust-toolchain ELF diagnostics remain visible on x86_64 Linux. Darwin
results, the complete cycle, and any subsequent repair still need qualification.

The native release guard fails on three stale `../.router-ci-tools` audit
commands after the immutable-snapshot merge (job 145616835871, raw log lines
2990–2993). Draft the actual audit commands and explicit workflow-SHA,
snapshot and working-directory invariants. Add an independent JavaScript check
of every declared native snippet against the real workflow, without running
Rust locally. This repair remains UNVERIFIED pending focused checks and CI.

The completed integrated cycle qualifies all three native platforms, including
the additional analysis-view assertions, and all four Nix platforms. All four
CodeQL fatal gates pass. Independent artifact replay preserves original/upload
counts of Actions 12, Python 1, Rust 148 and JavaScript 119, with no extraction
warning/error notifications. Main's Secure/HttpOnly cookie fixtures remove six
previous JavaScript findings. No new accepted fingerprint is added for them.
Seven active workflows pass; the pipeline fails only its stale native guard,
and nine draft-only workflows skip. The subsequent repair's 66 focused Node,
16 scope and four evidence-transport cases pass. Its native receiving result
and bounded ELF evidence collector remain UNVERIFIED.

`continuation-20261205/integration-cycle-two.tar` in the central evidence index
retains the complete failed lint log, all four original CodeQL ZIPs, job/run
metadata, the complete diagnostic-match inventory and its classification, local
checks, and the native assertion excerpt with original lines/full-log hash.
All eight complete workflow logs are downloaded and hashed locally; the index
retains those raw hashes and all 4,499 matches. Genuine remaining notices include
the two Rust-toolchain ELF references, Intel Nix deprecation, generator beta/
public-model notices, and main's Chrono advisory in both lockfiles. The latter
is already reported in [log-lazy#12](https://github.com/link-foundation/log-lazy/issues/12)
and needs a compatible public clock/schema and logger migration. It remains
visible; neither an allowed audit warning nor an upstream report repairs it.

Main subsequently advances to `a5b9e5088` through PR #854. Its merge draft keeps
trusted Docker authentication, exact-image credential probes and complete #848
regressions. The only conflict combines both authentication helpers with both
channel helpers in the manifest job's immutable workflow-owned sparse checkout.
An independent parsed-workflow regression follows the actual Node entry points'
relative imports and rejects either incomplete checkout. The native guard keeps
both the new selected-credential requirements and the immutable-audit repair.
This combined source remains UNVERIFIED pending focused checks and receiving CI.

At published head `40c181367`, the read-only [release-verification run](https://github.com/link-assistant/router/actions/runs/47505553256)
passes all 217 default-branch version-tag page checks and verifies v1.30.0
checksums, both image architectures, package identities and exact tag-bound
attestations. This is actual current-head verification of available releases,
not evidence that the pending historical v1.28.1 assets have been published.

The first complete [pipeline at `40c181367`](https://github.com/link-assistant/router/actions/runs/47505229981)
passes all four manual JavaScript stages, native lint, coverage, all three native
platforms and the release package build/check. Each native platform preserves
the original full sweep and passes the additional analysis-view assertions.
All 17 automatic workflows have completed successfully at least once, alongside
the read-only release verifier; the duplicate ready-event pipeline and Nix run
still need their terminal results before the whole head cycle is complete.

All four original CodeQL artifacts retain their upload counts: Actions 12,
Python 1, Rust 148 and JavaScript 119, with no warning/error extraction
notifications. Original-artifact gate replays pass; this is retained-artifact
evidence, not a new extraction of the subsequent main integration. The bounded
Nix collector records 12 installed ELF files and locates both diagnostics in
the component and aggregate `librustc_driver-4f6ebaf8368ebbbd.so`. Symbol ordinal
14041, `rust_metadata_rustc_driver_9b159dfeacae0fd8`, refers to section 48 despite
each file having only 44 sections. The exact immutable file hashes and CI
artifact are reported in [patchelf#686](https://github.com/NixOS/patchelf/issues/686#issuecomment-7436088304).
The installed metadata defect remains visible; this does not establish whether
it originates in the upstream Rust distribution or a prior packaging rewrite.

The 18 completed workflow logs retain 466,900 original lines and 5,127 diagnostic
matches with full raw hashes. Review finds only the documented upstream notices,
expected negative cases and printed commands. All six pipeline cache reporters
show zero request, read and write errors. A collector regression now covers
nonzero counters in both the legacy label-first report and the current
count-first summary; the exact predecessor fails and the repair passes. All
five evidence-tool cases pass. Rescanning the retained logs adds no error.

The merged main source passes 67 focused issue Node cases and 17 scope cases;
the refined import-closure negatives then pass all 13 workflow cases. Configured
hook equivalents pass before each local commit without a hook bypass. These
small source checks do not qualify the combined published head: its own complete
receiving cycle and review window remain required, with results recorded in the
PR description. No local Rust tool or full build runs.

Main `a5b9e5088` has a separate, explicit release-configuration block. Its
[pipeline](https://github.com/link-assistant/router/actions/runs/47506581123/job/145643634533)
fails only `Require macOS lifecycle credentials before release` (full log lines
286846–286847). All five required secrets are absent: `ROUTER_SSH_TARGET`,
`ROUTER_SSH_KEY`, `ROUTER_SSH_KNOWN_HOSTS`, `ROUTER_REMOTE_ADDRESS` and
`ROUTER_HOST_CLI_TOKEN`. The error instructs the repository owner to configure
them under Settings > Secrets and variables > Actions, then run the release
again. Preserve this fatal main-only release precondition and successful PR
validation, as the user requests for checks requiring human configuration.
No credentials are invented or copied from the local host. The full failed
workflow log is retained losslessly in a task-local gzip with its raw hash;
the complete 1,249-line failed-job excerpt is retained for the checkpoint.

A metadata-only read of repository and environment secrets confirms that none
of those five required names is configured. No secret values are requested or
recorded. This rules out an existing environment credential that merely needs
to be connected to the release job; production lifecycle qualification still
requires the repository owner's missing configuration.

The full published `40c181367` cycle is now terminal: 20 active runs succeed,
including both complete pipelines and both Nix matrices; nine earlier draft-only
runs are historical skips. All 20 complete workflow logs are downloaded, hashed
and reviewed: 776,189 raw lines and 9,914 diagnostic matches. The second pipeline
has the same diagnostic-category counts as the first, with no new error. Both
pipelines retain six compiler-cache summaries with zero request/read/write
errors. The completed review window has no inline comments or submitted reviews
and no additional conversation feedback.

The indexed `continuation-20261205/integration-cycle-three.tar` retains run/job
metadata, all diagnostic inventories and reviewed classifications, artifact
identities, the exact ELF record, upstream follow-ups, complete release-verifier
output, focused checks, and the complete failed main release-job excerpt.
Original full-workflow logs remain losslessly retained task-local with their
raw hashes. This closes the predecessor's receiving cycle; the subsequent
combined main integration still needs its own complete CI and review evidence.
