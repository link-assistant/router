#!/usr/bin/env rust-script
//! Check if a release is needed based on changelog fragments and version state
//!
//! Changelog fragments create a new tag. An existing tag without a release
//! page starts tagged publication; the recovery controller owns partially
//! published versions that already have a page.
//!
//! Supports both single-language and multi-language repository structures:
//! - Single-language: Cargo.toml in repository root
//! - Multi-language: Cargo.toml in rust/ subfolder
//!
//! Usage: rust-script scripts/check-release-needed.rs [--rust-root <path>]
//!
//! Environment variables:
//!   - HAS_FRAGMENTS: 'true' if changelog fragments exist (from get-bump-type.rs)
//!   - GITHUB_REPOSITORY: GitHub repository whose current release is checked
//!
//! Outputs (written to GITHUB_OUTPUT):
//!   - should_release: 'true' if a release should be created
//!   - skip_bump: 'true' if version bump should be skipped (version not yet released)
//!
//! ```cargo
//! [dependencies]
//! regex = "1.13.2"
//! ureq = "3.5.2"
//! serde_json = "1.0.157"
//! ```

use regex::Regex;
use std::env;
use std::fs;
use std::path::Path;
use std::process::Command;
use std::process::exit;

/// A recovery of an existing release commit keeps the same version identity.
fn recovery_skip_bump(has_fragments: bool, tagged_head: bool) -> Result<bool, &'static str> {
    if tagged_head {
        Ok(true)
    } else if has_fragments {
        Ok(false)
    } else {
        Err(
            "main has no pending release fragment and HEAD is not the current release tag; refusing to publish changed source under an existing version",
        )
    }
}

fn get_arg(name: &str) -> Option<String> {
    let args: Vec<String> = env::args().collect();
    let flag = format!("--{}", name);

    if let Some(idx) = args.iter().position(|a| a == &flag) {
        return args.get(idx + 1).cloned();
    }

    let env_name = name.to_uppercase().replace('-', "_");
    env::var(&env_name).ok().filter(|s| !s.is_empty())
}

fn get_rust_root() -> String {
    if let Some(root) = get_arg("rust-root") {
        eprintln!("Using explicitly configured Rust root: {}", root);
        return root;
    }

    if Path::new("./rust/Cargo.toml").exists() {
        eprintln!("Detected multi-language repository (Cargo.toml in rust/)");
        return "rust".to_string();
    }

    if Path::new("./Cargo.toml").exists() {
        eprintln!("Detected single-language repository (Cargo.toml in root)");
        return ".".to_string();
    }

    eprintln!("Error: Could not find Cargo.toml in expected locations");
    exit(1);
}

fn get_cargo_toml_path(rust_root: &str) -> String {
    if rust_root == "." {
        "./Cargo.toml".to_string()
    } else {
        format!("{}/Cargo.toml", rust_root)
    }
}

fn get_github_repository() -> Option<String> {
    get_arg("repository").or_else(|| env::var("GITHUB_REPOSITORY").ok().filter(|s| !s.is_empty()))
}

fn set_output(key: &str, value: &str) {
    if let Ok(output_file) = env::var("GITHUB_OUTPUT") {
        if let Err(e) = fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&output_file)
            .and_then(|mut f| {
                use std::io::Write;
                writeln!(f, "{}={}", key, value)
            })
        {
            eprintln!("Warning: Could not write to GITHUB_OUTPUT: {}", e);
        }
    }
    println!("Output: {}={}", key, value);
}

