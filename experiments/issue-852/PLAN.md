# Issue #852 / PR #853 work plan

Objective: implement and verify every issue requirement in PR #853, including
the maintainer's request to unlock every release that can safely be unlocked.
Keep blocked criteria open and never substitute a green subset for completion.

- [x] Read issue #852 and all comments, sub-issues, PR conversations, inline
  comments and reviews. There are no required sub-issues at initial inventory.
- [x] Recover the previous investigation from a6984ea0 and its linked gist.
  It contains evidence and a collector, without an implementation draft.
- [x] Pin and enumerate the complete trees of all six requested templates;
  review every workflow, local action and CI/CD script/configuration; record
  applicability, Router equivalents and shared defects; report shared defects.
- [x] Read the complete current Hive Mind CI/CD best-practices document and map
  its requirements to Router controls or concrete repairs.
- [x] Enumerate active workflows and their latest default-branch runs separately;
  retain full logs of non-passing runs, timestamps, SHAs and exact errors.
- [x] Investigate false positives, false negatives, warnings and release blockers;
  finish all implementation and independent regression source before checks.
- [x] Run focused JavaScript/script and pre-commit-equivalent checks sequentially,
  recording exact results. No local Rust tools or full builds.
- [ ] Commit coherent changes, merge current main normally if needed, review the
  complete PR diff, update title/body and release changelog fragment, push only
  issue-852-4bba0db577a7, and wait for every same-SHA CI check and review finding.
- [ ] Resolve every finding, preserve all original contracts and gates, confirm
  clean worktree, and mark ready only when acceptance evidence is complete.

Verification scope: this is CI/CD issue #852, not translation issue #759/#772.
The current user explicitly requests CI investigation and focused validation.
Preserve the manual JavaScript gate before fatal Rust CI, and leave translation
automation suspended. Do not execute local Rust tools. Use no new dependency
trees and prefer small sequential Node/Python checks within the container limit.
Pre-commit is unavailable: disclose any hook bypass and the equivalent checks.

CI investigation protocol: list recent runs with creation times and head SHA;
compare to branch HEAD; download full failing logs before interpreting them;
inspect bounded chunks and report exact log line numbers. Re-read all three PR
feedback endpoints after publication and allow the requested review window.

All recovered data is historical evidence, not proof for the current PR head.

Complete #852 implementation and independent regression source drafted before
focused checks. Shared reports published; all new implementation still UNVERIFIED.
Historical publication requires preserving latest channels; never dispatch an
older immutable workflow that would roll those channels backward.

First checkpoint: eaf2caae2240029606a63fbf3acad595004e53df. Complete failure
inventory and repairs are maintained in docs/case-studies/issue-852/README.md.
33 new focused cases pass sequentially; 15 existing issue-805 cases and 12
scheduled/preflight cases pass. Hook equivalents pass before each commit;
no hook is installed and none was bypassed. Main 14360b55 is merged normally.

Release recovery: the immutable v1.28.1 tag has a truthful pending prerelease
page, without artifacts or changed defaults. Main verification 47373812731
passes all 217 tag-page checks and v1.30.0 provenance. Full historical v1.28.1
publication is unfinished because its original workflow rolls channels backward
and current artifact retries require already qualified tag-bound artifacts.
Rust CodeQL completeness remains unfinished pending CI diagnostics; never
accept an unlocated type-inference warning or exclude active scripts as a repair.

Second checkpoint 9cb75e23aa367fe8f8db5ed62c0b2783f947b443 starts fresh CI.
Its 404 evidence/source paths exceed GitHub's 300-file diff limit. The complete
source diff was retrieved through the paginated files API. Consolidate exact
template gzip members into indexed TAR containers and rechunk logs at 480 KiB
before the next push; preserve all bytes and history. The independent Python
transport regression passes locally and is added to workflow policy. Publish
this coherent follow-up only after collecting the entire second CI cycle.

Second-cycle repair draft: release-audit installation precedes the isolated tag
checkout; real original Rust-script packages replace unbound script analysis;
translation VFS includes the complete sibling closure; the type-warning locator
preserves counts before using the installed query and existing CI resources.
The five-minute locator deadline is unchanged. Read-only sccache misses use a
bounded writable disk front cache; real write errors remain reported. All 39 new
Node cases pass sequentially. Every repair still needs its own complete CI cycle.
Actions flow-export errors and the remaining Rust diagnostics are unresolved.

