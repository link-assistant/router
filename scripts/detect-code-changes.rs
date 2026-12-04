#!/usr/bin/env rust-script
//! Detect code changes for CI/CD pipeline
//!
//! This script detects what types of files have changed between two commits
//! and outputs the results for use in GitHub Actions workflow conditions.
//!
//! Key behavior:
//! - For PRs: compares PR head against base branch
//! - For pushes: compares HEAD against HEAD^
//! - Excludes certain folders and file types from "code changes" detection
//! - Workflow result reuse is handled by scripts/ci-scope.mjs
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
//!
//! Outputs (written to GITHUB_OUTPUT):
//!   - rs-changed: 'true' if any .rs files changed
//!   - toml-changed: 'true' if any .toml files changed
//!   - mjs-changed: 'true' if any .mjs files changed
//!   - docs-changed: 'true' if any .md files changed
//!   - workflow-changed: 'true' if any .github/workflows/ files changed
//!   - audit-input-changed: 'true' if an audited manifest or lock changed under experiments/
//!   - any-code-changed: 'true' if any build-relevant file changed

use std::env;
use std::fs;
use std::io::Write;
use std::process::Command;

fn git(args: &[&str]) -> Option<String> {
    match Command::new("git").args(args).output() {
        Ok(output) => {
            if output.status.success() {
                Some(String::from_utf8_lossy(&output.stdout).into_owned())
            } else {
                eprintln!("Error executing git {:?}", args);
                eprintln!("{}", String::from_utf8_lossy(&output.stderr));
                None
            }
        }
        Err(e) => {
            eprintln!("Failed to execute git {:?}: {}", args, e);
            None
        }
    }
}

fn exec_silent(command: &str, args: &[&str]) {
    let _ = Command::new(command)
        .args(args)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status();
}

fn set_output(name: &str, value: &str) {
    if let Ok(output_file) = env::var("GITHUB_OUTPUT") {
        if let Ok(mut file) = fs::OpenOptions::new().create(true).append(true).open(&output_file) {
            let _ = writeln!(file, "{}={}", name, value);
        }
    }
    println!("{}={}", name, value);
}

fn get_changed_files(
    pr_range: Option<(&str, &str)>,
    run_git: impl Fn(&[&str]) -> Option<String>,
) -> Option<Vec<String>> {
    let output = if let Some((base, head)) = pr_range {
        println!("Comparing PR: {}...{}", base, head);
        run_git(&["diff", "--name-only", "--no-renames", "-z", base, head, "--"])
    } else {
        println!("Comparing HEAD^ to HEAD");
        run_git(&[
            "diff", "--name-only", "--no-renames", "-z", "HEAD^", "HEAD", "--",
        ])
        .or_else(|| {
            println!("Comparison unavailable, listing all files in HEAD");
            run_git(&["ls-tree", "--name-only", "-r", "-z", "HEAD"])
        })
    };
    output.map(|paths| {
        paths
            .split_terminator('\0')
            .filter(|path| !path.is_empty())
            .map(String::from)
            .collect()
    })
}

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

fn is_manifest_or_lockfile_change(file_path: &str) -> bool {
    file_path.ends_with(".toml") || file_path.ends_with("Cargo.lock")
}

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

fn main() {
    println!("Detecting file changes for CI/CD...\n");

    let pr_range = if matches!(env::var("GITHUB_EVENT_NAME").as_deref(), Ok("pull_request")) {
        let (Ok(base), Ok(head)) = (env::var("GITHUB_BASE_SHA"), env::var("GITHUB_HEAD_SHA")) else {
            eprintln!("Cannot establish changed files without the PR base and head");
            std::process::exit(1);
        };
        exec_silent("git", &["fetch", "origin", &base]);
        Some((base, head))
    } else {
        None
    };
    let range = pr_range
        .as_ref()
        .map(|(base, head)| (base.as_str(), head.as_str()));
    let Some(changed_files) = get_changed_files(range, git) else {
        eprintln!("Cannot establish changed files");
        std::process::exit(1);
    };

    println!("Changed files:");
    if changed_files.is_empty() {
        println!("  (none)");
    } else {
        for file in &changed_files {
            println!("  {}", file.escape_debug());
        }
    }
    println!();

    let kinds = classify_changes(&changed_files);
    set_output("rs-changed", if kinds.rs { "true" } else { "false" });
    set_output("toml-changed", if kinds.toml { "true" } else { "false" });
    set_output("mjs-changed", if kinds.mjs { "true" } else { "false" });
    set_output("docs-changed", if kinds.docs { "true" } else { "false" });
    set_output(
        "workflow-changed",
        if kinds.workflow { "true" } else { "false" },
    );
    set_output(
        "audit-input-changed",
        if kinds.audit_input { "true" } else { "false" },
    );

    // Detect code changes (excluding docs, changelog.d, experiments, examples folders, and markdown files)
    let code_changed_files: Vec<&String> = changed_files
        .iter()
        .filter(|f| !is_excluded_from_code_changes(f))
        .collect();

    println!("\nFiles considered as code changes:");
    if code_changed_files.is_empty() {
        println!("  (none)");
    } else {
        for file in &code_changed_files {
            println!("  {}", file.escape_debug());
        }
    }
    println!();

    set_output(
        "any-code-changed",
        if kinds.any_code { "true" } else { "false" },
    );

    println!("\nChange detection completed.");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn paths(values: &[&str]) -> Vec<String> {
        values.iter().map(|value| (*value).to_string()).collect()
    }

    #[test]
    fn compares_the_complete_pull_request_and_keeps_empty_diffs() {
        for (diff, expected) in [("rust/src/lib.rs\0.gitkeep\0", true), ("", false)] {
            let files = get_changed_files(Some(("base", "head")), |args| {
                assert_eq!(
                    args,
                    &["diff", "--name-only", "--no-renames", "-z", "base", "head", "--"]
                );
                Some(diff.to_string())
            })
            .unwrap();
            assert_eq!(classify_changes(&files).any_code, expected);
        }
        assert!(get_changed_files(Some(("base", "head")), |_| None).is_none());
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
