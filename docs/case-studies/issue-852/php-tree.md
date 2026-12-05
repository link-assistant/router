# PHP template: complete tree comparison

Pinned source: [link-foundation/php-ai-driven-development-pipeline-template@e5c17d52cc81](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/tree/e5c17d52cc81f894e28bc5264fde570935b30aa1).

All 691 recursive tree entries are listed. The source closure retains 607 text blobs; 5 binary and 0 nonregular entries are identified in its index.

This is a full path, blob and role comparison, not a claim that peer applications execute in Router. “Different” compares immutable Git blob identity to the current Router file at the same path. Family mappings describe applicability; the audit report records behavior reviewed and adoption decisions.

| Pinned path | Role | Same path in Router | Router equivalent / decision |
| --- | --- | --- | --- |
| `.github` | directory | directory | container; inspect child rows |
| `.github/actionlint.yaml` | CI configuration | absent | .github/; scripts/check-release-workflow.rs |
| `.github/dependabot.yml` | CI configuration | different blob | .github/; scripts/check-release-workflow.rs |
| `.github/workflows` | directory | directory | container; inspect child rows |
| `.github/workflows/dependency-audit.yml` | workflow | absent | .github/workflows/; see control matrix |
| `.github/workflows/docs.yml` | workflow | absent | .github/workflows/; see control matrix |
| `.github/workflows/links.yml` | workflow | different blob | .github/workflows/; see control matrix |
| `.github/workflows/release.yml` | workflow | different blob | .github/workflows/; see control matrix |
| `.github/workflows/security.yml` | workflow | different blob | .github/workflows/; see control matrix |
| `.github/workflows/templates.yml` | workflow | absent | .github/workflows/; see control matrix |
| `.github/workflows/workflows.yml` | workflow | different blob | .github/workflows/; see control matrix |
| `.github/zizmor.yml` | CI configuration | absent | .github/; scripts/check-release-workflow.rs |
| `.gitignore` | build/package configuration | different blob | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `.lycheeignore` | build/package configuration | different blob | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `.php-cs-fixer.dist.php` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `CHANGELOG.md` | documentation/metadata | different blob | CONTRIBUTING.md; docs/; changelog.d/ |
| `CONTRIBUTING.md` | documentation/metadata | different blob | CONTRIBUTING.md; docs/; changelog.d/ |
| `LICENSE` | license | identical blob | retain pinned license with copied source |
| `README.md` | documentation/metadata | different blob | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d` | directory | directory | container; inspect child rows |
| `changelog.d/README.md` | documentation/metadata | different blob | CONTRIBUTING.md; docs/; changelog.d/ |
| `changelog.d/fragment_template.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `composer.json` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `composer.lock` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `dev` | directory | directory | container; inspect child rows |
| `dev/log` | directory | directory | container; inspect child rows |
| `dev/log/issues` | directory | directory | container; inspect child rows |
| `dev/log/issues/23` | directory | absent | container; inspect child rows |
| `dev/log/issues/23/pulls` | directory | absent | container; inspect child rows |
| `dev/log/issues/23/pulls/24` | directory | absent | container; inspect child rows |
| `dev/log/issues/23/pulls/24/DEPENDENCIES.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/MIGRATIONS.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/Microsoft.Testing.Extensions.HangDump.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/PLAN.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/README.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/REQUIREMENTS.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/SELF-REVIEW.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/TRANSITIVES.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/UPSTREAM.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/actionlint-final.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/actionlint-templates-final.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/actionlint-templates-full.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/actionlint-templates.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/baseline-regression.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/cargo-audit-assets.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/cargo-audit.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/cargo-audit.raw.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/cargo-audit.stderr` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/cargo-lock.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/cargo-metadata.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/cargo-pipeline-audit.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/cargo-pipeline-audit.raw.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/cargo-root-final-update.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/changesets-3-release.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/changesets-report.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/ci-logs` | directory | absent | container; inspect child rows |
| `dev/log/issues/23/pulls/24/ci-logs/baseline-docs-41539790049.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/ci-logs/baseline-pipeline-43509261699.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/ci-logs/latest-errors.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/ci-logs/links-43525482784.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/ci-logs/nuget-43525474448.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/ci-logs/pipeline-43526953740.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/ci-logs/templates-43518724848.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/ci-logs/templates-43520483706.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/ci-logs/templates-43521662995.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/ci-logs/workflows-43518724629.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/ci-logs/workflows-43520483543.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/ci-reviewed-pipeline-jobs.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/ci-runs-latest.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/ci-runs-php.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/ci-runs-reviewed.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/ci-runs-templates.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/ci-runs-verification.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/ci-stale-pipeline-jobs.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/click-pypi.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/commits.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/composer-audit.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/composer-baseline.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/composer-outdated.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/composer-tree-before.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/composer-update.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/composer-versions.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/coverlet-doc-paths.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/coverlet-mtp-guide.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/coverlet.MTP.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/csharp-scripts-test.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/csharp-source-tree.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/default-branch-fetch.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/deno-audit-review.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/deno-audit.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/deno-lock-update.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/deno-update.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/dependency-update-best-practices.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/diff-numstat.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/dotnet-audit.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/dotnet-build.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/dotnet-docs.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/dotnet-format.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/dotnet-install.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/dotnet-pack.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/dotnet-releases.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/dotnet-restore.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/dotnet-root-restore.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/dotnet-shutdown.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/dotnet-test-help.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/dotnet-test.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/dotnet-tools.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/dotnet11-compatibility.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/final-workflow-format.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/forge-8-release.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/forge-releases.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/installer-report.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/issue-comments-final.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/issue-comments.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/issue-final.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/issue.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/java-24-latest.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/java-27-latest.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/java-releases.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/js-bun-review.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/js-bun-test.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/js-check-review.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/js-check.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/js-deno-review.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/js-deno-test.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/js-desktop-package.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/js-duplication-json.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/js-duplication.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/js-final-format.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/js-format-tests.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/js-format.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/js-lint-fix.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/js-lint-review.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/js-lint.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/js-mobile-sync.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/js-pack.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/js-screenshots.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/js-source-tree.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/js-test-review.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/js-test.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/js-web-build.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/js-workflow-format.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/jscpd-help.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/jscpd-options.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/mirrors-mypy-tag.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/mtp-report.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/mtp-telemetry-client.cs` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/mtp-telemetry-factory.cs` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/mtp-telemetry-paths.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/mypy-2-release.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/node-install.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/node-releases.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-app-audit-before.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-app-audit-fix.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-app-audit.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-app-final-install.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-app-install.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-app-outdated-all.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-audit-review.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-audit.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-core-install.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-deprecated-tree-current.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-deprecated-tree.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-final-lock.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-final-update.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-install-final.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-install-restored.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-install.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-native-build.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-outdated-all.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-script-approval.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-scripts.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-secretlint-install.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-stylistic-install.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-tool-update.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/npm-yaml-install.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/php-check.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/php-format.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/php-policy-review.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/php-preflight-check.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/php-releases.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/phpstan-migration.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/phpunit-migration.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/phpunit-upgrade.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/pins-before.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/playwright-install.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/policy-regression-fixed.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/pr-22.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/pr-comments-final.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/pr-comments.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/pr-current.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/pr-review-comments-final.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/pr-review-comments.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/pr-reviews-final.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/pr-reviews.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/preflight-git-probe.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/preflight-regression-before.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/push-checks.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/push-current-guides.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/push-final-verification.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/push-reproductions.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/push-reviewed-fixes.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/push-template-verification.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/push.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/python-audit.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/python-build.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/python-docs.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/python-final.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/python-install.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/python-mypy.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/python-package-install.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/python-resolve.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/python-ruff-final.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/python-ruff-fix.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/python-ruff-messages.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/python-ruff-remaining.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/python-ruff.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/python-sync.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/python-test.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/recent-prs.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/registry-extra.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/registry-restored.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/registry.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/report-changesets-url.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/report-installer-url.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/report-mtp-url.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/report-winstaller-url.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/research-extra.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/research-restored.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/research.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/restore-sources.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/restored-sources.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/review-regressions.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/ruff-settings.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/runner-images.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/rust-clippy.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/rust-fmt.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/rust-install.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/rust-package-list.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/rust-pipeline-check.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/rust-pipeline-clippy-fix.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/rust-pipeline-clippy.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/rust-pipeline-test.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/rust-source-tree.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/rust-stable.toml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/rust-test.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/scriv-conflict.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/scriv-pypi.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/setup-dotnet-6-release.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/stylistic-registry.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/sub-issues-final.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/sub-issues.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/transitive-registry.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/transitives.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/unpublished-commit-correction.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-actionlint-682-comments.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-actionlint-682.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-actionlint-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-capacitor-8667-comments.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-capacitor-8667-conversation.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-capacitor-8667-reviews.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-capacitor-8667.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-capacitor-gradle-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-capacitor-gradle9-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-changesets-1139.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-changesets-1753.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-changesets-lock-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-changesets-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-installer-229-comments.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-installer-229.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-installer-deprecated-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-installer-glob-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-installer-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-mtp-7465-comments.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-mtp-7465.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-mtp-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-reproductions.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-scriv-208-comments.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-scriv-208.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-scriv-click-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-scriv-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-winstaller-614.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-winstaller-618-inline.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-winstaller-618.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-winstaller-620-inline.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-winstaller-620.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-winstaller-arch-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-winstaller-dependencies-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/upstream-winstaller-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/uv-install.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/winstaller-published.js` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/winstaller-report.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/23/pulls/24/workaround-inventory.txt` | historical evidence | absent | retain ancestry; not active CI |
| `docs` | directory | directory | container; inspect child rows |
| `docs/BEST-PRACTICES.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `docs/case-studies` | directory | directory | container; inspect child rows |
| `docs/case-studies/issue-1` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/README.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/issue-1-comments.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/issue-1.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/csharp-analysis.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp-file-tree.txt` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/csharp/.changeset` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/csharp/.changeset/README.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/.changeset/config.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/.config` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/csharp/.config/dotnet-tools.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/.editorconfig` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/.github` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/csharp/.github/workflows` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/csharp/.github/workflows/docs.yml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/.github/workflows/release.yml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/.gitignore` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/.pre-commit-config.yaml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/CHANGELOG.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/CONTRIBUTING.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/Directory.Build.props` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/Directory.Packages.props` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/LICENSE` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/MyPackage.sln` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/README.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/docfx.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/docs` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/csharp/docs/index.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/docs/roadmap` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/csharp/docs/roadmap/preview-regeneration.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/docs/roadmap/toc.yml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/docs/toc.yml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/global.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/scripts` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/csharp/scripts/bump-version.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/scripts/check-file-size.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/scripts/check-release-needed.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/scripts/check-release-needed.test.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/scripts/create-github-release.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/scripts/create-github-release.test.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/scripts/detect-code-changes.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/scripts/merge-changesets.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/scripts/release-workflow-policy.test.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/scripts/validate-changeset.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/scripts/version-and-commit.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/scripts/version-and-commit.test.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/scripts/wait-for-nuget.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/scripts/wait-for-nuget.test.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/src` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/csharp/src/MyPackage` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/csharp/src/MyPackage/Calculator.cs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/src/MyPackage/MyPackage.csproj` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/src/MyPackage/PackageInfo.cs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/src/MyPackage/packages.lock.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/tests` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/csharp/tests/MyPackage.Tests` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/csharp/tests/MyPackage.Tests/CalculatorTests.cs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/tests/MyPackage.Tests/MyPackage.Tests.csproj` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/tests/MyPackage.Tests/PackageInfoTests.cs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/csharp/tests/MyPackage.Tests/packages.lock.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js-analysis.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js-file-tree.txt` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/js/.changeset` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/js/.changeset/README.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/.changeset/config.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/.github` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/js/.github/actions` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/js/.github/actions/publish-dockerhub` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/js/.github/actions/publish-dockerhub/action.yml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/.github/workflows` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/js/.github/workflows/example-app.yml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/.github/workflows/links.yml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/.github/workflows/release.yml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/.husky` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/js/.husky/pre-commit` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/.jscpd.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/.lycheeignore` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/.prettierignore` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/.prettierrc` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/.secretlintignore` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/.secretlintrc.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/CHANGELOG.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/LICENSE` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/README.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/bin` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/js/bin/example-package-name.js` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/bunfig.toml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/deno.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/deno.lock` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/docs` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/js/docs/BEST-PRACTICES.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/docs/CONTRIBUTING.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/docs/screenshots` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/js/docs/screenshots/example-app` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/js/docs/screenshots/example-app/example-app-en-dark.png` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/docs/screenshots/example-app/example-app-en-light.png` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/docs/screenshots/example-app/example-app-ru-dark.png` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/docs/screenshots/example-app/example-app-ru-light.png` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/docs/screenshots/example-app/example-app.png` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/eslint.config.js` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/examples` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/js/examples/basic-usage.js` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/examples/universal-app` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/js/examples/universal-app/README.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/examples/universal-app/capacitor.config.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/examples/universal-app/electron` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/js/examples/universal-app/electron/main.cjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/examples/universal-app/electron/preload.cjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/examples/universal-app/forge.config.cjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/examples/universal-app/index.html` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/examples/universal-app/package-lock.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/examples/universal-app/package.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/examples/universal-app/public` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/js/examples/universal-app/public/favicon.svg` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/examples/universal-app/scripts` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/js/examples/universal-app/scripts/fix-winstaller.cjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/examples/universal-app/src` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/js/examples/universal-app/src/App.js` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/examples/universal-app/src/main.js` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/examples/universal-app/src/styles.css` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/examples/universal-app/vite.config.js` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/package-lock.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/package.json` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/js/scripts/changeset-version.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/check-changesets.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/check-docker-publish.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/check-file-line-limits.sh` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/check-mjs-syntax.sh` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/check-release-needed.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/check-version.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/check-web-archive.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/create-github-release.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/create-manual-changeset.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/detect-code-changes.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/exec.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/format-github-release.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/format-release-notes-helpers.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/format-release-notes.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/instant-version-bump.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/js-paths.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/merge-changesets.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/package-info.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/publish-to-npm.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/release-context.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/script-errors.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/script-options.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/setup-npm.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/simulate-fresh-merge.sh` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/update-preview-images.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/validate-changeset.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/version-and-commit.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/scripts/wait-for-npm.mjs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/src` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/js/src/index.d.ts` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/src/index.js` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/tests` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/js/tests/check-file-line-limits.test.js` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/tests/ci-timeouts.test.js` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/tests/create-github-release.test.js` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/tests/docker-publish.test.js` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/tests/fixtures.js` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/tests/index.test.js` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/tests/manual-changeset.test.js` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/tests/package-info.test.js` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/tests/package-metadata.test.js` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/tests/release-badge.test.js` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/tests/setup-npm.test.js` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/tests/tag-prefix.test.js` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/tests/universal-app.test.js` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/tests/winstaller.test.js` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/tests/workflow-helpers.js` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/js/tests/workflow-reliability.test.js` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python-analysis.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python-file-tree.txt` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/python/.github` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/python/.github/workflows` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/python/.github/workflows/docs.yml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/.github/workflows/release.yml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/.gitignore` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/.pre-commit-config.yaml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/.python-version` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/.ruff.toml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/CHANGELOG.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/CONTRIBUTING.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/README.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/changelog.d` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/python/changelog.d/20251218_133759_drakonard_issue_1_3b50e2f12be6.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/changelog.d/20260509_204000_issue_6_release_metadata.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/changelog.d/20260515_000000_issue_8_docs_pages.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/changelog.d/20260529_222900_issue_9_preview_regeneration.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/changelog.d/20260604_170000_issue_16_release_notes_limit.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/changelog.d/20260609_000000_issue_18_manual_release_skip.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/changelog.d/README.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/changelog.d/fragment_template.md.j2` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/docs` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/python/docs/api.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/docs/conf.py` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/docs/index.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/docs/preview-regeneration.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/docs/requirements.txt` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/examples` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/python/examples/basic_usage.py` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/pyproject.toml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/requirements.lock` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/scripts` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/python/scripts/bump_version.py` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/scripts/check_file_size.py` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/scripts/create_github_release.py` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/scripts/create_manual_changeset.py` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/scripts/detect_code_changes.py` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/scripts/format_release_notes.py` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/scripts/publish_to_pypi.py` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/scripts/validate_changeset.py` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/scripts/version_and_commit.py` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/src` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/python/src/my_package` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/python/src/my_package/__init__.py` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/src/my_package/py.typed` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/tests` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/python/tests/__init__.py` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/tests/test_create_github_release.py` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/tests/test_my_package.py` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/tests/test_preview_regeneration_docs.py` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/python/tests/test_workflows.py` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust-analysis.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust-file-tree.txt` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/rust/.github` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/rust/.github/workflows` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/rust/.github/workflows/release.yml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/.pre-commit-config.yaml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/CHANGELOG.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/Cargo.lock` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/Cargo.toml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/LICENSE` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/README.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/changelog.d` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/rust/changelog.d/README.md` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/examples` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/rust/examples/basic_usage.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/experiments` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/rust/experiments/test-changelog-parsing.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/experiments/test-crates-io-check.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/experiments/test-detect-code-changes.sh` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/experiments/test-version-check-dependencies.sh` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/experiments/test-version-check.sh` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/pipeline` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/rust/pipeline/Cargo.lock` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/pipeline/Cargo.toml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/rust-toolchain.toml` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/scripts` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/rust/scripts/bump-version.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/scripts/check-changelog-fragment.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/scripts/check-crate-size.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/scripts/check-file-size.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/scripts/check-release-needed.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/scripts/check-version-modification.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/scripts/collect-changelog.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/scripts/create-changelog-fragment.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/scripts/create-github-release.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/scripts/detect-code-changes.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/scripts/get-bump-type.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/scripts/get-version.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/scripts/git-config.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/scripts/publish-crate.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/scripts/rust-paths.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/scripts/version-and-commit.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/scripts/wait-for-crate.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/src` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/rust/src/lib.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/src/main.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/src/sum.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/tests` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/rust/tests/integration` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/rust/tests/integration/mod.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/tests/integration/sum.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/tests/unit` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/rust/tests/unit/ci-cd` | directory | absent | container; inspect child rows |
| `docs/case-studies/issue-1/data/templates/rust/tests/unit/ci-cd/changelog_parsing.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/tests/unit/ci-cd/mod.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/tests/unit/ci-cd/workflow_release.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/tests/unit/ci-cd/workspace_manifest_resolution.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/tests/unit/mod.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/case-studies/issue-1/data/templates/rust/tests/unit/sum.rs` | historical evidence | absent | retain ancestry; not active CI |
| `docs/index.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `experiments` | directory | directory | container; inspect child rows |
| `experiments/issue-18` | directory | absent | container; inspect child rows |
| `experiments/issue-18/link-server.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-23` | directory | absent | container; inspect child rows |
| `experiments/issue-23/central-nuget.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-23/deduplicate-workflows.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-23/finish-js-checks.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-23/finish-migrations.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-23/finish-verification.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-23/fix-final-regressions.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-23/fix-installer.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-23/preflight-git-probe.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-23/refactor-js-checks.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-23/remove-cwd-shims.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-23/remove-unpublished-build-output.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-23/research-extra.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-23/research-restored.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-23/research.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-23/restore-sources.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-23/review-regressions.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-23/scriv-latest.in` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-23/share-js-helpers.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-23/transitives.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-23/update.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue-23/upstream-reproductions.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `global.json` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `lychee.toml` | build/package configuration | different blob | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `phpstan.neon.dist` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `phpunit.xml.dist` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `scripts` | directory | directory | container; inspect child rows |
| `scripts/bootstrap.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check-file-size.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check-pipeline-status.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check-release-needed.php` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/check-version-modification.php` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/check-web-archive.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check-workflow-dependencies.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/create-changeset.php` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/create-github-release.php` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/detect-code-changes.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/preflight-credentials.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/read-job-cancel-in-progress.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/recheck-broken-links.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/run-with-budget-warning.sh` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/src` | directory | absent | container; inspect child rows |
| `scripts/src/Actions.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/src/ChangeDetector.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/src/Changelog.php` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/src/ChangelogFragments.php` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/src/ChangesetValidator.php` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/src/Cli.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/src/FileSizeChecker.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/src/Git.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/src/GitHub.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/src/Http.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/src/LinkRecheck.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/src/LycheeFailure.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/src/Packagist.php` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/src/PreflightCheck.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/src/Process.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/src/ProcessResult.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/src/Project.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/src/ReleaseDecider.php` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/src/ReleaseDecision.php` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/src/ReleaseNotes.php` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/src/ReleasePreflight.php` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/src/SemVer.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/src/VersionGuard.php` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/src/VersionReleaser.php` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/src/WebArchive.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/src/WorkflowConcurrency.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/src/WorkflowDependencies.php` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/validate-changeset.php` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/version-and-commit.php` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/wait-for-packagist.php` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `src` | directory | absent | container; inspect child rows |
| `src/Calculator.php` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `src/PackageInfo.php` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `tests` | directory | absent | container; inspect child rows |
| `tests/Pipeline` | directory | absent | container; inspect child rows |
| `tests/Pipeline/ChangeDetectorTest.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/Pipeline/ChangelogFragmentsTest.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/Pipeline/ChangelogTest.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/Pipeline/ChangesetValidatorTest.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/Pipeline/FileSizeCheckerTest.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/Pipeline/LinkRecheckCliTest.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/Pipeline/LinkRecheckTest.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/Pipeline/PackagistTest.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/Pipeline/PipelineShellScriptsTest.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/Pipeline/ProcessTest.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/Pipeline/ProjectTest.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/Pipeline/PullRequestGuardsTest.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/Pipeline/ReleaseDeciderTest.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/Pipeline/ReleaseNotesTest.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/Pipeline/ReleasePreflightTest.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/Pipeline/SemVerTest.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/Pipeline/VersionReleaserTest.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/Pipeline/WebArchiveTest.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/Pipeline/WorkflowConcurrencyTest.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/Pipeline/WorkflowDependenciesTest.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/Pipeline/WorkflowPolicyTest.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/Unit` | directory | absent | container; inspect child rows |
| `tests/Unit/CalculatorTest.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `tests/Unit/PackageInfoTest.php` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