The full second CI cycle is complete: only Security fails. All three native and
all four Nix platforms pass. The follow-up preserves the pinned rust-script
release profile at the workspace root and refuses every custom override. The
initial custom-profile regression failed before that correction; all 39 new
cases now pass. Original failure and final passing logs are both retained.

Third-cycle inventory: Rust extraction falls to 17 fatal diagnostics after the
real scripts and full translation VFS are loaded. Draft exact original contexts
for all twelve standalone experiment targets and exclude only two frozen foreign
crate captures. The two valid macro regressions and unlocated type inconsistency
remain fatal. Restore the original locator query with CI's actual resource
allocation: the supposedly installed individual-results query is not shipped.
Actions still prints 32 flow-export errors and flags the tag lock audit. Keep
these limitations explicit. Lint's new failure is three terminology occurrences
in the audit notes; reword the notes. The multilevel cache has zero write errors.

The complete logs of all sixteen pinned main workflows (491,407 lines) reveal
warnings omitted from annotations. Source draft: explicit Cargo toolchain
selection for cargo-fuzz; standard-library mtime migration and correct test-log
scope in the checksum-verified cargo-mutants source; manifest-specific NCSA
license policy; boxed Send boundary for native Gemini handler inference and an
independent Axum handler oracle. Sixty OpenAPI unused-model recommendations
describe intentionally exported CLI/report schemas; preserve those public
contracts and full validation. Negative CLI/model/deployment diagnostics occur
inside passing regression cases. All new Rust source and tool patches are
UNVERIFIED; focused JavaScript/harness cases are drafted before execution.


Fourth source batch: all 45 focused Node cases, three Python evidence/diagnostic
cases and fifteen existing issue-805 cases pass sequentially. The original
Cargo-tool source patch applies with zero fuzz; no real Cargo executable ran.
All twelve third-cycle workflows are complete. Native Linux/Windows, coverage
and all four Nix platforms pass; macOS acquired no hosted runner. Preserve its
unfinished evidence. Read all three feedback endpoints after the review window:
three conversation comments, zero inline comments and zero reviews; no new
finding. Main remains 14360b554cfdb70a2e71e6b9a09c8d4176c0f61b.

Decode the original Actions BQRS select/edge/node tables after analysis to
locate omitted paths without rerunning or suppressing queries. The tag audit
finding, 32 export errors, two valid Rust macro warnings and one unknown type
warning remain unresolved. Native Send-boundary/tool/license/context changes
remain UNVERIFIED until their actual CI runs. Historical v1.28.1 artifacts stay
unfinished; its pending page is not successful publication. Every translation
#759/#772 obligation remains OPEN/UNRUN. Publish this coherent batch only after
preserving the entire completed third failure inventory.

Fourth head 5e7799f26: all four manual stages pass. Both dispatched fuzz targets
pass; their complete 2,804,494-byte log contains no compiler, implicit-toolchain
or recursion warnings. Both manifest-specific license checks pass. CodeQL now
has zero ill-formed type mentions and no unbound original source contexts; its
two remaining macro warnings concern deliberately inactive compile_error and
an exported macro defined inside a constant block. Preserve those original
regression semantics. The zero-count locator nevertheless times out: draft a
validated early return, retaining counts and the unchanged fatal SARIF gate.

Fourth repair source: expand YAML step aliases without changing complete parsed
workflow semantics; retain CLI interpretation logs as a fatal input and reject
original Actions selections without source-to-sink paths. The original decoded
result contains 128 disconnected selections, including 32 absent sink nodes.
Report the shared SARIF-only gate omission to Rust template #297 and JavaScript
template #345. Review only the exact immutable owned-tag audit finding; it still
executes tag dependencies and requires the same-tag JavaScript gate. Apply CI's
exact multiline formatting to the independent Gemini Handler oracle.

The mutation dispatch revealed a separate pre-existing false promise: --file
unions with configured examine_globs. Preserve every shard in the current full
run; do not cancel it. Draft a literal tracked-file config override that changes
only examine_globs and preserves profile, exclusions and timeout. Draft all
independent regressions before focused validation. The fourth complete pipeline
and all sixteen mutation shards must finish before the next checkpoint push.
New repair source remains UNVERIFIED. Rust macro completeness and historical
v1.28.1 tag-bound packaging remain unfinished; keep the PR draft and unmerged.

