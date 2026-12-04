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
