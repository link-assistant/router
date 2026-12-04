# RUST template: complete tree comparison

Pinned source: [link-foundation/rust-ai-driven-development-pipeline-template@3af758dde876](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/tree/3af758dde8762d0380f3ef5c79344129e3a29939).

All 435 recursive tree entries are listed. The source closure retains 349 text blobs; 32 binary and 0 nonregular entries are identified in its index.

This is a full path, blob and role comparison, not a claim that peer applications execute in Router. “Different” compares immutable Git blob identity to the current Router file at the same path. Family mappings describe applicability; the audit report records behavior reviewed and adoption decisions.

| Pinned path | Role | Same path in Router | Router equivalent / decision |
| --- | --- | --- | --- |
| `.github` | directory | directory | container; inspect child rows |
| `.github/actions` | directory | directory | container; inspect child rows |
| `.github/actions/download-artifact` | directory | directory | container; inspect child rows |
| `.github/actions/download-artifact/action.yml` | local action | different blob | .github/actions/download-artifact; artifact contract |
| `.github/actions/setup-buildx-resilient` | directory | absent | container; inspect child rows |
| `.github/actions/setup-buildx-resilient/action.yml` | local action | absent | .github/actions/download-artifact; artifact contract |
| `.github/actions/setup-python` | directory | absent | container; inspect child rows |
| `.github/actions/setup-python/action.yml` | local action | absent | .github/actions/download-artifact; artifact contract |
| `.github/codeql` | directory | directory | container; inspect child rows |
| `.github/codeql/codeql-config.yml` | CI configuration | absent | .github/; scripts/check-release-workflow.rs |
| `.github/dependabot.yml` | CI configuration | different blob | .github/; scripts/check-release-workflow.rs |
| `.github/dependency-policy` | directory | absent | container; inspect child rows |
| `.github/dependency-policy/check.mjs` | CI configuration | absent | .github/; scripts/check-release-workflow.rs |
| `.github/dependency-policy/check.test.mjs` | CI configuration | absent | .github/; scripts/check-release-workflow.rs |
| `.github/dependency-policy/package-lock.json` | CI configuration | absent | .github/; scripts/check-release-workflow.rs |
| `.github/dependency-policy/package.json` | CI configuration | absent | .github/; scripts/check-release-workflow.rs |
| `.github/scripts` | directory | absent | container; inspect child rows |
| `.github/scripts/check-secrets.mjs` | CI configuration | absent | .github/; scripts/check-release-workflow.rs |
| `.github/scripts/check-secrets.test.mjs` | CI configuration | absent | .github/; scripts/check-release-workflow.rs |
| `.github/secretlint` | directory | absent | container; inspect child rows |
| `.github/secretlint/debug-adapter` | directory | absent | container; inspect child rows |
| `.github/secretlint/debug-adapter/index.mjs` | CI configuration | absent | .github/; scripts/check-release-workflow.rs |
| `.github/secretlint/debug-adapter/package.json` | CI configuration | absent | .github/; scripts/check-release-workflow.rs |
| `.github/secretlint/engine.mjs` | CI configuration | absent | .github/; scripts/check-release-workflow.rs |
| `.github/secretlint/package-lock.json` | CI configuration | absent | .github/; scripts/check-release-workflow.rs |
| `.github/secretlint/package.json` | CI configuration | absent | .github/; scripts/check-release-workflow.rs |
| `.github/workflows` | directory | directory | container; inspect child rows |
| `.github/workflows/dependency-audit.yml` | workflow | absent | .github/workflows/; see control matrix |
| `.github/workflows/desktop-release.yml` | workflow | absent | .github/workflows/; see control matrix |
| `.github/workflows/javascript-first-example.yml` | workflow | absent | .github/workflows/; see control matrix |
| `.github/workflows/javascript-first-gate.yml` | workflow | absent | .github/workflows/; see control matrix |
| `.github/workflows/links.yml` | workflow | different blob | .github/workflows/; see control matrix |
| `.github/workflows/release.yml` | workflow | different blob | .github/workflows/; see control matrix |
| `.github/workflows/rerun-infrastructure-failures.yml` | workflow | absent | .github/workflows/; see control matrix |
| `.github/workflows/security.yml` | workflow | different blob | .github/workflows/; see control matrix |
| `.github/workflows/workflows.yml` | workflow | different blob | .github/workflows/; see control matrix |
| `.github/zizmor.yml` | CI configuration | absent | .github/; scripts/check-release-workflow.rs |
| `.gitignore` | build/package configuration | different blob | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `.lycheeignore` | build/package configuration | different blob | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `.pre-commit-config.yaml` | build/package configuration | different blob | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `.python-version` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `.secretlintrc.json` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `AGENTS.md` | documentation/metadata | different blob | CONTRIBUTING.md; docs/; changelog.d/ |
| `CHANGELOG.md` | documentation/metadata | different blob | CONTRIBUTING.md; docs/; changelog.d/ |
| `CONTRIBUTING.md` | documentation/metadata | different blob | CONTRIBUTING.md; docs/; changelog.d/ |
| `Cargo.lock` | build/package configuration | different blob | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `Cargo.toml` | build/package configuration | different blob | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `LICENSE` | license | identical blob | retain pinned license with copied source |
| `README.md` | documentation/metadata | different blob | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d` | directory | directory | container; inspect child rows |
| `changelog.d/README.md` | documentation/metadata | different blob | CONTRIBUTING.md; docs/; changelog.d/ |
| `dev` | directory | directory | container; inspect child rows |
| `dev/log` | directory | directory | container; inspect child rows |
| `dev/log/issues` | directory | directory | container; inspect child rows |
| `dev/log/issues/247` | directory | absent | container; inspect child rows |
| `dev/log/issues/247/pulls` | directory | absent | container; inspect child rows |
| `dev/log/issues/247/pulls/248` | directory | absent | container; inspect child rows |
| `dev/log/issues/247/pulls/248/Cargo.lock.before.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/README.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/actionlint-image.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/actionlint-issue-upstream.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/actionlint-release.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/actionlint-upstream.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/active-runtime-scan.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/artifact-fix-upstream.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/artifact-upstream-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/artifact-upstream.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/artifact-upstream.json.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/audit-panic-upstream.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/audit-release.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/audit-upstream-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/baseline-metadata-error.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/batch-1-runs.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/branch-desktop-before.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/branch-failures.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/branch-runs-before.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/branch-security-run-before.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/buildkit-image.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/buildkit-release-image.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/buildkit-release.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/buildx-release.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/buildx-retry-pr.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/buildx-retry-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/buildx-upstream-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/buildx-upstream.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/cargo-audit.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/cargo-parent-requirements.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/codeql-macros-upstream.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/codeql-macros-upstream.json.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/codeql-msrv-upstream.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/codeql-releases.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/codeql-upstream-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/create-changelog-fragment-audit.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/create-github-release-audit.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/create-pr-action-ref.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/dependencies-after.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/dependencies-before.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/dependency-update-best-practices.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/dependency-versions.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence` | directory | absent | container; inspect child rows |
| `dev/log/issues/247/pulls/248/evidence/actionlint-queue-before.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence/audit-minimal-repro.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence/baseline-action-test.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence/baseline-script-tests.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence/batch-2-report-links.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence/batch-2-script-validation.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence/branch-desktop-43557817327.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence/branch-security-43557817309.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence/candidate-lints-audits.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence/candidate-validation.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence/cargo-audit-before.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence/links-43562957275.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence/main-pipeline-43556886816.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence/main-security-43556886733.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence/npm-full-validation.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence/pipeline-43562957241.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence/policy-regression-before.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence/python-full-validation.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence/release-sync-tests.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence/rust-full-validation.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence/script-tests.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence/standalone-after.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence/standalone-before.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/evidence/workflow-lints.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/example-cargo-audit.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/getrandom-changelog.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/hooks-release.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/install-action-ref.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/issue-comments-final.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/issue-comments.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/issue.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/lychee-release.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/lychee-upstream.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/lychee-upstream.json.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/main-pipeline.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/main-security.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/npm-check-updates-release.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/npm-major-migration.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/npm-release.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/pages-bundle-evidence.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/pages-upstream.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/pages-upstream.json.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/plan.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/policy-audit.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/pr-body.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/pr-conversation-final.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/pr-initial.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/pr-review-comments-final.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/pr-review-comments.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/pr-reviews-final.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/pr-reviews.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/python-audit.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/python-releases.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/recent-merged-prs.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/registry-latest.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/research.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/runtime-and-images.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/rust-image.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/rust-toolchain-head.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/secretlint-audit.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/sub-issues.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/toml-changelog.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/upstream-reports` | directory | absent | container; inspect child rows |
| `dev/log/issues/247/pulls/248/upstream-reports/actionlint.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/upstream-reports/artifact.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/upstream-reports/audit.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/upstream-reports/buildx.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/upstream-reports/codeql.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/upstream-reports/lychee.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/upstream-reports/pages.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/upstream-reports/posted.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/upstream-reports/reports.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/ureq-changelog.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/ureq-migration.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/ureq-upstream-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/verification.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/version-and-commit-audit.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/247/pulls/248/zizmor.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs` | directory | directory | container; inspect child rows |
| `docs/case-studies` | directory | directory | container; inspect child rows |
| `docs/case-studies/issue-11` | directory | directory | container; inspect child rows |
| `docs/case-studies/issue-11/README.md` | historical evidence | identical blob | retain ancestry; not active CI |
| `docs/case-studies/issue-11/analysis-crates-io.md` | historical evidence | identical blob | retain ancestry; not active CI |
| `docs/case-studies/issue-11/analysis-set-output.md` | historical evidence | identical blob | retain ancestry; not active CI |
| `docs/case-studies/issue-11/analysis-workflow-dispatch.md` | historical evidence | identical blob | retain ancestry; not active CI |
| `docs/case-studies/issue-11/online-research.md` | historical evidence | identical blob | retain ancestry; not active CI |
| `docs/case-studies/issue-17` | directory | directory | container; inspect child rows |
| `docs/case-studies/issue-17/README.md` | historical evidence | identical blob | retain ancestry; not active CI |
| `docs/case-studies/issue-19` | directory | directory | container; inspect child rows |
| `docs/case-studies/issue-19/README.md` | historical evidence | identical blob | retain ancestry; not active CI |
| `docs/case-studies/issue-19/ci-logs` | directory | directory | container; inspect child rows |
| `docs/case-studies/issue-19/ci-logs/ci-run-20885464993.log.gz` | historical evidence | identical blob | retain ancestry; not active CI |
| `docs/case-studies/issue-19/pr-114-data` | directory | directory | container; inspect child rows |
| `docs/case-studies/issue-19/pr-114-data/issue-113-details.txt` | historical evidence | identical blob | retain ancestry; not active CI |
| `docs/case-studies/issue-19/pr-114-data/pr-commits.json` | historical evidence | identical blob | retain ancestry; not active CI |
| `docs/case-studies/issue-19/pr-114-data/pr-conversation-comments.json` | historical evidence | identical blob | retain ancestry; not active CI |
| `docs/case-studies/issue-19/pr-114-data/pr-details.json` | historical evidence | identical blob | retain ancestry; not active CI |
| `docs/case-studies/issue-19/pr-114-data/pr-diff.patch` | historical evidence | identical blob | retain ancestry; not active CI |
| `docs/case-studies/issue-19/pr-114-data/pr-review-comments.json` | historical evidence | identical blob | retain ancestry; not active CI |
| `docs/case-studies/issue-19/pr-114-data/pr-reviews.json` | historical evidence | identical blob | retain ancestry; not active CI |
| `docs/case-studies/issue-19/pr-114-data/solution-draft-log-1.txt.gz` | historical evidence | identical blob | retain ancestry; not active CI |
| `docs/case-studies/issue-19/pr-114-data/solution-draft-log-2.txt.gz` | historical evidence | identical blob | retain ancestry; not active CI |
| `docs/case-studies/issue-21` | directory | directory | container; inspect child rows |
| `docs/case-studies/issue-21/README.md` | historical evidence | identical blob | retain ancestry; not active CI |
| `docs/case-studies/issue-21/browser-commander-issue-27.md` | historical evidence | identical blob | retain ancestry; not active CI |
| `docs/case-studies/issue-21/browser-commander-issue-29.md` | historical evidence | identical blob | retain ancestry; not active CI |
| `docs/case-studies/issue-21/browser-commander-issue-31.md` | historical evidence | identical blob | retain ancestry; not active CI |
| `docs/case-studies/issue-21/browser-commander-issue-33.md` | historical evidence | identical blob | retain ancestry; not active CI |
| `docs/case-studies/issue-21/browser-commander-rust.yml` | historical evidence | identical blob | retain ancestry; not active CI |
| `docs/case-studies/issue-232` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-232/analysis.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-25` | directory | directory | container; inspect child rows |
| `docs/case-studies/issue-25/README.md` | historical evidence | different blob | retain ancestry; not active CI |
| `docs/case-studies/issue-29` | directory | directory | container; inspect child rows |
| `docs/case-studies/issue-29/README.md` | historical evidence | different blob | retain ancestry; not active CI |
| `docs/case-studies/issue-32` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-32/README.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-34` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-34/README.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-38/README.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/raw-data` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-38/raw-data/downstream-meta-after-run-24985948212.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/raw-data/downstream-meta-after-run-24985948212.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/raw-data/downstream-meta-before-run-24983875003.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/raw-data/downstream-meta-before-run-24983875003.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/raw-data/downstream-meta-ontology-issue-3.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/raw-data/downstream-meta-ontology-pr-4.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/raw-data/issue-38-comments.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/raw-data/issue-38.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/raw-data/js-template-issue-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/raw-data/main-run-24465255225.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/raw-data/main-run-24465255225.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/raw-data/main-runs.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/raw-data/pr-39-conversation-comments.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/raw-data/pr-39-review-comments.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/raw-data/pr-39-reviews.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/raw-data/pr-39.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/raw-data/pr-branch-runs.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/raw-data/pr-run-25212295127.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/raw-data/pr-run-25212295127.log.gz` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/raw-data/rust-template-issue-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/template-data` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-38/template-data/js-template-ci-tree.txt` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/template-data/js-template-links.yml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/template-data/js-template-release.yml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/template-data/rust-template-ci-tree.txt` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/template-data/rust-template-release-after.yml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-38/template-data/rust-template-release-before.yml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-52` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-52/README.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-52/raw-data` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-52/raw-data/issue-52-comments.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-52/raw-data/issue-52.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-52/raw-data/js-issue-62.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-52/raw-data/vk-bot-desktop-issue-51.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-52/raw-data/vk-bot-desktop-pr-52.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-69` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-69/README.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/ci-cd` | directory | directory | container; inspect child rows |
| `docs/ci-cd/troubleshooting.md` | documentation/metadata | different blob | CONTRIBUTING.md; docs/; changelog.d/ |
| `docs/download` | directory | absent | container; inspect child rows |
| `docs/download/index.html` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `docs/issue-188-analysis.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `docs/issue-194-analysis.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `docs/issue-196-plan.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `docs/issue-215-analysis.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `docs/issue-224-plan.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `docs/issue-228-analysis.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `docs/issue-237.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `docs/issue-239-plan.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `docs/javascript-first.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `docs/screenshots` | directory | directory | container; inspect child rows |
| `docs/screenshots/desktop-download-page.png` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `examples` | directory | directory | container; inspect child rows |
| `examples/basic_usage.rs` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `examples/javascript-first` | directory | absent | container; inspect child rows |
| `examples/javascript-first/.dockerignore` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `examples/javascript-first/Cargo.lock` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `examples/javascript-first/Cargo.toml` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `examples/javascript-first/Dockerfile` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `examples/javascript-first/check-parity.mjs` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `examples/javascript-first/fixtures.json` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `examples/javascript-first/generate.mjs` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `examples/javascript-first/ir.json` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `examples/javascript-first/native.mjs` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `examples/javascript-first/native.test.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `examples/javascript-first/package.json` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `examples/javascript-first/parity.json` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `examples/javascript-first/src` | directory | absent | container; inspect child rows |
| `examples/javascript-first/src/lib.rs` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `experiments` | directory | directory | container; inspect child rows |
| `experiments/issue-139-multi-language-detect-code-changes.sh` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-188-regressions.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-190-rename-regressions.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-192-release-io-regressions.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-193-zizmor-inputs.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-196-fresh-merge.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-196-workflows.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-215-regressions.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-218-registry-regressions.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-223-artifact-tests.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-223-deprecated-extractor.cjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-224-native.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-224-regressions.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-226-regressions.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-228-git-regressions.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-230-concurrency.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-231-release-sync.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-247-buildx.test.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-247-invalid-lock.txt` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-247-inventory.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-247-regressions.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-247-report.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-252-workflows.test.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-266-regressions.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/test-changelog-parsing.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/test-crates-io-check.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/test-detect-code-changes.sh` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/test-issue141-manifest-printf-quoting.sh` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/test-issue143-throttled-crates-io-probe.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/test-issue69-buildx-mirror-fallback.sh` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/test-version-check-dependencies.sh` | regression/experiment | identical blob | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/test-version-check.sh` | regression/experiment | identical blob | rust/tests/; js/tests/; experiments/; language-specific cases |
| `lychee.toml` | build/package configuration | identical blob | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `requirements-dev.in` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `requirements-dev.txt` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `rust-toolchain.toml` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `scripts` | directory | directory | container; inspect child rows |
| `scripts/bump-version.rs` | release helper | different blob | scripts/*release*; metadata-only writer; provenance |
| `scripts/changelog-files.rs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/check-cargo-lock.rs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check-cargo-warnings.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check-changelog-fragment.rs` | release helper | different blob | scripts/*release*; metadata-only writer; provenance |
| `scripts/check-codeql-results.mjs` | CI helper/fixture | different blob | scripts/; see control matrix and regression inventory |
| `scripts/check-codeql-results.test.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check-crate-size.rs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check-dependency-graph.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check-file-size.rs` | CI helper/fixture | different blob | scripts/; see control matrix and regression inventory |
| `scripts/check-pipeline-status.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check-release-needed.rs` | release helper | different blob | scripts/*release*; metadata-only writer; provenance |
| `scripts/check-required-docs.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check-version-modification.rs` | release helper | different blob | scripts/*release*; metadata-only writer; provenance |
| `scripts/check-web-archive.mjs` | CI helper/fixture | different blob | scripts/; see control matrix and regression inventory |
| `scripts/check-web-archive.test.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check-workflow-tools.rs` | CI helper/fixture | different blob | scripts/; see control matrix and regression inventory |
| `scripts/collect-changelog.rs` | release helper | different blob | scripts/*release*; metadata-only writer; provenance |
| `scripts/crates-publish-preflight.mjs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/crates-publish-preflight.test.mjs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/create-changelog-fragment.rs` | release helper | different blob | scripts/*release*; metadata-only writer; provenance |
| `scripts/create-github-release.rs` | release helper | different blob | scripts/*release*; metadata-only writer; provenance |
| `scripts/desktop-release-resolve.sh` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/detect-code-changes.rs` | CI helper/fixture | different blob | scripts/; see control matrix and regression inventory |
| `scripts/detect-javascript.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/detect-javascript.test.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/extract-artifacts.py` | CI helper/fixture | different blob | scripts/; see control matrix and regression inventory |
| `scripts/fixtures` | directory | absent | container; inspect child rows |
| `scripts/fixtures/lychee-report.md` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/get-bump-type.rs` | CI helper/fixture | different blob | scripts/; see control matrix and regression inventory |
| `scripts/get-version.rs` | release helper | different blob | scripts/*release*; metadata-only writer; provenance |
| `scripts/git-config.rs` | CI helper/fixture | identical blob | scripts/; see control matrix and regression inventory |
| `scripts/github-output.rs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/github_cli_retry.py` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/install-rust-script.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/issue-237.test.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/javascript-first-auto.test.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/javascript-first-provenance.test.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/javascript-first.test.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/package-desktop.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/preflight-credentials.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/prepare-audit-source.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/publish-crate.rs` | release helper | different blob | scripts/*release*; metadata-only writer; provenance |
| `scripts/read-job-cancel-in-progress.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/recheck-broken-links.mjs` | CI helper/fixture | different blob | scripts/; see control matrix and regression inventory |
| `scripts/recheck-broken-links.test.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/registry.rs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/release-content.rs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/release-index.rs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/release-naming.rs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/run-javascript-first-auto.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/run-javascript-first.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/run-with-budget-warning.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/rust-paths.rs` | CI helper/fixture | different blob | scripts/; see control matrix and regression inventory |
| `scripts/simulate-fresh-merge.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/smoke-test-published-crate.rs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/test-scripts.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/unacquired-jobs.py` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/verify-javascript-provenance.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/version-and-commit.rs` | release helper | different blob | scripts/*release*; metadata-only writer; provenance |
| `scripts/version-and-commit` | directory | absent | container; inspect child rows |
| `scripts/version-and-commit/crates-io.rs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/version-and-commit/source-guard.rs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/version-and-commit/tests.rs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/wait-for-crate.rs` | CI helper/fixture | different blob | scripts/; see control matrix and regression inventory |
| `src` | directory | absent | container; inspect child rows |
| `src/lib.rs` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `src/main.rs` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `src/sum.rs` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `tests` | directory | absent | container; inspect child rows |
| `tests/integration` | directory | absent | container; inspect child rows |
| `tests/integration/mod.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/integration/sum.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit` | directory | absent | container; inspect child rows |
| `tests/unit/ci-cd` | directory | absent | container; inspect child rows |
| `tests/unit/ci-cd/changelog_parsing.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/desktop_release_resolve.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/issue_119.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/issue_127.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/issue_135.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/issue_141.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/issue_143.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/issue_147.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/issue_149.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/issue_150.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/issue_156.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/issue_157.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/issue_160.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/issue_161.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/issue_163.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/issue_168.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/issue_171.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/issue_172.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/issue_188.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/issue_193.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/mod.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/release_naming_tests.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/version_and_commit_behind_check.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/version_and_commit_tag_order.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/workflow_desktop_release.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/workflow_release.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/workflow_release_gates.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/workflow_security.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/ci-cd/workspace_manifest_resolution.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/mod.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/unit/sum.rs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