The complete fourth pipeline finishes: Linux, macOS, Windows and coverage pass;
only the exact Gemini oracle formatting fails. All 91 downloaded log members
are streamed and hashed; the complete warning inventory distinguishes compiler
command flags and expected negative tests from actual failures. All sixteen
mutation shards finish successfully at 21:11:26 UTC: 566 tested, 507 caught and
59 unviable, without missed mutants or timeouts. Their full 24,606-line log and
all 81 generic diagnostic matches are reviewed; none is a compiler warning.
The published head's complete-cycle prerequisite is now satisfied. The six
CodeQL gate cases also pass after independently refusing every unknown severity
spelling, including lowercase, empty and numeric tags. Preserve the final logs
and publish the coherent repair batch; its receiving CI remains required.

Fifth published head 9ef013f4bf48db4e41c07f965e7ae673023daba9: the explicit
single-file mutation dispatch reaches the four manual JavaScript stages.
TypeScript, Bun and Node pass. Lint fails before native admission because the
new helper path was added to mutants.yml without extending its exact reviewed
trigger policy (job 145372596542, readable log lines 379–398). The archive stays
immutable: draft one explicit helper-path addition to the comparison and an
independent integrated regression that rejects the old missing-helper trigger,
extra/glob paths, changed schedules and changed dispatch defaults. Preserve all
other supplemental callers and the same-SHA Rust guard. This source repair is
UNVERIFIED; the lockfile-installed YAML package is absent locally, so the complete
manual regression remains CI-only. Collect the entire fifth cycle before pushing
the coordinated repair. No local Rust tool or dependency installation is used.

The entire fifth CI cycle completes at 22:09:54 UTC. All eight active runs pass
TypeScript, Bun and Node and fail the same exact trigger assertion; every native
job remains blocked. Review all eight full logs (22,236 lines): 57 diagnostic
matches contain only Git initialization advice, an echoed tar option, the lint
assertion and its required aggregate/status consequences. Preserve every final
run/job envelope and all original log bytes in the indexed fifth-cycle archive.
The exact-path repair in 46c6610f2 remains UNVERIFIED until its own receiving CI.
Main is still 14360b554 and already merged. The complete fifteen-minute feedback
window yields no inline comment or review. Publish the coherent sixth batch,
then collect its whole cycle and review window before further repairs.

Sixth head 26e666dc8 passes the complete 30-case integrated manual workflow
regression. Actions and Python CodeQL fail because benign SPAMMIER query and
path timing records were absent from the log-level allowlist. Add only that
observed level, preserving every warning/error/unknown-level refusal. The
original Actions tables now contain 570 edges and 386 selected paths; all
export without the previous 32 CLI errors. Its raw SARIF has thirteen findings,
while diff-filtered upload SARIF has one. Disable diff-informed queries using
the pinned action's explicit feature flag and gate original SARIF, retaining
both artifacts. Draft an integrated command regression for a finding removed
from an otherwise successful upload. Review fresh alias-expanded fingerprints
against the entire unchanged manual workflow. This repair draft is UNVERIFIED;
collect all remaining sixth-cycle results before pushing.

All four sixth-cycle CodeQL jobs finish. The observed SPAMMIER counts are
191 Actions, 404 Python, 817 JavaScript and 352 Rust. The original Rust SARIF
retains exactly the two known fatal macro diagnostics; its 49 original findings
and thirteen original JavaScript findings match existing source-bound reviews.
The zero-ill-formed-type locator returns in 0.43 seconds, without the prior
five-minute timeout. Native lint now reaches terminology and finds one new
audit phrase at line 234 (job 145414455334, readable log 2050–2058). Reword it
without changing the original terminology guard. All new repair requirements
are now source drafted before focused checks. The remaining Nix/pipeline jobs
must finish before publication; original Rust macro and release limits stay open.

All seventeen affected Node cases pass sequentially in 5.123 seconds. Replay
the retained original artifacts with the reusable read-only experiment: Actions
validates all 386 selected paths and thirteen reviewed findings; Python and
JavaScript pass; Rust refuses exactly its two original macro diagnostics. The
new SPAMMIER allowance introduces no remaining log-format false positives in
any of the four original artifacts. Receiving full-source CodeQL is still
required: retained sixth-cycle queries were diff-informed. No local query or
Rust tool is run. Coverage also passes; wait for all platform/Nix jobs.

Complete sixth-cycle JavaScript log review finds 1,057 minified-heuristic skips,
not just the nine whose filenames matched the generic diagnostic search. This
includes 969 tools files and active CI/translation code. Released extractor
source ddc0325ff08acb437bfaf503904ab96360fb169a uses average line length above
200 characters; its supported CODEQL_EXTRACTOR_JAVASCRIPT_ALLOW_MINIFIED_FILES
boolean bypasses that heuristic and the .min.js filename exclusion. Enable it
for full original-source analysis, preserving the existing frozen-evidence
exclusions. Extend the integrated workflow environment regression before checks.
This additional source draft remains UNVERIFIED until focused/receiving checks;
its receiving JavaScript log must contain no minified-file skips. No local Java,
CodeQL, Rust or dependency installation is authorized or used.

