# Issue #848 implementation and verification ledger

Source draft in [PR #854](https://github.com/link-assistant/router/pull/854).
All new behavior and regression cases are unverified until their checks run.
No local tests, compilation, translation, or experiments have been executed.
The earlier #759/#772 bulk draft remains open independently.
The explicitly requested hook-equivalent source checks passed using system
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
| Apply the policy to all linked templates and supported registries | Audit ten pinned repositories in `docs/ci-cd/trusted-publishing-templates.md`; retain proposed JavaScript, Rust, Python and C/C++ changes, regression source, fragments and complete source ancestry in `docs/ci-cd/template-drafts/`. | Four unexecuted patch bundles cover Docker, npm, crates.io, PyPI and NuGet. C# has a matching existing selection boundary; other native paths remain inventoried. None was applied, checked or delivered upstream. Router CI cannot establish receiving correctness. Cross-repository delivery scope is pending clarification. |
| Publish missing release images and record digests | Preserve immutable tags and existing publication/provenance checks; follow the documented recovery procedure after configuration and CI succeed. | Live publishing remains blocked by Docker-side configuration and successful release checks. No image digest or completed recovery is claimed. |

Plan: finish and review the Router source batch, then commit a coherent source
checkpoint. Receiving integration, existing and new regression suites, complete
native workflow checks, and live publication remain unfinished.
Keep CI status, logs, artifacts and review feedback uninspected under the current
bulk-draft publication policy; local behavior checks remain unrun. After the
complete draft and execution authorization, collect all permitted hosted failures
for the exact SHA before a repair push. Keep this PR a draft while acceptance
criteria remain blocked or unverified. Manual source and SCM checks do not
establish working registry credentials or successful publication.

The requested single Router pull request cannot integrate another repository's
workflow. Template PR scope was requested asynchronously; no answer or external
publication authorization is inferred from elapsed time. Independently, the
repository's explicit source-only policy prohibits local behavior checks and CI
feedback inspection during the open bulk draft. No Rust tool, build, registry
write, release dispatch, or image recovery was attempted. This checkpoint is
not ready for merge or for `gh pr ready`.
