# Issue #848 implementation and verification ledger

Source draft in [PR #854](https://github.com/link-assistant/router/pull/854).
New changes remain unverified until their exact-head checks run. Hosted results
below qualify the named checkpoint only; live publishing remains unverified.
No local tests, compilation, translation, or experiments have been executed.
The earlier #759/#772 bulk draft remains open independently.
The first checkpoint's explicitly requested hook-equivalent source checks passed using system
Python and its existing YAML parser. They cover whitespace (with verbatim patch
context excluded), final newlines, file size, conflict markers, YAML, TOML and
debug statements. They do not execute the implementation or regression cases.

| Requirement | Implementation | Verification and remaining work |
| --- | --- | --- |
| Prefer Docker Hub trusted publishing | `scripts/dockerhub-auth.mjs` exchanges GitHub identity with Docker's production identity endpoint before considering a supplied secret. | Independent mocked exchange cases passed in hosted Workflow policy at `dcb6d1221`; no live exchange is claimed. |
| Fallback only when supplied and valid | Both credentials must authenticate and open an empty upload for the exact image; missing credentials, insufficient scope, invalid exchanges and unavailable endpoints fail closed. | Hosted no-secret, invalid-secret, denied-write, malformed-response and redaction cases passed at `dcb6d1221`; live credentials remain unverified. |
| Preflight, both publishing jobs and provenance verification use the same policy | Shared resolver and registry probe; each publishing job proves and uses its own selected credential, masks it and retains fatal login/push failures. The manifest and provenance jobs gain `id-token: write`. | Workflow regression cases and the existing preflight suite passed in hosted Workflow policy at `dcb6d1221`. |
| Preserve release behavior | Existing architecture matrix, same-SHA JavaScript gates, GHCR public pull, provenance checks, and best-effort same-image upload cleanup remain. A patch changelog fragment triggers regular release automation. | The selected-credential native regression passed at `38d9ffee5`. Main integration preserves its new macOS credential gate and cleanup diagnostics; those integrated changes require fresh hosted checks. |
| Prepare Docker-side trust | Document the organization requirement, connection ID, exact subject claims, repository permissions and fallback setup. | Docker organization administrator must configure the connection. Repository access alone cannot create a Docker-side trust relationship. Live OIDC remains unverified. |
| Apply the policy to all linked templates and supported registries | Audit ten pinned repositories in `docs/ci-cd/trusted-publishing-templates.md`; retain proposed JavaScript, Rust, Python and C/C++ changes, regression source, fragments and complete source ancestry in `docs/ci-cd/template-drafts/`. | Four patch bundles cover Docker, npm, crates.io, PyPI and NuGet. Router CI now schedules their standalone mocked registry cases from the exact retained source closure, plus Python NuGet cases. C# has a matching existing selection boundary; other native paths remain inventoried. No bundle was applied or delivered upstream; complete receiving checks remain unfinished. Router CI cannot establish receiving correctness. |
| Address every security review finding | NuGet selection launches each original preflight/publish command with the selected key only in its child environment. PyPI workflows retain the official trusted/attested action, conditionally attempt a supplied fallback, and require a successful upload. The standalone Twine helper never exports or logs credentials. Complete snapshots and patches follow the source changes. | Regressions cover unchanged runner files, secret-free logs/arguments, selected child credentials, fatal selection/upload failures, disabled publishing and continued preflight collection. JavaScript cases check every caller and snapshot/source identity. Hosted regressions and all CodeQL languages passed at `dcb6d1221`; all four findings are fixed and their threads have evidence replies and are resolved. |
| Publish missing release images and record digests | Preserve immutable tags and existing publication/provenance checks; follow the documented recovery procedure after configuration and CI succeed. | Live publishing remains blocked by Docker-side configuration and successful release checks. No image digest or completed recovery is claimed. |

The Router source batch has been reviewed and published as a source checkpoint.
Receiving integration, existing and new regression suites, complete
native workflow checks, and live publication remain unfinished.
The current user request explicitly requires security-review and CI inspection;
this overrides the older no-feedback restriction for this issue. Local behavior
checks remain unrun under the specific no-local-execution instruction. Collect
the permitted hosted results for each exact SHA. Keep this PR a draft while acceptance
criteria remain blocked or unverified. Manual source and SCM checks do not
establish working registry credentials or successful publication.

The requested single Router pull request cannot integrate another repository's
workflow. Upstream template integration and live registry configuration remain
external acceptance criteria, not completed by retaining patch bundles. The
repository's explicit source-only policy still prohibits local behavior checks.
No local Rust tool, build, registry
write, release dispatch, or image recovery was attempted. This checkpoint is
not ready for merge or for `gh pr ready`.

## Security repair evidence

The requested review inspection confirmed CodeQL's NuGet findings at lines
49/51 of checkpoint `bc1b0d43ddf5d56726885fb9fcf20d31d82774a7`.
Fresh annotations also reported the PyPI helper's mask-log paths at lines 39/63;
these are included in the repair. No scanner exclusion or suppression was added.
The Workflow policy run [47416747105](https://github.com/link-assistant/router/actions/runs/47416747105)
passed for that older SHA, including the then-existing #848 Node cases. That
result does not verify the new Python cases, bundle cases or security repair.
`git diff --check` passes for the repair source; no local implementation,
regression, syntax/compiler or hook-equivalent checks were executed this session.
Source-only snapshot construction used the retained original sources without
executing any proposed helper, workflow or test. The fetched default branch
`14360b554` is already an ancestor; `git merge --ff-only origin/main` reported
"Already up to date."

## Hosted checkpoint evidence and native regression repair

At `dcb6d1221112b2f00027958effc8152d26434af1`,
[Workflow policy](https://github.com/link-assistant/router/actions/runs/47434878074)
passed its four JavaScript prerequisites, actionlint, Zizmor and tooling. The
[tooling job](https://github.com/link-assistant/router/actions/runs/47434878074/job/145401711994)
passed 19 top-level issue #848 Node cases, including all three retained registry
helper suites, and nine NuGet Python cases. Their reported durations satisfy the
declared deadlines. Existing release regression suites also passed.
[Security](https://github.com/link-assistant/router/actions/runs/47434877991)
passed all four CodeQL languages and its aggregate check. Code-scanning alerts
256 through 259 are fixed. Every reported NuGet/PyPI review thread has a reply
naming that commit and its hosted evidence, and is resolved. Documentation,
documentation links and secret scanning passed for this same head.

The [main pipeline](https://github.com/link-assistant/router/actions/runs/47434878729)
completed with failures in Linux, Windows, macOS and coverage: the existing
`release_workflow_publishes_synced_docker_hub_image_before_crate` regression at
`rust/tests/release_workflow_test.rs:755` still required three direct-secret
logins (actual zero, expected three). Preserved coverage log lines 8269–8273
and Linux log lines 9206–9209 identify the same assertion. Windows log lines
51588–51591 and macOS log lines 9276–9279 report it as well. All four failed
job logs were saved and reviewed before the coordinated repair push; every
failure is the same assertion, and the other completed checks passed.
Its replacement
requires all three selected usernames/passwords, all three selection steps,
and rejects bypassing selection with the fallback secret. Existing image,
login-count, metadata, native matrix and publication-order checks remain.
This native regression repair is source drafted, not executed locally; it
requires fresh exact-head CI.

## Main integration and current work plan, 2026-12-05

1. **Reviewed:** complete issue and comments, all PR conversation/inline/review
   comments, and the ten-template table in Hive Mind's current guidance. GitHub
   reports no required sub-issues. All four existing security threads are resolved.
2. **Integrated:** main `7e98e02deead75e6551439b2ff3d18e4ebcceeab` in merge
   `7c509d56c`. Resolve both preflight conflicts by keeping the complete helper
   checkout plus main's lifecycle credential script. Retain the lifecycle gate
   and move main's exact-image delete-challenge diagnostic into the shared probe.
3. **Drafted, unverified:** regressions cover the retained lifecycle gate,
   redacted cleanup diagnostics for both selected credentials, and CI selection
   for either shared helper, every #848 regression/source, and retained template
   inputs. Main's path-based Workflow policy selector previously missed changes
   limited to those inputs. The three Docker template closures now include the
   same shared probe and regression source, constructed from retained originals.
4. **Next:** publish the coherent integration, collect all current-head hosted
   checks and review findings, preserve complete failed logs before a coordinated
   repair, and record exact-head results. No previous head's green checks qualify
   the merge. Local tests, compilation, translation and Rust tools remain unrun.
5. **External acceptance remains unfinished:** configure Docker organization
   trust or a valid supplied publishing credential; recover missing release
   images and record immutable digests through an approved exact-source path;
   integrate template changes upstream and complete receiving/live checks.
   PyPI fallback-only preflight still has the limitation documented in the PR.
   These conditions prevent completion and readiness even if Router CI passes.

At this review GitHub again lists zero repository Actions variables, secrets
and environments. That inventory does not rule out organization inheritance or
prove Docker-side settings; this session has no demonstrated usable publisher
configuration. Main also requires five macOS lifecycle inputs before a release,
which cannot be waived to recover images. No credential, trust mapping, tag,
release dispatch or registry upload was changed.

The unavailable commit hooks were explicitly bypassed with
`git -c core.hooksPath=/dev/null commit`. Before each commit,
`git diff --cached --check` and the existing source-only
`/usr/bin/python3 experiments/issue-848/check-hook-source.py` cover the configured
whitespace, final newline, size, merge marker, YAML, TOML and Python debugger
checks. These source checks do not execute the implementation or test cases.
No additional dependency tree or local build was created.