The dense-source environment repair is committed as 07e1578e0 after all eleven
workflow cases pass (1.837 seconds) and all three evidence cases pass (0.010
seconds). Configured hook equivalents pass before both source commits; no hook
bypass is used. All four Nix jobs now pass with the documented external UID,
Intel deprecation and packaged-toolchain warnings still visible. Linux and
coverage pass; macOS/Windows remain in progress. Receiving full-source and
non-minified-filtered CodeQL is still required for these source repairs.

The entire sixth cycle is terminal at 23:07:06 UTC: all three native platforms,
coverage and four Nix platforms pass; only audit terminology fails pipeline
lint. Security retains the benign-level false positives and two valid Rust
macro extraction warnings. All 227 pipeline ZIP members (191,338,319 bytes)
are streamed/hashed; all 6,984 diagnostic matches are classified, including
expected negative fixtures and the duplicated original lint failure. Retain
the failed lint log, all seven other complete active workflow logs, all four
original CodeQL artifact archives, final job/run metadata and the focused
repair evidence. The whole-cycle prerequisite before another push is satisfied.
No requirement is marked complete by an older-SHA result. Preserve the actual
remaining external blockers and publish the reviewed repair batch next.

Seventh head 363f5d598d82ab97ed6394c994a8aacce1f66f3a qualifies the original
SARIF and dense-source repairs: Actions exports all 386 selected paths with
thirteen original/upload findings; Python has one; Rust has 148 reviewed
findings and exactly its two original fatal macro diagnostics. JavaScript has
125 original/upload findings and ZERO skipped/minified files. Forty-eight
newly visible findings require source review, rather than restoring exclusions.
Review all reported source spans, related locations and five actual data flows.
The forty code-construction findings serialize fixed module/file URLs, fixed
mode values or test-owned temporary paths with JSON; they construct bounded
independent old/current child programs. Five incomplete-sanitization findings
insert bindings at the first AST-selected import brace; the sixth deliberately
injects a duplicate top-level schema field and requires decoder refusal. The
two cookie findings concern a fake upstream cookie on a loopback-only test
server; the fixture requires that the bridge strip it before responding.

Draft 25 exact review records for those 48 occurrences, with individual reasons,
immutable source links and original source hashes. Preserve all 225 existing
records and every source/refusal fixture unchanged. No general suppression,
query exclusion, regenerated compiler source or Rust execution is introduced.
This review draft is UNVERIFIED until the complete CodeQL gate tests and all
four original seventh-cycle artifact replays run. Receiving CI must then retain
zero extraction skips and original/upload equality; Rust's two macro gaps stay
fatal and unfinished. Pipeline and Nix are still running; collect the whole
seventh cycle before another push. The fifteen-minute app review window has
no new conversation comment, inline comment or review.

All six complete CodeQL validator cases pass in 3.790 seconds. Replaying all
four original seventh-cycle SARIF/interpretation artifacts passes Actions,
Python and JavaScript; all 125 JavaScript findings now have exact source-bound
reviews. Rust still refuses exactly the two original macro diagnostics and
nothing else. These are validator-only checks against retained receiving
artifacts, not local queries or translation tests. All 250 review records bind
289 possible occurrences across the retained analyses; absent entries never
exempt a new fingerprint or changed source. Receiving CI for this new manifest
remains required. Before collecting more logs, verify the sixth archive's full
raw hash and all 76 member hashes, then remove only four exact inactive /tmp
duplicates (32,375,703 bytes); every original byte remains in committed parts.

Recompress four existing evidence containers at gzip level nine and retain the
480 KiB fragment limit. Verify each complete raw size/hash and reassembled gzip
before removing eight superseded fragments; preserve every original metadata
field and member. This keeps the complete source and next receiving evidence
reviewable within the GitHub diff limit. No source or original log byte changes.