fn get_current_version(cargo_toml_path: &str) -> Result<String, String> {
    let content = fs::read_to_string(cargo_toml_path)
        .map_err(|e| format!("Failed to read {}: {}", cargo_toml_path, e))?;

    let re = Regex::new(r#"(?m)^version\s*=\s*"([^"]+)""#).unwrap();

    if let Some(caps) = re.captures(&content) {
        Ok(caps.get(1).unwrap().as_str().to_string())
    } else {
        Err(format!("Could not find version in {}", cargo_toml_path))
    }
}

fn check_github_release(repository: &str, version: &str) -> Result<bool, String> {
    let url = format!(
        "https://api.github.com/repos/{}/releases/tags/v{}",
        repository, version
    );

    let mut request = ureq::get(&url)
        .header("User-Agent", "rust-script-check-release")
        .header("Accept", "application/vnd.github+json");

    if let Ok(token) = env::var("GH_TOKEN").or_else(|_| env::var("GITHUB_TOKEN")) {
        if !token.is_empty() {
            let auth_header = format!("Bearer {}", token);
            request = request.header("Authorization", auth_header.as_str());
        }
    }

    match request.call() {
        Ok(response) => {
            let release: serde_json::Value =
                serde_json::from_reader(response.into_body().into_reader())
                    .map_err(|error| format!("Could not parse GitHub release: {error}"))?;
            let tag = format!("v{version}");
            if release["tag_name"].as_str() != Some(tag.as_str()) {
                return Err(format!("GitHub returned the wrong release for v{version}"));
            }
            release["draft"]
                .as_bool()
                .map(|draft| !draft)
                .ok_or_else(|| format!("GitHub omitted the draft state for v{version}"))
        }
        Err(ureq::Error::StatusCode(404)) => Ok(false),
        Err(error) => Err(format!("Could not check GitHub release v{version}: {error}")),
    }
}

fn main() {
    let rust_root = get_rust_root();
    let cargo_toml = get_cargo_toml_path(&rust_root);

    let has_fragments = env::var("HAS_FRAGMENTS")
        .map(|v| v == "true")
        .unwrap_or(false);

    if env::var("RECOVER_DELIVERY").is_ok_and(|value| value == "true") {
        let version = get_current_version(&cargo_toml).unwrap_or_else(|error| {
            eprintln!("{error}");
            exit(1)
        });
        let head = Command::new("git").args(["rev-parse", "HEAD"]).output();
        let tag = Command::new("git")
            .args(["rev-parse", &format!("v{version}^{{commit}}")])
            .output();
        let tagged_head = match (head, tag) {
            (Ok(head), Ok(tag)) => {
                head.status.success() && tag.status.success() && head.stdout == tag.stdout
            }
            _ => false,
        };
        match recovery_skip_bump(has_fragments, tagged_head) {
            Ok(skip) => {
                set_output("should_release", "true");
                set_output("skip_bump", if skip { "true" } else { "false" });
                return;
            }
            Err(reason) => {
                eprintln!("Error: {reason}");
                exit(1);
            }
        }
    }

    if !has_fragments {
        let current_version = get_current_version(&cargo_toml).unwrap_or_else(|error| {
            eprintln!("{error}");
            exit(1);
        });
        let repository = get_github_repository().expect("GITHUB_REPOSITORY or --repository");
        let page_exists = check_github_release(&repository, &current_version).unwrap_or_else(|error| {
            eprintln!("{error}");
            exit(1);
        });
        if page_exists {
            println!("v{current_version} has a release page. The reconciliation job checks delivery.");
            set_output("should_release", "false");
        } else {
            println!("v{current_version} has no release page. Dispatch its existing tag.");
            set_output("should_release", "true");
            set_output("skip_bump", "true");
        }
    } else {
        println!("Found changelog fragments, proceeding with release");
        set_output("should_release", "true");
        set_output("skip_bump", "false");
    }
}

#[cfg(test)]
mod recovery_tests {
    use super::*;
    #[test]
    fn recovery_preserves_partial_identity_and_requires_a_new_trigger_for_changed_source() {
        assert_eq!(recovery_skip_bump(false, true), Ok(true));
        assert_eq!(recovery_skip_bump(true, true), Ok(true));
        assert_eq!(recovery_skip_bump(true, false), Ok(false));
        assert!(recovery_skip_bump(false, false).is_err());
    }
}
