# Issue #848 implementation and verification ledger

Source draft in [PR #854](https://github.com/link-assistant/router/pull/854).
All new behavior and regression cases are unverified until their checks run.
No local tests, compilation, translation, or experiments have been executed.
The earlier #759/#772 bulk draft remains open independently.
The first checkpoint's explicitly requested hook-equivalent source checks passed using system
Python and its existing YAML parser. They cover whitespace (with verbatim patch
context excluded), final newlines, file size, conflict markers, YAML, TOML and
debug statements. They do not execute the implementation or regression cases.

| Requirement | Implementation | Verification and remaining work |
| --- | --- | --- |
| Prefer Docker Hub trusted publishing | `scripts/dockerhub-auth.mjs` exchanges GitHub identity with Docker's production identity endpoint before considering a supplied secret. | Independent mocked exchange cases in `experiments/issue-848/dockerhub-auth.test.mjs`; unrun. |
| Fallback only when supplied and valid | Both credentials must authenticate and open an empty upload for the exact image; missing credentials, insufficient scope, invalid exchanges and unavailable endpoints fail closed. | Drafted no-secret, invalid-secret, denied-write, malformed-response and redaction cases; unrun. |
| Preflight, both publishing jobs and provenance verification use the same policy | Shared resolver and registry probe; each publishing job proves and uses its own selected credential, masks it and retains fatal login/push failures. The manifest and provenance jobs gain `id-token: write`. | Workflow regression cases and existing preflight suite are scheduled by Workflow policy; unrun. |
| Preserve release behavior | Existing architecture matrix, same-SHA JavaScript gates, GHCR public pull, provenance checks, and best-effort same-image upload cleanup remain. A patch changelog fragment triggers regular release automation. | Existing preflight, workflow, and Rust source-policy checks remain required in CI; unrun. |
| Prepare Docker-side trust | Document the organization requirement, connection ID, exact subject claims, repository permissions and fallback setup. | Docker organization administrator must configure the connection. Repository access alone cannot create a Docker-side trust relationship. Live OIDC remains unverified. |
| Apply the policy to all linked templates and supported registries | Audit ten pinned repositories in `docs/ci-cd/trusted-publishing-templates.md`; retain proposed JavaScript, Rust, Python and C/C++ changes, regression source, fragments and complete source ancestry in `docs/ci-cd/template-drafts/`. | Four patch bundles cover Docker, npm, crates.io, PyPI and NuGet. Router CI now schedules their standalone mocked registry cases from the exact retained source closure, plus Python NuGet cases. C# has a matching existing selection boundary; other native paths remain inventoried. No bundle was applied or delivered upstream; complete receiving checks remain unfinished. Router CI cannot establish receiving correctness. |
| Address every security review finding | NuGet selection launches each original preflight/publish command with the selected key only in its child environment. PyPI workflows retain the official trusted/attested action, conditionally attempt a supplied fallback, and require a successful upload. The standalone Twine helper never exports or logs credentials. Complete snapshots and patches follow the source changes. | Regressions cover unchanged runner files, secret-free logs/arguments, selected child credentials, fatal selection/upload failures, disabled publishing and continued preflight collection. JavaScript cases check every caller and snapshot/source identity. Pending exact-head CI and security reanalysis; review threads remain open until verified. |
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