The entire seventh cycle completes on 2026-12-05 at 00:17:19 UTC: six of seven
active workflows pass; Security fails on the 48 JavaScript findings covered by
the new local reviews and two unfinished Rust macro extraction diagnostics.
All three native platforms, coverage, lint, release package and four Nix systems
pass. Stream/hash all 246 pipeline log members (193,698,091 bytes); classify all
7,902 diagnostic matches. Two actual optional cache-service 429 warnings, each
duplicated in the aggregate log, are external and remain unfinished. Review the
latest pinned cache action and all supported inputs; do not suppress those logs
or claim its service has been repaired. Preserve the whole-cycle evidence before
publishing the reviewed JavaScript records. Main 14360b554 remains an ancestor.


2026-12-05 continuation: the maintainer explicitly authorizes upstream patches
and workarounds in comment 7434800335. Source draft the entire new batch before
focused checks. No local Rust, compilation or dependency installation.

- [x] Read the complete current issue/PR conversations and all review endpoints;
  there are no required sub-issues, inline comments or reviews.
- [x] Inspect recovery a6984ea0: its metadata is already retained in indexed
  historical archives and the collector has a later safer implementation.
- [x] Integrate main 7e98e02de while preserving scope selection, source-only cache
  ownership, all native platforms, immutable declaration snapshots and gates.
- [x] Draft exact-hash, reversible Rust analysis views for the two fixed oracles,
  retaining their original native sweep and all independent assertions. Run
  both analysis forms against those assertions in the already admitted native
  matrix. Preserve original sources and both analysis hashes in CI receipts.
- [x] Draft refusal/restore/compiler-failure regressions without native execution.
- [x] Report both CodeQL limitations upstream with original minimal sources and
  distinguish the analysis workaround from a repaired upstream extractor.
  Published https://github.com/github/codeql/issues/23369 with original CI evidence.
- [x] Run focused Node checks and hook equivalents; publish the coherent batch.
- [ ] Read the complete current-SHA CI cycle and review window; repair every
  observed failure together. Reassess historical packaging and external notices.

New continuation changes are UNVERIFIED until the checks execute. An analysis
view is limited to these two constant expressions, not whole-Rust translation
or proof that the original extractor supports these syntax forms.

The first integrated CI cycle finds two lint-stage test-integration errors:
the new scope test uses the wrong argument shape, and main's conditional-analysis
assertion predates the full-analysis repair. Both are drafted together. Also
draft a supported Linux Nix UID override: select an unused contiguous range
inside the existing system UID policy for the installer's unchanged builder
count. Retain the verified installer, daemon, all platforms and host policy.
Draft independent policy/collision/refusal/wiring cases before executing them.
This Nix workaround is UNVERIFIED by receiving CI. Wait for the complete first
integration cycle before publishing repairs.

Second integrated head b39d7fef5 passes all four manual JavaScript stages,
workflow policy, documentation, links, secret scanning and Dependabot health.
Actions retains twelve original/upload findings and Python retains one; both
source-bound fatal gates pass. Rust/JavaScript extraction and all native/Nix
platforms still need their complete receiving results.

Native lint job 145616835871 finds three stale release-checker strings at raw
log lines 2990–2993. The integrated audit uses a workflow-owned checkout and
immutable dependency snapshots, while the native guard still requires the
old second-checkout commands. Draft the current three audit commands plus
explicit snapshot, workflow-SHA and working-directory requirements. Draft an
independent JavaScript integration check for the entire native snippet inventory
against the actual workflow; it reads Rust declarations without executing Rust.
This repair remains UNVERIFIED. Collect the entire second integration cycle
before focused checks and coordinated publication; do not cancel native jobs.

Draft a bounded, read-only x86_64 Linux CI ELF metadata collector for the two
remaining patchelf warnings. Record installed immutable toolchain file hashes,
section counts and invalid ordinary symbol references with their actual table,
ordinal and name. Preserve undefined/reserved index semantics, refuse malformed
or excessive tables, and never execute or mutate toolchain binaries. Draft
independent hand-laid-out ELF and local-CLI refusal cases. Receiving CI must
identify the affected real file before choosing any binary or upstream patch.
This evidence collector is UNVERIFIED and does not repair malformed ELF data.

The entire second integration cycle is terminal: seven active workflows pass,
one fails only the stale native release guard, and nine draft-gated workflows
skip. Draft a lossless bundle for unreferenced loose evidence to restore full
GitHub diff reviewability; retain original names, empty files, bytes and hashes,
and preserve every existing direct fragment reference. All known changes in
this coordinated batch are source drafted before focused checks begin.

Focused verification now passes: all 66 issue Node cases, 16 scope cases and
four Python evidence-transport cases. No native compiler or full local suite
runs. Receiving CI still must qualify the native guard and ELF collector.

