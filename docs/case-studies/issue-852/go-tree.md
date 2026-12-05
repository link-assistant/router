# GO template: complete tree comparison

Pinned source: [link-foundation/go-ai-driven-development-pipeline-template@bcb024b9e0b0](https://github.com/link-foundation/go-ai-driven-development-pipeline-template/tree/bcb024b9e0b071f6b6667a4610b9f1389bf797b5).

All 49 recursive tree entries are listed. The source closure retains 40 text blobs; 0 binary and 0 nonregular entries are identified in its index.

This is a full path, blob and role comparison, not a claim that peer applications execute in Router. “Different” compares immutable Git blob identity to the current Router file at the same path. Family mappings describe applicability; the audit report records behavior reviewed and adoption decisions.

| Pinned path | Role | Same path in Router | Router equivalent / decision |
| --- | --- | --- | --- |
| `.changeset` | directory | absent | container; inspect child rows |
| `.changeset/README.md` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `.changeset/config.json` | documentation/metadata | absent | CONTRIBUTING.md; docs/; changelog.d/ |
| `.github` | directory | directory | container; inspect child rows |
| `.github/dependabot.yml` | CI configuration | different blob | .github/; scripts/check-release-workflow.rs |
| `.github/workflows` | directory | directory | container; inspect child rows |
| `.github/workflows/dependency-audit.yml` | workflow | absent | .github/workflows/; see control matrix |
| `.github/workflows/release.yml` | workflow | different blob | .github/workflows/; see control matrix |
| `.github/workflows/rerun-unacquired.yml` | workflow | absent | .github/workflows/; see control matrix |
| `.github/workflows/workflows.yml` | workflow | different blob | .github/workflows/; see control matrix |
| `.gitignore` | build/package configuration | different blob | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `.pre-commit-config.yaml` | build/package configuration | different blob | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `CHANGELOG.md` | documentation/metadata | different blob | CONTRIBUTING.md; docs/; changelog.d/ |
| `CONTRIBUTING.md` | documentation/metadata | different blob | CONTRIBUTING.md; docs/; changelog.d/ |
| `LICENSE` | license | identical blob | retain pinned license with copied source |
| `README.md` | documentation/metadata | different blob | CONTRIBUTING.md; docs/; changelog.d/ |
| `examples` | directory | directory | container; inspect child rows |
| `examples/basic_usage.go` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `experiments` | directory | directory | container; inspect child rows |
| `experiments/issue-14-live-dry-run.sh` | regression/experiment | absent | rust/tests/; js/tests/; experiments/; language-specific cases |
| `go.mod` | build/package configuration | absent | Cargo.toml; js/; ts/; packages/; scripts/ci/ |
| `pkg` | directory | absent | container; inspect child rows |
| `pkg/mypackage` | directory | absent | container; inspect child rows |
| `pkg/mypackage/mypackage.go` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `pkg/mypackage/mypackage_test.go` | application/generated asset | absent | language-specific sample; Router native/generated-client tests |
| `scripts` | directory | directory | container; inspect child rows |
| `scripts/check-file-size.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/check-release-needed.mjs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/check-release-needed.test.mjs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/ci` | directory | directory | container; inspect child rows |
| `scripts/ci/check-dependencies.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/ci/check-dependencies.test.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/ci/check-pipeline-status.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/ci/rerun-unacquired.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/ci/runner-acquisition.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/ci/runner-acquisition.test.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/create-github-release.mjs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/create-github-release.test.mjs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/detect-code-changes.mjs` | CI helper/fixture | different blob | scripts/; see control matrix and regression inventory |
| `scripts/git-comparison.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/git-comparison.test.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/github-actions-log.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/github-actions-log.test.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/merge-changesets.mjs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/validate-changeset.mjs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/verify-module-availability.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/verify-module-availability.test.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
| `scripts/version-and-commit.mjs` | release helper | absent | scripts/*release*; metadata-only writer; provenance |
| `scripts/workflow-policy.test.mjs` | CI helper/fixture | absent | scripts/; see control matrix and regression inventory |
