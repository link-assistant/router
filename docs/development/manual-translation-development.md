# Temporary manual translation development

On 2026-11-11 the maintainer requested suspending checks that require automated
translation and finishing translation manually; that original comment is no
longer available. On 2026-11-13 the maintainer [repeated the instruction](https://github.com/link-assistant/router/pull/785#issuecomment-6864697228):
skip those checks temporarily while preserving them in code, focus on manual
changes, make sure the router system works, and ensure all CI/CD checks pass.
The temporary development workflow implements that instruction. A passing
development run does not prove translation freshness or runtime parity. The
complete strict workflow and its original tests remain checked in.

## Active development checks

`.github/workflows/javascript-manual-development.yml` checks the exact immutable
SHA supplied by each caller. Lint and the Node and Bun test stages use Node
26.13.1 with npm 12.2.3. The TypeScript stage uses Node 20.20.2 with npm 11.21.3
for the compiler's native binding checks. Stages that use Bun pin 1.4.5. Every
active stage must succeed. The aggregate rejects skipped, cancelled and failed
stages. `JavaScript fully green` covers these temporary development stages:

| Stage | Complete checks retained |
| --- | --- |
| lint | JavaScript syntax, shared asset consistency, manual workflow policy and its regression file, real pipe trace regression file in Node and Bun |
| node-tests | Every existing `js/test/native-*.test.*` file under Node |
| bun-tests | Every existing `js/test/native-*.test.*` file under Bun |
| typescript | Original Node deadline-auditor regression file and deadline; public and native strict declaration tests; strict compilation of the existing native TypeScript tree; translation compiler declaration checks; UI production build |

The two declaration checks and the paired persistent-client test use TypeScript
7.0.2 through the `typescript-native` alias. The `typescript` dependency in
`js` supplies the locked TypeScript 5.9.3 JavaScript API used by the translation
compiler and deadline auditor. Its source-identity checks bind the compiler to
that install path and release. Dependabot tracks the canonical CLI in `ts`.
Refresh the `js` alias in the same change, because the default npm updater
skips aliases. The lane compiles the checked-in native TypeScript with the
original deadlines and strict options.

For benchmark comparisons against `9c5aee13f`, the Node, Bun, and TypeScript
jobs install the TypeScript 5.9.3 compiler from the lockfile at `481fd09a5` into
the runner's `js/node_modules`. The benchmark base has a development dependency
update to TypeScript 7.0.2, while its deadline auditor and paired implementation
tests still require the 5.9.3 API and CLI. The jobs fetch the compiler lockfile
from the canonical repository and install and verify it in the runner's temporary
directory before checking out the requested SHA. After checkout, they move that
compiler into the installed dependencies and verify that the tracked source is
unchanged. The comparison requires all four stages to pass on the exact base.
Regular CI uses the checked-out commit's own lockfile with the restored compiler
pin.

Four lint commands came with this lane: the workflow policy regression file, the
workflow audit, and the Node and Bun runs of the pipe trace regression file. On
the caller's own commit (`inputs.sha == github.sha`, the SHA every caller's
`javascript` job passes) they always run. A caller can also check another commit:
Benchmarks checks its immutable base before benchmarking it. There, each of these
commands runs only when that commit has its file (`hashFiles(…) != ''`). A base
from before the lane cannot carry them, and the workflows in effect come from the
caller's commit, which has already passed both audits. `LANE_FILES` in
`scripts/manual-development-policy.mjs` lists these commands and their required
conditions.

For the sequential local runner, use Node 20.20.2 so the compiler's native
binding checks can run in the same process environment as the other stages:

```bash
npm install --global npm@11.21.3 --ignore-scripts
npm ci --prefix scripts/ci --ignore-scripts
npm ci --prefix js --ignore-scripts
npm ci --prefix ui --ignore-scripts
node scripts/check-manual-development-local.mjs --receipt /tmp/router-manual-development.json
```

The local runner checks SHA and worktree content before and after execution,
collects failures across all four stages, and writes a **manual development
receipt**. Its `strictParity`, `fullGatePassed` and `rustAllowed` fields are false.
It cannot write a strict green gate stamp. The unchanged strict stamp verifier
and bounded Rust wrapper do not accept this receipt.

## Explicitly suspended automation

The complete original commands and deadlines remain in
`scripts/check-js-first-local.mjs` and `.github/workflows/javascript-first.yml`:

- Compiler forward and reverse whole-file receiving suites and their shard
  coordinator/freshness tests, including generated compiler registration.
- Native TypeScript regeneration and its whole regression file; generated
  TypeScript fixtures, profile/owned-definition checks, and generated
  serialization descriptor/bulk freshness and target checks.
- Strict parity and its acceptance suite.
- Canonical and owned forward generation/freshness, neutral/Unix/Windows
  profile matrices, and all reverse regeneration/freshness checks.
- Strict workflow/local-gate regression files that require the original
  automation call graph. They remain whole and are not represented as passing
  by the new development policy tests.

These checks are suspended at the caller boundary rather than changed to no-op
successes. The strict workflow remains callable by a reviewed strict caller.
Its structural audit is reused on an explicitly documented caller projection
to protect the conserved strict source policy; that audit executes no strict
stage and supplies no verification of translation.

The release test matrix also leaves the archived 2026-11-01 copied-profile
oracles unrun by default. Once the archives are refreshed and re-pinned, set
the repository variable `ROUTER_REQUIRE_NATIVE_PROFILE_ORACLES` to `1` to run
their preflight and copied Rust tests on the active Linux runners. A stale
archive, a failed source check or a failed copied test fails an opted-in job.
The macOS and Windows test commands remain in the workflow source. The copied
oracle source reader requires `O_NOFOLLOW` and `O_NONBLOCK`.

## Rust and publication boundary

The router itself is the Rust crate, so "the router system is working" can
only be verified by running its Rust checks. The reusable manual workflow's
`rust_allowed` output is therefore derived from the aggregate job: the
`JavaScript fully green` step writes `rust_allowed=true` to `GITHUB_OUTPUT`
only after it has verified that every active stage succeeded for the same
immutable SHA. A failed, cancelled, skipped, missing or unknown stage writes
nothing, so the output stays empty and every guarded Rust/release job is
skipped. Every downstream caller job keeps its original success/dependency
conditions and additionally requires that output to be `true`; literal
`true`/`false` values are rejected by the policy audit.

A pull request workflow cancelled by a newer run skips the aggregate. On an
active pull request run the aggregate still reports failed or skipped stages.

Once admitted, Rust lint, tests, coverage, builds and the other existing Rust
workflows run with unchanged commands, and their failures remain fatal. The
fixed nine draft-workflow triggers and draft conditions are preserved. Local
Rust tools remain forbidden by `AGENTS.md`; the local runner's receipt keeps
`rustAllowed: false` and cannot unlock the bounded Rust wrapper.

When resuming the strict workflow, restore the strict caller references and
remove the manual lane's Rust-output guards and `evidence-scope` inputs. Keep
the grouped PR jobs' explicit cancellation and prerequisite checks. Run the
complete original local gate, its complete policy tests, and all same-SHA CI
stages before claiming verified translation. The temporary local runner, manual
workflow, policy and documentation can then be removed together.

The last strict runs still reported missing/partial parity, carried source,
stale generated outputs and original deadline failures. None is repaired or
certified by suspension. Manual translation and the remaining issue #784
privacy criteria must continue to be tracked independently.