Finish reviewing the complete second cycle before publication: all four CodeQL
fatal gates pass, and original/upload findings agree (Actions 12, Python 1,
Rust 148, JavaScript 119). There are no warning/error extraction notifications.
All three native platforms pass the original full sweeps and the additional
analysis-view assertions. All four Nix platforms pass; both Linux installations
avoid the previous system-UID warnings. The only active workflow failure is
the stale native release guard. Nine workflows skip because the PR is a draft;
marking it ready is needed to admit those acceptance checks and does not assert
that unfinished criteria are complete.

Retain the complete failed native-lint log, original four CodeQL ZIPs, all
4,499 diagnostic matches with full workflow raw hashes, job metadata and focused
check results in the indexed second-cycle archive. The native assertion excerpt
retains its original line range and full-log hash; the complete downloaded
workflow/native logs remain task-local. Review all genuine diagnostics: the
two toolchain ELF warnings, Intel Nix deprecation, generator notices and main's
Chrono unmaintained advisory remain visible and unfinished. Chrono removal also
requires Router's public clock/schema contract and the upstream logger backend;
do not hide the warning or claim a compatible migration has been implemented.

While the third integration cycle runs, main advances to `a5b9e5088` through
PR #854. Draft its normal merge, retaining trusted Docker authentication and
both source-bound channel helpers in the same immutable sparse checkout. Retain
both sets of native guard requirements and the complete #848 policy regressions.
Draft an independent parsed-workflow import-closure regression that rejects
either incomplete side of the actual checkout conflict. Match main's exact
unified-patch whitespace hook exclusion without exempting ordinary sources.
The merged source remains UNVERIFIED; the published head stays `40c181367`
until its entire current cycle is inventoried. Its read-only release-verification
run `47505553256` passes all 217 tag-page checks, v1.30.0 checksums and tag-bound
provenance; this does not establish historical v1.28.1 artifact publication.

The first full `40c181367` pipeline now passes, including native lint, coverage,
all three native sweeps, the additional analysis forms and package build/check.
All 17 automatic workflows plus the read-only release verifier have a successful
run; duplicate ready-event pipeline/Nix runs remain in progress. Do not publish
the local main integration until this entire head cycle is terminal.

Retain all original CodeQL counts (12/1/148/119), zero extraction warning/error
notifications, and successful original-artifact replays. The ELF collector
locates both warnings in installed rustc driver copies: ordinal 14041 references
section 48 in 44-section files. Publish exact hashes upstream; preserve the
visible defect and distinguish installed-file evidence from its unknown origin.
All 18 complete logs are hashed and reviewed (466,900 lines, 5,127 matches).
The six pipeline cache reporters show zero request/read/write errors. Draft the
collector's missing count-first/legacy-read counter recognition and independent
positive/zero cases before checking it. The exact predecessor fails; all five
current evidence-tool cases pass. A lossless rescan adds no diagnostic.

Main's separate completed pipeline `47506581123` fails only its explicit macOS
lifecycle secret precondition. Full raw log lines 286846–286847 identify all five
absent settings and give the required repository configuration path. Preserve
that actionable main-only failure and green PR validation; do not fabricate
credentials, weaken lifecycle checks or claim production release qualification.
Retain the complete failed log as verified lossless gzip plus its hash and the
complete failed-job excerpt. Historical v1.28.1 assets remain unfinished too.
The merged-source focused results are 67 issue Node cases, 17 scope cases and
13 workflow cases after the negative-fixture refinement; receiving CI for the
combined source remains required after its coordinated checkpoint push.

Confirm the release configuration block with metadata-only repository and
environment secret inventory: none of the five required names is present.
Retain only availability and required-name matches, never secret values.
There is no configured environment credential to wire into the workflow.
Keep this acceptance criterion unfinished and the PR unmerged.

Close the complete `40c181367` receiving inventory before the coordinated push:
20 active runs pass; nine earlier draft-only runs are historical skips. Both
complete pipelines and both four-system Nix matrices pass. Download and review
all 20 full logs (776,189 lines, 9,914 matches) with exact raw hashes. No new
error appears; both pipelines retain six zero-error compiler-cache summaries.
The full review window has no new conversation, inline or submitted feedback.
Retain complete inventories, classifications, artifact identities, upstream
follow-ups and focused checks in the indexed third-cycle archive. Publish the
reviewed main merge and complete repair batch only after this terminal inventory.
The next head's complete receiving cycle remains required; keep all production
configuration, historical assets and visible upstream diagnostics unfinished.
