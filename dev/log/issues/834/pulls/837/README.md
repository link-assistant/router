# Scheduled Merged Source Delivery failure

[Issue #834](https://github.com/link-assistant/router/issues/834) was opened by the scheduled reporter after [Merged Source Delivery run 250](https://github.com/link-assistant/router/actions/runs/46562998795). The run started at 2026-12-01T02:41:38Z on `main` at `9c5aee13fd88f4a1174ce83f9f943f7574a12517`. [PR #837](https://github.com/link-assistant/router/pull/837) records the investigation. Log line numbers below refer to `gh run view 46562998795 --repo link-assistant/router --log-failed`.

## Failure

| Job | Evidence | Cause |
| --- | --- | --- |
| [typescript](https://github.com/link-assistant/router/actions/runs/46562998795/job/142354930459) | Lines 339–641: all 10 cases in `scripts/test/node-case-deadlines.test.mjs` fail with `Deadline source audit requires installed TypeScript5.9.3` | `scripts/node-case-deadlines.mjs:34` accepts only TypeScript 5.9.3 from `js/node_modules/typescript`. That commit installed 7.0.2. |
| [node-tests](https://github.com/link-assistant/router/actions/runs/46562998795/job/142354930745) | Lines 1424–1440: `ERR_PACKAGE_PATH_NOT_EXPORTED` for `./bin/tsc` in `js/node_modules/typescript/package.json` | `js/test/native-client-persistent-draft.test.mjs` resolved `typescript/bin/tsc`. The TypeScript 7 package does not export that subpath. |
| [bun-tests](https://github.com/link-assistant/router/actions/runs/46562998795/job/142354930857) | Lines 2393–2398: the same persistent-client case fails under Bun | Same as `node-tests`. |
| `JavaScript fully green`, `delivery` | Aggregate failed. `delivery` was skipped. | `delivery.yml` runs artifact verification only after the reusable JavaScript gate succeeds. |

## Root cause

[PR #815](https://github.com/link-assistant/router/pull/815) (`39f7a800c`) was a grouped Dependabot update. It changed `typescript` from 5.9.3 to 7.0.2 in both `/js` and `/ts`. In `/js` that package supplies the JavaScript compiler API for the deadline source audit and source translator. TypeScript 7 does not provide that API. The PR's own `typescript`, `node-tests` and `bun-tests` checks failed, but it was merged on 2026-11-30T20:40:15Z. The `main` ruleset only blocks deletion and non-fast-forward pushes, so failed checks did not block the merge.

## Fix already on `main`

The compiler pin `a94041bb4` reached `main` through [PR #831](https://github.com/link-assistant/router/pull/831) at 2026-12-01T02:59:40Z. That was 18 minutes after the failing scheduled run started. The Dependabot guard and the regression test in `197a608c0` followed in [PR #833](https://github.com/link-assistant/router/pull/833) (merge `b0d5d7118`):

- `a94041bb4` restores `js/package.json` `typescript` to 5.9.3. TypeScript 7 stays available as `typescript-native` (`npm:typescript@7.0.2`) for declarations. `197a608c0` makes the persistent-client CLI test use that alias.
- `.github/dependabot.yml` gives `/js` its own update entry with `ignore: dependency-name: typescript`, so a grouped update cannot replace the audited compiler again. `/ts` keeps receiving TypeScript updates.
- `scripts/test/node-case-deadlines.test.mjs` adds `deadline analysis uses the pinned JavaScript API alongside the current declaration compiler`. It fails when the installed audit compiler differs from the `js/package.json` pin, or when the `typescript-native` alias and the `/ts` pin disagree.

## Verification

- `experiments/issue-834/reproduce-deadline-compiler.sh 9c5aee13fd88f4a1174ce83f9f943f7574a12517` installs TypeScript 7.0.2. It reproduces `# pass 0`, `# fail 10` and `Deadline source audit requires installed TypeScript5.9.3`.
- `experiments/issue-834/reproduce-deadline-compiler.sh HEAD` installs TypeScript 5.9.3. All TypeScript-audit cases pass, giving `# pass 10`. In this sandbox, one case fails: `actual ignored-stdio descendant survives TERM only until awaited owned-group escalation` (`Owned Node process group did not close within unchanged enclosing cleanup budget`). This case depends on process-group signal timing. It passed (`ok 10`) on hosted runners with the same Node 26.13.1. The same reusable `javascript-manual-development.yml` used by `delivery.yml` was fully green at `b0d5d7118` and at the release commit `43e4b4fd0`, in [CI/CD Pipeline 46604142609](https://github.com/link-assistant/router/actions/runs/46604142609).

## Remaining limits

- **Human action — Docker Hub credential.** The current release, [v1.26.11](https://github.com/link-assistant/router/releases/tag/v1.26.11), is a GitHub release with no assets. Its publication was blocked at [registry preflight in CI/CD Pipeline 46614675941](https://github.com/link-assistant/router/actions/runs/46614675941): `Docker Hub (denied) — Empty upload cleanup returned HTTP 401 ... Set DOCKERHUB_TOKEN to a token with write access to the Router image repository`. `GHCR (unknown)` is reported on the next line. Until a maintainer replaces `DOCKERHUB_TOKEN` and runs the recovery workflow, the next scheduled run's JavaScript gate should pass, but its `delivery` job is expected to fail. That fail-closed outcome is correct. `scripts/check-delivery.rs` writes the recovery command to the step summary: `gh workflow run release.yml --repo link-assistant/router --ref main -f release_mode=recover -f bump_type=patch`.
- **Recommendation — required status checks.** Make `JavaScript first (same commit) / JavaScript fully green` a required status check in the `main` ruleset. Without it, a red update like #815 can still be merged. This is a repository setting, so it is left to the maintainer.
- **Issue lifecycle.** `scripts/report-scheduled-workflow.mjs` closes #834 on the first fully successful scheduled run. Merging this PR with `Fixes #834` also closes it.
