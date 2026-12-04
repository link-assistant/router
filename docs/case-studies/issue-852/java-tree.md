# JAVA template: complete tree comparison

Pinned source: [link-foundation/java-ai-driven-development-pipeline-template@ee25497cdc38](https://github.com/link-foundation/java-ai-driven-development-pipeline-template/tree/ee25497cdc38c06c03352fced8822c5f7f44416c).

All 242 recursive tree entries are listed. The source closure retains 212 text blobs; 0 binary and 0 nonregular entries are identified in its index.

This is a full path, blob and role comparison, not a claim that peer applications execute in Router. “Different” compares immutable Git blob identity to the current Router file at the same path. Family mappings describe applicability; the audit report records behavior reviewed and adoption decisions.

| Pinned path | Role | Same path in Router | Router equivalent / decision |
| --- | --- | --- | --- |
| `.changeset` | directory | absent | container; inspect child rows |
| `.changeset/README.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `.changeset/config.json` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `.changeset/current-dependencies.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `.changeset/dependency-audit-and-runner-retries.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `.changeset/fix-ci-gates-and-size-warnings.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `.changeset/fix-ci-workflow-dependencies.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `.changeset/harden-release-pipeline.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `.changeset/recover-and-pin-ci.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `.changeset/refresh-build-toolchain.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `.gitattributes` | build/package configuration | different blob | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `.github` | directory | directory | container; inspect child rows |
| `.github/actionlint.yaml` | CI configuration | absent | .github/; scripts/check-release-workflow.rs |
| `.github/dependabot.yml` | CI configuration | different blob | .github/; scripts/check-release-workflow.rs |
| `.github/workflows` | directory | directory | container; inspect child rows |
| `.github/workflows/release.yml` | workflow | different blob | .github/workflows/; see control matrix |
| `.github/workflows/rerun-unacquired.yml` | workflow | absent | .github/workflows/; see control matrix |
| `.github/workflows/security.yml` | workflow | different blob | .github/workflows/; see control matrix |
| `.github/workflows/workflows.yml` | workflow | different blob | .github/workflows/; see control matrix |
| `.gitignore` | build/package configuration | different blob | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `.gitkeep` | build/package configuration | different blob | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `.mvn` | directory | absent | container; inspect child rows |
| `.mvn/jvm.config` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `.mvn/maven.config` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `.mvn/wrapper` | directory | absent | container; inspect child rows |
| `.mvn/wrapper/maven-wrapper.properties` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `.pre-commit-config.yaml` | build/package configuration | different blob | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `CHANGELOG.md` | documentation/metadata | different blob | CONTRIBUTING.md; docs/; changelog.d/ |
| `CONTRIBUTING.md` | documentation/metadata | different blob | CONTRIBUTING.md; docs/; changelog.d/ |
| `LICENSE` | license | identical blob | retain pinned license with copied source |
| `README.md` | documentation/metadata | different blob | CONTRIBUTING.md; docs/; changelog.d/ |
| `dev` | directory | directory | container; inspect child rows |
| `dev/log` | directory | directory | container; inspect child rows |
| `dev/log/issues` | directory | directory | container; inspect child rows |
| `dev/log/issues/24` | directory | absent | container; inspect child rows |
| `dev/log/issues/24/pulls` | directory | absent | container; inspect child rows |
| `dev/log/issues/24/pulls/25` | directory | absent | container; inspect child rows |
| `dev/log/issues/24/pulls/25/ANALYSIS.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/DEPENDENCIES.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/PLAN.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/REQUIREMENTS.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/TRANSITIVE-DEPENDENCIES.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/VERIFICATION.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/actionlint-upstream-report.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/actionlint.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/baseline-all-syntax.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/baseline-node-syntax.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/bun-checks.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/ci-dependencies.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/cli-runtime-tests.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/diff-whitespace.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/file-size.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/format-final.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/jacoco-upstream-report.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/javascript-tests.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/maven-original-resolution.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/maven-resolution-updated.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/maven-resolution.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/maven-transitive-migration-2.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/maven-transitive-migration-3.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/maven-transitive-migration-4.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/maven-transitive-migration-5.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/maven-transitive-migration.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/maven-verify.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/maven-wrapper-generation.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/metadata-consolidation.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/migration-regressions.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/osv-before-resolved-artifacts.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/osv-dependencies.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/osv-dependencies.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/osv-plugins.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/osv-resolved-artifacts.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/osv-scope-reproduction-summary.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/osv-scope-reproduction.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/osv-upstream-report.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/plexus-upstream-report.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/pre-commit-evidence-normalization.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/pre-commit-final.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/pre-commit-install.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/pre-commit-registry-snapshots.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/pre-commit.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/registry-inventory.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/resolved-audit-tests.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources` | directory | absent | container; inspect child rows |
| `dev/log/issues/24/pulls/25/sources/actionlint-queue-issue.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/actionlint-queue-original.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/actionlint-queue-pr.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/actionlint-ubuntu26-issue.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/actionlint-ubuntu26-search.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/adoptium.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/current-pr-runs.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/dependabot-pr-21.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/dependency-update-practices.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/durian-swt-changelog.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/final-issue-comments.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/final-main-sha.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/final-pr-conversation-comments.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/final-pr-inline-comments.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/final-pr-reviews.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/final-sub-issues.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/github-actions-checkout.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/github-actions-setup-java.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/github-actions-setup-node.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/github-actions-upload-artifact.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/github-codecov-codecov-action.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/github-google-osv-scanner.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/github-oven-sh-bun.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/github-oven-sh-setup-bun.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/github-peter-evans-create-pull-request.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/github-pre-commit-pre-commit-hooks.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/github-pre-commit-pre-commit.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/github-rhysd-actionlint.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/google-java-format-release.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/implementation-pipeline.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/implementation-policy.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/implementation-security.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/initial-main-runs.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/initial-pr-runs.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/issue-24.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/issue-comments.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/java27.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/json-simple-changelog.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/junit6-migration.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/main-pipeline.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/main-security.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/maven-apache-maven.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/maven-checkstyle.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/maven-google-java-format.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/maven-jacoco-maven-plugin.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/maven-junit-jupiter-params.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/maven-junit-jupiter.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/maven-maven-clean-plugin.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/maven-maven-compiler-plugin.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/maven-maven-dependency-plugin.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/maven-maven-deploy-plugin.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/maven-maven-enforcer-plugin.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/maven-maven-gpg-plugin.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/maven-maven-install-plugin.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/maven-maven-jar-plugin.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/maven-maven-javadoc-plugin.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/maven-maven-resources-plugin.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/maven-maven-site-plugin.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/maven-maven-source-plugin.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/maven-maven-surefire-plugin.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/maven-maven-wrapper-plugin.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/maven-spotbugs-maven-plugin.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/maven-spotless-maven-plugin.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/maven-versions-maven-plugin.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/merged-pr-23.diff` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/merged-pr-23.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/merged-prs.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/node.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/osv-build-issues.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/osv-extractor-code.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/osv-plugin-dependency-issues.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/osv-plugin-issues.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/osv-test-scope-issues.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/plexus-scope-issue.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/pom-original-main.xml` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/pr-25.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/pr-conversation-comments.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/pr-inline-comments.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/pr-reviews.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/pre-commit-pypi.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/registry-inventory.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/related-code.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/resolved-artifacts-before-overrides.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/resolved-artifacts-final.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/resolved-artifacts-original-active.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/resolved-artifacts-original-main.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/runner-images-readme.md` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/site-jetty-issue.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/spotless-unsafe-issue.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/spotless-unsafe-issues.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/sub-issues.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/transitive-inventory.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/transitive-registry-metadata-1.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/transitive-registry-metadata-2.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/sources/transitive-registry-metadata-3.json` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/spotless-apply.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/spotless-upstream-report.txt` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/toolchains.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/24/pulls/25/transitive-inventory.log` | historical evidence | absent | retain ancestry; not active CI |
| `dev/log/issues/27` | directory | absent | container; inspect child rows |
| `dev/log/issues/27/pulls` | directory | absent | container; inspect child rows |
| `dev/log/issues/27/pulls/43` | directory | absent | container; inspect child rows |
| `dev/log/issues/27/pulls/43/DEPENDENCIES.md` | historical evidence | absent | retain ancestry; not active CI |
| `examples` | directory | directory | container; inspect child rows |
| `examples/BasicUsage.java` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `experiments` | directory | directory | container; inspect child rows |
| `experiments/SpotlessConverterSmoke.java` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/ci-dependencies.test.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/cli-runtime.test.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/file-size.test.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/fixtures` | directory | absent | container; inspect child rows |
| `experiments/fixtures/fake-gh.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/fixtures/fake-mvn.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue24-registry-inventory.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue24-transitive-inventory.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/issue24-update-plugin-dependencies.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/maven-plugin-audit.test.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/maven-registry-inventory.py` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/osv-audit-gaps.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/osv-download.test.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/release-recovery.test.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `experiments/rerun-unacquired.test.mjs` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `mvnw` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `mvnw.cmd` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `pom.xml` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `scripts` | directory | directory | container; inspect child rows |
| `scripts/audit-maven-plugins.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/bump-version.mjs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/check-ci-dependencies.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check-file-size.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/ci-security.test.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/collect-changelog.mjs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/create-github-release.mjs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/create-manual-changeset.mjs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/detect-code-changes.mjs` | CI helper/fixture | different blob | scripts/; see control matrix and regression inventory |
| `scripts/github-actions-log.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/github-release-state.mjs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/merge-changesets.mjs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/rerun-unacquired.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/validate-changeset.mjs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/version-and-commit.mjs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/workflow-policy.test.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `src` | directory | absent | container; inspect child rows |
| `src/main` | directory | absent | container; inspect child rows |
| `src/main/java` | directory | absent | container; inspect child rows |
| `src/main/java/com` | directory | absent | container; inspect child rows |
| `src/main/java/com/linkfoundation` | directory | absent | container; inspect child rows |
| `src/main/java/com/linkfoundation/mypackage` | directory | absent | container; inspect child rows |
| `src/main/java/com/linkfoundation/mypackage/Main.java` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `src/main/java/com/linkfoundation/mypackage/MyPackage.java` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `src/main/java/com/linkfoundation/mypackage/package-info.java` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `src/test` | directory | absent | container; inspect child rows |
| `src/test/java` | directory | absent | container; inspect child rows |
| `src/test/java/com` | directory | absent | container; inspect child rows |
| `src/test/java/com/linkfoundation` | directory | absent | container; inspect child rows |
| `src/test/java/com/linkfoundation/mypackage` | directory | absent | container; inspect child rows |
| `src/test/java/com/linkfoundation/mypackage/MainTest.java` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `src/test/java/com/linkfoundation/mypackage/MyPackageTest.java` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
