# PYTHON template: complete tree comparison

Pinned source: [link-foundation/python-ai-driven-development-pipeline-template@d29dfc08c1fe](https://github.com/link-foundation/python-ai-driven-development-pipeline-template/tree/d29dfc08c1fe1ca42e6adc52937089d3912fb8c9).

All 381 recursive tree entries are listed. The source closure retains 350 text blobs; 0 binary and 0 nonregular entries are identified in its index.

This is a full path, blob and role comparison, not a claim that peer applications execute in Router. “Different” compares immutable Git blob identity to the current Router file at the same path. Family mappings describe applicability; the audit report records behavior reviewed and adoption decisions.

| Pinned path | Role | Same path in Router | Router equivalent / decision |
| --- | --- | --- | --- |
| `.gitattributes` | build/package configuration | different blob | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `.github` | directory | directory | container; inspect child rows |
| `.github/actionlint.yaml` | CI configuration | absent | .github/; scripts/check-release-workflow.rs |
| `.github/actions` | directory | directory | container; inspect child rows |
| `.github/actions/artifact` | directory | absent | container; inspect child rows |
| `.github/actions/artifact/action.yml` | local action | absent | .github/actions/download-artifact; artifact contract |
| `.github/actions/artifact/dist` | directory | absent | container; inspect child rows |
| `.github/actions/artifact/dist/835.index.mjs` | local action | absent | .github/actions/download-artifact; artifact contract |
| `.github/actions/artifact/dist/extract.py` | local action | absent | .github/actions/download-artifact; artifact contract |
| `.github/actions/artifact/dist/index.mjs` | local action | absent | .github/actions/download-artifact; artifact contract |
| `.github/actions/artifact/dist/licenses.txt` | local action | absent | .github/actions/download-artifact; artifact contract |
| `.github/actions/artifact/extract.py` | local action | absent | .github/actions/download-artifact; artifact contract |
| `.github/actions/artifact/files.mjs` | local action | absent | .github/actions/download-artifact; artifact contract |
| `.github/actions/artifact/index.mjs` | local action | absent | .github/actions/download-artifact; artifact contract |
| `.github/actions/artifact/package-lock.json` | local action | absent | .github/actions/download-artifact; artifact contract |
| `.github/actions/artifact/package.json` | local action | absent | .github/actions/download-artifact; artifact contract |
| `.github/actions/artifact/transport.mjs` | local action | absent | .github/actions/download-artifact; artifact contract |
| `.github/actions/deploy-pages` | directory | absent | container; inspect child rows |
| `.github/actions/deploy-pages/action.yml` | local action | absent | .github/actions/download-artifact; artifact contract |
| `.github/actions/deploy-pages/deploy.mjs` | local action | absent | .github/actions/download-artifact; artifact contract |
| `.github/actions/deploy-pages/index.mjs` | local action | absent | .github/actions/download-artifact; artifact contract |
| `.github/codeql` | directory | directory | container; inspect child rows |
| `.github/codeql/codeql-config.yml` | CI configuration | absent | .github/; scripts/check-release-workflow.rs |
| `.github/dependabot.yml` | CI configuration | different blob | .github/; scripts/check-release-workflow.rs |
| `.github/workflows` | directory | directory | container; inspect child rows |
| `.github/workflows/dependabot-health.yml` | workflow | different blob | .github/workflows/; see control matrix |
| `.github/workflows/dependency-audit.yml` | workflow | absent | .github/workflows/; see control matrix |
| `.github/workflows/docs.yml` | workflow | absent | .github/workflows/; see control matrix |
| `.github/workflows/links.yml` | workflow | different blob | .github/workflows/; see control matrix |
| `.github/workflows/release.yml` | workflow | different blob | .github/workflows/; see control matrix |
| `.github/workflows/rerun-unacquired.yml` | workflow | absent | .github/workflows/; see control matrix |
| `.github/workflows/security.yml` | workflow | different blob | .github/workflows/; see control matrix |
| `.github/workflows/workflows.yml` | workflow | different blob | .github/workflows/; see control matrix |
| `.github/zizmor.yml` | CI configuration | absent | .github/; scripts/check-release-workflow.rs |
| `.gitignore` | build/package configuration | different blob | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `.lycheeignore` | build/package configuration | different blob | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `.nvmrc` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `.pre-commit-config.yaml` | build/package configuration | different blob | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `.python-version` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `.ruff.toml` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `.secretlintrc.json` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `CHANGELOG.md` | documentation/metadata | different blob | CONTRIBUTING.md; docs/; changelog.d/ |
| `CONTRIBUTING.md` | documentation/metadata | different blob | CONTRIBUTING.md; docs/; changelog.d/ |
| `LICENSE` | license | identical blob | retain pinned license with copied source |
| `README.md` | documentation/metadata | different blob | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d` | directory | directory | container; inspect child rows |
| `changelog.d/142-ci-reliability.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20251218_133759_drakonard_issue_1_3b50e2f12be6.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260509_204000_issue_6_release_metadata.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260515_000000_issue_8_docs_pages.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260529_222900_issue_9_preview_regeneration.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260604_170000_issue_16_release_notes_limit.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260609_000000_issue_18_manual_release_skip.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260614_000000_issue_20_published_package_smoke_test.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260614_issue_21_python_monorepo_releases.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260628_issue_24_file_size_warnings.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260703_issue_26_docs_pages_opt_in.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260703_issue_27_codecov_token_gate.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260703_issue_28_git_default_branch_env.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260722_issue_32_node24_actions.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260722_issue_33_release_permissions.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260722_issue_34_codecov_v7_input.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260722_issue_35_ci_release_guards.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260727_issue_40_change_detection.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260801_issue_42_workflow_hardening.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260802_issue_44_mypy_python_39.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260802_issue_45_changelog_check.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260809_issue_48_security_scanning.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260809_issue_49_broken_links.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260809_issue_50_pipeline_timeout_status.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260812_issue_54_archived_broken_links.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260812_issue_55_multi_arch_docker.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260816_issue_58_dependency_audit.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260820_issue_60_step_execution_budgets.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260828_issue_62_workflow_lint.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260903_issue_64_workflow_audit.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260909_issue_66_pipeline_hardening.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260915_issue_83_pipeline_false_negatives.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20260927_issue_85_86_release_changelog_artifact.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20261005_issue_91_ci_links.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20261007_issue_100_fragment_replacements.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20261007_issue_93_changelog_validation.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20261007_issue_98_ci_release_recovery.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20261010_issue_102_zizmor_reproduction.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20261024_pipeline_safeguards.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20261029_issue_126_ci_evidence.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20261101_issue_128_archiver_glob.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20261102_issue_133_ci_reliability.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20261106_issue_136_release_integrity.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20261106_issue_137_sarif_notifications.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20261113_issue_147_ci_gates.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20261114_issue_149_dependabot_health.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20261114_issue_151_dependencies.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20261120_issue_161_pipeline_reliability.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20261121_issue_163_pages_artifact_retry.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20261121_issue_165_scriv_fragment_selection.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20261121_issue_166_javascript_change_detection.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/20261202_issue_183_ci_and_link_reliability.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/README.md` | documentation/metadata | different blob | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/fragment_template.md.j2` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `dev` | directory | directory | container; inspect child rows |
| `dev/log` | directory | directory | container; inspect child rows |
| `dev/log/issues` | directory | directory | container; inspect child rows |
| `dev/log/issues/138` | directory | absent | container; inspect child rows |
| `dev/log/issues/138/pulls` | directory | absent | container; inspect child rows |
| `dev/log/issues/138/pulls/139` | directory | absent | container; inspect child rows |
| `dev/log/issues/138/pulls/139/sessions` | directory | absent | container; inspect child rows |
| `dev/log/issues/138/pulls/139/sessions/01a1af75-ad8e-7230-a043-d5bf39a4d8c7` | directory | absent | container; inspect child rows |
| `dev/log/issues/138/pulls/139/sessions/01a1af75-ad8e-7230-a043-d5bf39a4d8c7/metadata.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/138/pulls/139/sessions/01a1af75-ad8e-7230-a043-d5bf39a4d8c7/solve.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151` | directory | absent | container; inspect child rows |
| `dev/log/issues/151/pulls` | directory | absent | container; inspect child rows |
| `dev/log/issues/151/pulls/152` | directory | absent | container; inspect child rows |
| `dev/log/issues/151/pulls/152/DEPENDENCIES-AUTOMATION.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/DEPENDENCIES-NPM.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/DEPENDENCIES-PYTHON.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/PLAN.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/RESEARCH.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/UPSTREAM-ARTIFACT.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/UPSTREAM-SCRIV.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/UPSTREAM-SPHINX.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/VALIDATION.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/actionlint-docker-1.7.12.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/actionlint-docker-latest.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/actionlint-final.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/actionlint-ubuntu-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/archiver-8-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/artifact-network-repro.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/artifact-report-url.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/branch-runs-after-push.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/branch-runs-current.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/branch-runs-initial.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/checkout-action-runtime.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/ci-implementation.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/ci-progress.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/ci-workflows-43579252326.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/codeql-action-releases.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/conversation-final.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/dependabot-alerts.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/dependency-update-best-practices.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/docs-build.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/file-size-final.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/file-size.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/hooks-migration.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/implementation-review.diff` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/issue-comments-final.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/issue-final.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/issue.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/main-pipeline-43575817822.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/main-runs-initial.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/mypy-final.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/mypy-migration.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/myst-migration.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/node-releases.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/node-tests-final.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/nonlatest.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/npm-12-migration.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/npm-audit-final.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/npm-audit.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/npm-build-final.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/npm-ci-final.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/pages-retry-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/pip-audit.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/pr-135.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/pr-150.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/pr-initial.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/pr-progress.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/pre-commit-final.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/pre-commit-verified.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/pytest-asyncio-migration.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/pytest-cov-migration.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/pytest-migration.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/pytest-verified.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/python-build.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/python-tags.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/recent-prs.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/registry-final.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/registry-initial.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/review-comments-final.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/review-comments.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/reviews-final.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/reviews.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/ruff-verified.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/runner-node-runtimes.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/scriv-conflict.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/scriv-markdown-conflict.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/scriv-report-url.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/scriv-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/secretlint-evidence.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/secretlint-final.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/secretlint-update-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/setup-node-action.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/shellcheck-release.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/sphinx-after.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/sphinx-before.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/sphinx-napoleon-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/sphinx-report-url.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/sub-issues-final.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/sub-issues.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/toolchain-occurrences.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/toolkit-related-issues.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/twine-check.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/twine-migration.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/ubuntu-2604.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-actionlint-654.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-actionlint-657.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-actionlint-682.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-actionlint-711.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-archiver-2483.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-archiver-all-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-archiver-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-artifact-2575.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-artifact-download.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-artifact-finalize-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-artifact-manifest.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-artifact-network-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-artifact-networkerror-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-artifact-reset-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-artifact-retry-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-buffer-2003-comments.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-buffer-2003.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-buffer-constructor-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-buffer-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-glob-2564.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-glob-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-lychee-2297.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-pages-434.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-pages-454.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-pages-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-toolkit-retry-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-unzip-all-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-unzip-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/upstream-zizmor-bootstrap-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/version-occurrences.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/workaround-inventory.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/zizmor-action.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/151/pulls/152/zizmor-verified.log` | historical evidence | absent | retain ancestry; not active CI |
| `docs` | directory | directory | container; inspect child rows |
| `docs/api.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `docs/ci-evidence.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `docs/conf.py` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `docs/index.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `docs/preview-regeneration.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `docs/requirements.txt` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `docs/sphinx_compat.py` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `examples` | directory | directory | container; inspect child rows |
| `examples/basic_usage.py` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `experiments` | directory | directory | container; inspect child rows |
| `experiments/archiver_glob_probe.cjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/check_issue_149_upstream.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/create_codeql_diff_fixture.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/find_files_differential.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-138` | directory | absent | container; inspect child rows |
| `experiments/issue-138/PLAN.md` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-138/VERIFICATION.md` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-138/original-reproduction.log` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-138/reproduce_original.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-138/verify_uv_lock.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-142` | directory | absent | container; inspect child rows |
| `experiments/issue-142/PLAN.md` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-142/VERIFICATION.md` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-142/reproduce_concurrency.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-147` | directory | absent | container; inspect child rows |
| `experiments/issue-147/PLAN.md` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-147/VERIFICATION.md` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-147/reproduce_original.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-147/reproduction.txt` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-151` | directory | absent | container; inspect child rows |
| `experiments/issue-151/final_inventory.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-151/inventory.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-151/render_inventory.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-151/reproduce_artifact_network_retry.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-151/reproduce_sphinx_options.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-151/update_manifests.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-183` | directory | absent | container; inspect child rows |
| `experiments/issue-183/README.md` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-183/reproduce_link_and_cli_failures.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue_126_plan.md` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue_149_plan.md` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue_149_verification.md` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue_98_analysis.md` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/reproduce_actionlint_queue.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/reproduce_artifact_buffer.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/reproduce_partial_release.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/reproduce_zizmor_scope.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `lychee.toml` | build/package configuration | different blob | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `pyproject.toml` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `scripts` | directory | directory | container; inspect child rows |
| `scripts/audit-npm-locks.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/audit_dependencies.py` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/bump_version.py` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/check-dependency-graph.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check-deprecated-packages.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check-links.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check-pipeline-status.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check-required-docs.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check_codeql_results.py` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check_dependabot_health.py` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check_dist_size.py` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check_file_size.py` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check_release.py` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/check_web_archive.py` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check_zizmor_compatibility.py` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/create_github_release.py` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/create_manual_changeset.py` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/detect_code_changes.py` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/format_release_notes.py` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/github_cli.py` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/install-lychee.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/install-python-dependencies.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/lychee_report.py` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/preflight-credentials.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/publish_to_pypi.py` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/read-job-cancel-in-progress.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/read_manifest.py` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/recheck_broken_links.py` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/release_naming.py` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/rerun_unacquired.py` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/run-with-budget-warning.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/simulate-fresh-merge.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/smoke_test_published_package.py` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/validate_changeset.py` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/version_and_commit.py` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `src` | directory | absent | container; inspect child rows |
| `src/my_package` | directory | absent | container; inspect child rows |
| `src/my_package/__init__.py` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `src/my_package/py.typed` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `tests` | directory | absent | container; inspect child rows |
| `tests/__init__.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/artifact.test.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/check-deprecated-packages.test.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/deploy-pages.test.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_audit_dependencies.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_audit_npm_locks.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_check_codeql_results.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_check_dependency_graph.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_check_dist_size.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_check_file_size.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_check_pipeline_status.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_check_release.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_check_required_docs.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_check_web_archive.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_create_github_release.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_create_manual_changeset.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_dependabot_health.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_dependabot_updates.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_detect_code_changes.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_extract_artifact.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_format_release_notes.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_github_cli.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_issue_118_workflows.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_issue_126_workflows.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_issue_133_workflows.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_issue_140_concurrency.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_issue_147_workflows.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_issue_183_workflows.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_issue_91.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_issue_98.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_lychee_install_and_scan.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_my_package.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_preflight_credentials.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_preview_regeneration_docs.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_project_metadata.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_read_manifest.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_recheck_broken_links.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_release_badges.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_release_integrity.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_release_workflow.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_rerun_unacquired.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_run_with_budget_warning.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_simulate_fresh_merge.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_smoke_test_published_package.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_sphinx_compat.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_validate_changeset.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_version_and_commit.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_workflow_budgets.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_workflows.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/test_zizmor_compatibility.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/workflow_budgets.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/workflow_helpers.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `uv.lock` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
