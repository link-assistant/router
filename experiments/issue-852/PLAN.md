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
bounded writable disk front cache; real write errors remain fatal. All 39 new
Node cases pass sequentially. Every repair still needs its own complete CI cycle.
Actions graph-export errors and the remaining Rust diagnostics are unresolved.

The full second CI cycle is complete: only Security fails. All three native and
all four Nix platforms pass. The follow-up preserves the pinned rust-script
release profile at the workspace root and refuses every custom override. The
initial custom-profile regression failed before that correction; all 39 new
cases now pass. Original failure and final passing logs are both retained.
