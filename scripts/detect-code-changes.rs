#!/usr/bin/env rust-script
//! Detect code changes for CI/CD pipeline
//!
//! This script detects what types of files have changed between two commits
//! and outputs the results for use in GitHub Actions workflow conditions.
//!
//! Key behavior:
//! - For PRs: compares the checked synthetic merge against its first parent
//! - For pushes: uses the complete event range only after previous code CI passed
//! - Excludes certain folders and file types from "code changes" detection
//!
//! Excluded from code changes (don't require changelog fragments):
//! - Markdown files (*.md) in any folder
//! - changelog.d/ folder (changelog fragments)
//! - docs/ folder (documentation)
//! - experiments/ folder (experimental scripts)
//! - examples/ folder (example scripts)
//!
//! Usage: rust-script scripts/detect-code-changes.rs
//!
//! Environment variables (set by GitHub Actions):
//!   - GITHUB_EVENT_NAME: 'pull_request' or 'push'
//!   - GITHUB_BASE_SHA: Base commit SHA for PR
//!   - GITHUB_HEAD_SHA: Head commit SHA for PR
//!   - GITHUB_EVENT_ACTION / GITHUB_BEFORE_SHA: on `synchronize`, a push whose
//!     previous code checks must pass before a push delta can skip code checks
//!
//! Outputs (written to GITHUB_OUTPUT):
//!   - rs-changed: 'true' if any .rs files changed
//!   - toml-changed: 'true' if any .toml files changed
//!   - mjs-changed: 'true' if any .mjs files changed
//!   - docs-changed: 'true' if any .md files changed
//!   - workflow-changed: 'true' if any .github/workflows/ files changed
//!   - audit-input-changed: 'true' if an audited manifest or lock changed under experiments/
//!   - any-code-changed: 'true' if any build-relevant file changed

use std::process::Command;

// Keep the historical CLI and independent native classification cases. The
// executable detector is developed and verified in JavaScript first.
fn main() {
    match Command::new("node")
        .arg("scripts/detect-code-changes.mjs")
        .status()
    {
        Ok(status) => std::process::exit(status.code().unwrap_or(1)),
        Err(error) => {
            eprintln!("Cannot run JavaScript change detector: {}", error);
            std::process::exit(1);
        }
    }
}

#[cfg(test)]
fn is_excluded_from_code_changes(file_path: &str) -> bool {
    // Exclude markdown files in any folder
    if file_path.ends_with(".md") {
        return true;
    }

    // Placeholder files carry no build input (e.g. task-details commits).
    if file_path == ".gitkeep" || file_path.ends_with("/.gitkeep") {
        return true;
    }

    // Exclude specific folders from code changes
    let excluded_folders = [
        "changelog.d/",
        "dev/log/",
        "docs/",
        "experiments/",
        "examples/",
    ];

    for folder in &excluded_folders {
        if file_path.starts_with(folder) {
            return true;
        }
    }

    false
}

#[cfg(test)]
fn is_manifest_or_lockfile_change(file_path: &str) -> bool {
    file_path.ends_with(".toml") || file_path.ends_with("Cargo.lock")
}

#[cfg(test)]
fn is_audited_experiment_dependency(file_path: &str) -> bool {
    // Keep these manifests and locks in sync with scripts/audit-ci-lockfiles.sh.
    matches!(
        file_path,
        "experiments/issue-725/test-sharder/Cargo.toml"
            | "experiments/issue-725/test-sharder/Cargo.lock"
            | "experiments/issue-781/package.json"
            | "experiments/issue-781/package-lock.json"
    )
}

#[cfg(test)]
#[derive(Debug, PartialEq, Eq)]
struct ChangeKinds {
    rs: bool,
    toml: bool,
    mjs: bool,
    docs: bool,
    workflow: bool,
    audit_input: bool,
    any_code: bool,
}

#[cfg(test)]
fn classify_changes(changed_files: &[String]) -> ChangeKinds {
    let included: Vec<&String> = changed_files
        .iter()
        .filter(|file| !is_excluded_from_code_changes(file))
        .collect();

    ChangeKinds {
        rs: included.iter().any(|file| file.ends_with(".rs")),
        toml: included
            .iter()
            .any(|file| is_manifest_or_lockfile_change(file)),
        mjs: included.iter().any(|file| file.ends_with(".mjs")),
        docs: changed_files.iter().any(|file| file.ends_with(".md")),
        workflow: included
            .iter()
            .any(|file| file.starts_with(".github/workflows/")),
        audit_input: changed_files
            .iter()
            .any(|file| is_audited_experiment_dependency(file)),
        // Use an allowlist only for files that are intentionally non-code. An
        // extension allowlist silently misses Dockerfiles, lockfiles, shell
        // scripts, JSON manifests, and future languages.
        any_code: !included.is_empty(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn paths(values: &[&str]) -> Vec<String> {
        values.iter().map(|value| (*value).to_string()).collect()
    }

    #[test]
    fn detects_extensionless_and_non_rust_build_inputs() {
        for path in [
            "Cargo.lock",
            "Dockerfile",
            "scripts/check.sh",
            "ui/package-lock.json",
            "ui/src/App.jsx",
        ] {
            assert!(
                classify_changes(&paths(&[path])).any_code,
                "{path} must trigger code checks"
            );
        }
        assert!(classify_changes(&paths(&["Cargo.lock"])).toml);
    }

    #[test]
    fn excludes_only_deliberately_non_build_inputs() {
        let kinds = classify_changes(&paths(&[
            "README.md",
            "docs/design.md",
            "dev/log/issues/184/run.json",
            "changelog.d/fix.md",
            "examples/demo.rs",
            "experiments/repro.sh",
            ".gitkeep",
            "data/.gitkeep",
        ]));

        assert!(!kinds.any_code);
        assert!(!kinds.audit_input);
        assert!(kinds.docs);
        assert!(!kinds.rs);
    }

    #[test]
    fn audits_dependency_changes_in_reviewed_experiments() {
        for path in [
            "experiments/issue-725/test-sharder/Cargo.toml",
            "experiments/issue-725/test-sharder/Cargo.lock",
            "experiments/issue-781/package.json",
            "experiments/issue-781/package-lock.json",
        ] {
            let kinds = classify_changes(&paths(&[path]));
            assert!(kinds.audit_input, "{path} must trigger the audit");
            assert!(!kinds.any_code);
        }

        for path in [
            "experiments/issue-781/notes.md",
            "experiments/issue-999/package-lock.json",
        ] {
            assert!(!classify_changes(&paths(&[path])).audit_input);
        }
    }
}
