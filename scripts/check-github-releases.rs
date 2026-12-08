#!/usr/bin/env rust-script
//! Report version tags on the default branch that have no GitHub Release.
//!
//! Usage: rust-script scripts/check-github-releases.rs --repository <owner/repo>
//!   [--default-branch <branch>] [--release-version <version>] [--historical-orphans error|warn]
//!   [--release-state published|stable] [--pending-release-tag <tag>]
//!
//! `--release-version` scopes the hard failure to the version being released right now:
//! its tag *must* have a published release confirmed by an exact-tag lookup; finalization
//! also requires it to be stable. Orphan tags left behind by earlier runs are unrelated to
//! the current publication, so `--historical-orphans warn` reports them without failing the
//! run — the scheduled reconciliation workflow keeps enforcing them as an error.
//! The scheduled workflow can pass `--pending-release-tag` after confirming an active
//! publication. Only the newest numeric version tag is eligible for that allowance.

use std::collections::HashSet;
use std::env;
use std::process::{exit, Command};

fn get_arg(name: &str) -> Option<String> {
    let args: Vec<String> = env::args().collect();
    let flag = format!("--{name}");
    args.iter()
        .position(|arg| arg == &flag)
        .and_then(|index| args.get(index + 1).cloned())
}

fn command_output(command: &str, args: &[&str]) -> Result<String, String> {
    let output = Command::new(command)
        .args(args)
        .output()
        .map_err(|error| format!("failed to execute {command}: {error}"))?;

    if !output.status.success() {
        return Err(format!(
            "{command} {} failed: {}",
            args.join(" "),
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }

    eprint!("{}", String::from_utf8_lossy(&output.stderr));
    String::from_utf8(output.stdout)
        .map_err(|error| format!("{command} returned non-UTF-8 output: {error}"))
}

fn missing_releases(tags: &str, releases: &str) -> Vec<String> {
    let releases: HashSet<&str> = releases.lines().filter(|line| !line.is_empty()).collect();
    tags.lines()
        .filter(|tag| tag.starts_with('v') && !releases.contains(tag))
        .map(str::to_string)
        .collect()
}

/// Point to the gated publication results and automatic recovery.
fn remediation(repository: &str) -> String {
    format!(
        "Review the failed publication for each listed tag at\n  \
         https://github.com/{repository}/actions/workflows/release.yml\n\
         Automatic reconciliation verifies the existing tag and retries eligible publication at\n  \
         https://github.com/{repository}/actions/workflows/release-recovery.yml\n\
         Preserve the immutable tag and review the recovery summary for the failed prerequisite."
    )
}

/// Split orphans into the tag being released right now and leftovers from earlier runs.
fn partition_orphans(missing: Vec<String>, release_tag: Option<&str>) -> (Vec<String>, Vec<String>) {
    match release_tag {
        Some(tag) => missing.into_iter().partition(|missing| missing == tag),
        None => (Vec::new(), missing),
    }
}

fn is_numeric_version_tag(tag: &str) -> bool {
    let Some(version) = tag.strip_prefix('v') else {
        return false;
    };
    let components: Vec<_> = version.split('.').collect();
    components.len() == 3
        && components.iter().all(|part| {
            !part.is_empty()
                && (*part == "0" || !part.starts_with('0'))
                && part.bytes().all(|byte| byte.is_ascii_digit())
        })
}

fn allow_pending_release(tags: &str, missing: &mut Vec<String>, tag: &str) -> Result<bool, String> {
    // The tags are in ascending Git version order.
    if tags.lines().rev().find(|tag| is_numeric_version_tag(tag)) != Some(tag) {
        return Err(format!("pending release {tag} is not the newest version tag"));
    }
    let before = missing.len();
    missing.retain(|missing_tag| missing_tag.as_str() != tag);
    Ok(missing.len() < before)
}

fn check(
    repository: &str,
    default_branch: &str,
    release_tag: Option<&str>,
    release_state: &str,
    fail_on_historical: bool,
    pending_release_tag: Option<&str>,
) -> Result<(), String> {
    let merged_ref = format!("origin/{default_branch}");
    let tags = command_output(
        "git",
        &[
            "tag",
            "--merged",
            &merged_ref,
            "--sort=v:refname",
            "--list",
            "v*",
        ],
    )?;
    if tags.trim().is_empty() {
        return Err(format!("no version tags found on {merged_ref}"));
    }
    let mut args = vec!["scripts/list-published-release-tags.mjs", repository];
    let merged_tags = tags.lines().filter(|tag| is_numeric_version_tag(tag)).collect::<Vec<_>>().join(",");
    if let Some(tag) = release_tag {
        if !tags.lines().any(|merged_tag| merged_tag == tag) {
            return Err(format!("release tag {tag} is not merged into {merged_ref}"));
        }
        args.extend([tag, release_state]);
    } else {
        args.extend(["--merged-tags", &merged_tags]);
    }
    let releases = command_output("node", &args)?;
    let mut missing = missing_releases(&tags, &releases);
    let pending = match pending_release_tag {
        Some(tag) => allow_pending_release(&tags, &mut missing, tag)?,
        None => false,
    };
    let (current, historical) = partition_orphans(missing, release_tag);

    if !historical.is_empty() {
        let report = format!(
            "pre-existing tags without a GitHub Release:\n{}\n{}",
            historical.join("\n"),
            remediation(repository)
        );
        if fail_on_historical {
            return Err(report);
        }
        println!("Warning: {report}");
    }

    if !current.is_empty() {
        return Err(format!(
            "the version being released has no GitHub Release:\n{}\n{}",
            current.join("\n"),
            remediation(repository)
        ));
    }

    if pending {
        println!(
            "The newest tag is awaiting publication. All other version tags have GitHub Releases."
        );
    } else if historical.is_empty() {
        println!(
            "Verified that all {} default-branch version tags have GitHub Releases",
            tags.lines().count()
        );
    }
    Ok(())
}

fn main() {
    let repository = get_arg("repository")
        .or_else(|| env::var("GITHUB_REPOSITORY").ok())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| {
            eprintln!("Error: --repository or GITHUB_REPOSITORY is required");
            exit(2);
        });
    let default_branch = get_arg("default-branch").unwrap_or_else(|| "main".to_string());
    let release_tag = get_arg("release-version")
        .filter(|value| !value.is_empty())
        .map(|version| format!("v{}", version.trim_start_matches('v')));
    let release_state = get_arg("release-state");
    if release_state
        .as_deref()
        .is_some_and(|state| release_tag.is_none() || !matches!(state, "published" | "stable"))
    {
        eprintln!("Error: --release-state published|stable requires --release-version");
        exit(2);
    }
    let fail_on_historical = match get_arg("historical-orphans").as_deref() {
        None | Some("error") => true,
        Some("warn") => false,
        Some(mode) => {
            eprintln!("Error: unknown --historical-orphans mode: {mode} (expected error or warn)");
            exit(2);
        }
    };
    let pending_release_tag = get_arg("pending-release-tag");
    if pending_release_tag.is_some()
        && (!matches!(env::var("GITHUB_EVENT_NAME").as_deref(), Ok("schedule"))
            || release_tag.is_some()
            || !fail_on_historical)
    {
        eprintln!("Error: --pending-release-tag requires strict scheduled reconciliation");
        exit(2);
    }

    if let Err(error) = check(
        &repository,
        &default_branch,
        release_tag.as_deref(),
        release_state.as_deref().unwrap_or("published"),
        fail_on_historical,
        pending_release_tag.as_deref(),
    ) {
        eprintln!("Error: {error}");
        exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::{allow_pending_release, missing_releases, partition_orphans, remediation};

    #[test]
    fn scheduled_allowance_applies_only_to_the_newest_numeric_tag() {
        let tags = "v1.9.0\nv1.10.0\nv1.11.0-rc.1\n";
        let mut missing = missing_releases(tags, "");
        assert!(allow_pending_release(tags, &mut missing, "v1.9.0").is_err());
        assert!(allow_pending_release(tags, &mut missing, "v1.11.0-rc.1").is_err());
        assert!(allow_pending_release(tags, &mut missing, "v1.10.0").unwrap());
        assert_eq!(missing, vec!["v1.9.0", "v1.11.0-rc.1"]);
        assert!(!allow_pending_release(tags, &mut missing, "v1.10.0").unwrap());
    }

    #[test]
    fn scopes_the_current_release_apart_from_earlier_orphans() {
        let missing = vec!["v0.56.0".to_string(), "v0.58.0".to_string()];

        let (current, historical) = partition_orphans(missing, Some("v0.58.0"));

        assert_eq!(current, vec!["v0.58.0"]);
        assert_eq!(historical, vec!["v0.56.0"]);
    }

    #[test]
    fn treats_every_orphan_as_historical_without_a_release_version() {
        let missing = vec!["v0.56.0".to_string()];

        let (current, historical) = partition_orphans(missing, None);

        assert!(current.is_empty());
        assert_eq!(historical, vec!["v0.56.0"]);
    }

    #[test]
    fn remediation_links_automatic_recovery_and_preserves_immutable_tags() {
        let message = remediation("owner/project");

        assert!(message.contains("https://github.com/owner/project/actions/workflows/release.yml"));
        assert!(message.contains("Automatic reconciliation verifies the existing tag"));
        assert!(
            message.contains("https://github.com/owner/project/actions/workflows/release-recovery.yml")
        );
        assert!(message.contains("Preserve the immutable tag"));
    }

    #[test]
    fn reports_every_tag_without_a_release() {
        let tags = "v0.3.0\nv0.9.0\nv0.10.0\nv0.42.0\n";
        let releases = "v0.42.0\nv0.3.0\n";

        assert_eq!(missing_releases(tags, releases), vec!["v0.9.0", "v0.10.0"]);
    }

    #[test]
    fn accepts_complete_release_sets_regardless_of_order() {
        let tags = "v0.9.0\nv0.10.0\n";
        let releases = "v0.10.0\nv0.9.0\n";

        assert!(missing_releases(tags, releases).is_empty());
    }
}
