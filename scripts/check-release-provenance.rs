#!/usr/bin/env rust-script
//! Verify that every published release artifact is built from the release tag commit.
//!
//! The release automation creates the `chore: release vX.Y.Z` commit *after* the run
//! started, so `github.sha` still points at the previous merge commit. Anything that
//! derives provenance from the workflow context therefore labels the image with the
//! wrong revision (issue #191). This guard re-resolves the annotated tag and compares
//! the commit against the published image configs, the release checksum files, and the
//! build provenance attestations of the downloadable archives.
//!
//! Publishing is dispatched at the immutable tag, so provenance must name the
//! exact tag ref and commit. The pre-release merge commit is never acceptable.
//!
//! Usage:
//!   rust-script scripts/check-release-provenance.rs \
//!     --release-version 0.77.0 \
//!     [--expected-commit <sha>] \
//!     [--repository owner/name] \
//!     [--image ghcr.io/owner/name:0.77.0]... [--match-image-indexes] \
//!     [--asset-dir dist] [--require-complete-assets]
//!
//! ```cargo
//! [dependencies]
//! serde_json = "1.0.154"
//! ```

use serde_json::Value;
use std::collections::BTreeSet;
use std::env;
use std::fs;
use std::path::Path;
use std::process::{self, Command};

#[path = "release-asset-names.rs"]
mod release_asset_names;
#[path = "release-image-index.rs"]
mod release_image_index;

const REQUIRED_PLATFORMS: [&str; 2] = ["linux/amd64", "linux/arm64"];
const REVISION_LABEL: &str = "org.opencontainers.image.revision";
const VERSION_LABEL: &str = "org.opencontainers.image.version";

#[derive(Debug, Default)]
struct Options {
    release_version: String,
    expected_commit: Option<String>,
    repository: Option<String>,
    images: Vec<String>,
    match_image_indexes: bool,
    asset_dirs: Vec<String>,
    require_complete_assets: bool,
    /// Checksum-only mode for offline reproduction; publication guards never set it.
    skip_attestations: bool,
}

fn parse_arguments(arguments: &[String]) -> Result<Options, String> {
    let mut options = Options::default();
    let mut index = 0;
    while index < arguments.len() {
        let flag = arguments[index].as_str();
        let value = || {
            arguments
                .get(index + 1)
                .cloned()
                .ok_or_else(|| format!("{flag} requires a value"))
        };
        match flag {
            "--release-version" => options.release_version = value()?,
            "--expected-commit" => options.expected_commit = Some(value()?),
            "--repository" => options.repository = Some(value()?),
            "--image" => options.images.push(value()?),
            "--asset-dir" => options.asset_dirs.push(value()?),
            "--match-image-indexes" => {
                options.match_image_indexes = true;
                index += 1;
                continue;
            }
            "--require-complete-assets" => {
                options.require_complete_assets = true;
                index += 1;
                continue;
            }
            "--skip-attestations" => {
                options.skip_attestations = true;
                index += 1;
                continue;
            }
            other => return Err(format!("unknown argument: {other}")),
        }
        index += 2;
    }

    if options.release_version.is_empty() {
        return Err("--release-version is required".to_string());
    }
    if options.require_complete_assets && options.asset_dirs.is_empty() {
        return Err("--require-complete-assets requires --asset-dir".to_string());
    }
    if options.match_image_indexes && options.images.len() < 2 {
        return Err("--match-image-indexes requires at least two images".to_string());
    }
    if let Some(commit) = &options.expected_commit {
        if !is_commit_sha(commit) {
            return Err(format!(
                "--expected-commit is not a full commit SHA: {commit}"
            ));
        }
    }
    Ok(options)
}

fn is_commit_sha(candidate: &str) -> bool {
    candidate.len() == 40 && candidate.bytes().all(|byte| byte.is_ascii_hexdigit())
}

/// `docker buildx imagetools inspect --format '{{json .Image}}'` returns a single image
/// config for a one-platform reference and a platform-keyed map for a manifest list.
fn labels_by_platform(raw_image: &str) -> Result<Vec<(String, Value)>, String> {
    let parsed: Value = serde_json::from_str(raw_image)
        .map_err(|error| format!("invalid image config JSON: {error}"))?;

    let configs: Vec<(String, Value)> = match &parsed {
        Value::Object(fields) if fields.contains_key("config") || fields.contains_key("rootfs") => {
            vec![("single".to_string(), parsed.clone())]
        }
        Value::Object(fields) => fields
            .iter()
            .map(|(platform, config)| (platform.clone(), config.clone()))
            .collect(),
        _ => return Err("image config is not a JSON object".to_string()),
    };

    if configs.is_empty() {
        return Err("image config contains no platforms".to_string());
    }
    Ok(configs)
}

fn label_value(config: &Value, label: &str) -> Option<String> {
    config
        .get("config")
        .and_then(|inner| inner.get("Labels").or_else(|| inner.get("labels")))
        .and_then(|labels| labels.get(label))
        .and_then(Value::as_str)
        .map(str::to_string)
}

fn verify_image_labels(
    image: &str,
    raw_image: &str,
    expected_commit: &str,
    release_version: &str,
) -> Result<Vec<String>, String> {
    let configs = labels_by_platform(raw_image)?;
    let mut failures = Vec::new();
    let mut checked = Vec::new();

    for (platform, config) in &configs {
        match label_value(config, REVISION_LABEL) {
            Some(revision) if revision == expected_commit => {}
            Some(revision) => failures.push(format!(
                "{image} ({platform}) has {REVISION_LABEL}={revision}, expected {expected_commit}"
            )),
            None => failures.push(format!(
                "{image} ({platform}) has no {REVISION_LABEL} label"
            )),
        }
        match label_value(config, VERSION_LABEL) {
            Some(version) if version == release_version => {}
            Some(version) => failures.push(format!(
                "{image} ({platform}) has {VERSION_LABEL}={version}, expected {release_version}"
            )),
            None => failures.push(format!("{image} ({platform}) has no {VERSION_LABEL} label")),
        }
        checked.push(platform.clone());
    }

    // A manifest list must carry every runnable platform; a single-platform response
    // means the published tag lost its multi-arch index.
    if checked.iter().any(|platform| platform == "single") {
        failures.push(format!("{image} is not a multi-platform manifest list"));
    } else {
        let present: BTreeSet<&str> = checked.iter().map(String::as_str).collect();
        for required in REQUIRED_PLATFORMS {
            if !present.contains(required) {
                failures.push(format!("{image} is missing platform {required}"));
            }
        }
    }

    if failures.is_empty() {
        Ok(checked)
    } else {
        Err(failures.join("\n"))
    }
}

/// Checksum files must reference the assets by the name a consumer actually gets from
/// `gh release download`, which is flat. A `dist/` prefix makes `sha256sum -c` fail with
/// "No such file or directory" even though the digests are correct.
fn verify_checksum_paths(file_name: &str, contents: &str) -> Result<Vec<String>, String> {
    let mut names = Vec::new();
    let mut failures = Vec::new();
    for line in contents.lines().filter(|line| !line.trim().is_empty()) {
        let path = match line.split_once("  ") {
            Some((digest, path)) if digest.len() == 64 => path.trim(),
            _ => {
                failures.push(format!("{file_name}: unparsable checksum line: {line}"));
                continue;
            }
        };
        if path.contains('/') || path.contains('\\') {
            failures.push(format!(
                "{file_name}: checksum entry must use the published flat file name, found {path}"
            ));
            continue;
        }
        names.push(path.to_string());
    }

    if names.is_empty() && failures.is_empty() {
        failures.push(format!("{file_name}: contains no checksum entries"));
    }

    if failures.is_empty() {
        Ok(names)
    } else {
        Err(failures.join("\n"))
    }
}

/// `gh attestation verify --format json` nests the resolved source commit inside the
/// SLSA build definition. The exact path moved between predicate versions, so collect
/// every `gitCommit` digest the document carries instead of hard-coding one path.
fn git_commits_in_attestation(raw_json: &str) -> Result<BTreeSet<String>, String> {
    let parsed: Value = serde_json::from_str(raw_json)
        .map_err(|error| format!("invalid attestation JSON: {error}"))?;
    let mut commits = BTreeSet::new();
    collect_git_commits(&parsed, &mut commits);
    Ok(commits)
}

fn commits_summary(commits: &BTreeSet<String>) -> String {
    if commits.is_empty() {
        "<none>".to_string()
    } else {
        commits.iter().cloned().collect::<Vec<_>>().join(", ")
    }
}

fn collect_git_commits(value: &Value, commits: &mut BTreeSet<String>) {
    match value {
        Value::Object(fields) => {
            for (key, child) in fields {
                if key == "gitCommit" {
                    if let Some(commit) = child.as_str() {
                        commits.insert(commit.to_string());
                    }
                }
                collect_git_commits(child, commits);
            }
        }
        Value::Array(items) => items
            .iter()
            .for_each(|item| collect_git_commits(item, commits)),
        _ => {}
    }
}

fn run(command: &mut Command, description: &str) -> Result<String, String> {
    let output = command
        .output()
        .map_err(|error| format!("failed to run {description}: {error}"))?;
    if !output.status.success() {
        return Err(format!(
            "{description} failed: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    String::from_utf8(output.stdout)
        .map_err(|error| format!("{description} returned non-UTF-8 output: {error}"))
}

/// Only the exact release commit is acceptable; no predecessor exception.
fn attested_commit_is_acceptable(
    commits: &BTreeSet<String>,
    expected: &str,
    _parent: Option<&str>,
) -> bool {
    commits.contains(expected)
}

fn resolve_tag_commit(release_version: &str) -> Result<String, String> {
    // `^{commit}` peels annotated tags, which point at a tag object rather than a commit.
    let reference = format!("refs/tags/v{release_version}^{{commit}}");
    let commit = run(
        Command::new("git").args(["rev-parse", &reference]),
        &format!("git rev-parse {reference}"),
    )?;
    let commit = commit.trim().to_string();
    if is_commit_sha(&commit) {
        Ok(commit)
    } else {
        Err(format!("{reference} did not resolve to a commit: {commit}"))
    }
}

fn inspect_image_config(image: &str) -> Result<String, String> {
    run(
        Command::new("docker").args([
            "buildx",
            "imagetools",
            "inspect",
            image,
            "--format",
            "{{json .Image}}",
        ]),
        &format!("docker buildx imagetools inspect {image}"),
    )
}

fn immutable_image_reference(image: &str, digest: &str) -> Result<String, String> {
    let repository = image
        .split_once('@')
        .map(|(repository, _)| repository)
        .or_else(|| image.rsplit_once(':').map(|(repository, _)| repository))
        .filter(|repository| repository.contains('/'))
        .ok_or_else(|| format!("Expected a qualified image reference with a tag or digest: {image}"))?;
    Ok(format!("{repository}@{digest}"))
}

fn read_image_digest(image: &str) -> Result<String, String> {
    let raw = run(
        Command::new("docker").args([
            "buildx", "imagetools", "inspect", image, "--format", "{{json .Manifest}}",
        ]),
        &format!("docker buildx imagetools inspect {image}"),
    )?;
    release_image_index::manifest_digest(&raw).map_err(|error| format!("{image}: {error}"))
}

fn image_index_mismatches(indexes: &[(&str, String)]) -> Vec<String> {
    let Some(((first_image, first_digest), rest)) = indexes.split_first() else {
        return Vec::new();
    };
    rest.iter()
        .filter(|(_, digest)| digest != first_digest)
        .map(|(image, digest)| {
            format!("Container index digest differs between {first_image} ({first_digest}) and {image} ({digest})")
        })
        .collect()
}

fn attestation_json(
    artifact: &Path,
    repository: &str,
    version: &str,
    commit: &str,
) -> Result<String, String> {
    run(
        Command::new("gh").args([
            "attestation",
            "verify",
            &artifact.to_string_lossy(),
            "--repo",
            repository,
            "--source-ref",
            &format!("refs/tags/v{version}"),
            "--source-digest",
            commit,
            "--format",
            "json",
        ]),
        &format!("gh attestation verify {}", artifact.display()),
    )
}

fn sorted_dir_entries(directory: &str) -> Result<Vec<std::path::PathBuf>, String> {
    let mut entries: Vec<_> = fs::read_dir(directory)
        .map_err(|error| format!("failed to read {directory}: {error}"))?
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .collect();
    entries.sort();
    Ok(entries)
}

fn missing_complete_assets(version: &str, paths: &[std::path::PathBuf]) -> Vec<String> {
    let names: BTreeSet<_> = paths
        .iter()
        .filter_map(|path| path.file_name().and_then(|name| name.to_str()))
        .collect();
    release_asset_names::required_release_assets(version)
        .into_iter()
        .filter(|name| !names.contains(name.as_str()))
        .collect()
}

fn main() {
    let arguments: Vec<String> = env::args().skip(1).collect();
    let options = match parse_arguments(&arguments) {
        Ok(options) => options,
        Err(error) => {
            eprintln!("Error: {error}");
            eprintln!(
                "Usage: check-release-provenance.rs --release-version <version> \
                 [--expected-commit <sha>] [--repository <owner/name>] \
                 [--image <reference>]... [--match-image-indexes] \
                 [--asset-dir <directory>] [--require-complete-assets]"
            );
            process::exit(2);
        }
    };

    let mut failures: Vec<String> = Vec::new();

    let expected_commit = match &options.expected_commit {
        Some(commit) => {
            // Even when the caller supplies the commit, re-resolve the annotated tag when a
            // checkout is available so the guard cannot be fooled by a stale workflow output.
            if let Ok(resolved) = resolve_tag_commit(&options.release_version) {
                if &resolved != commit {
                    failures.push(format!(
                        "v{} resolves to {resolved}, but the release run reported {commit}",
                        options.release_version
                    ));
                }
            }
            commit.clone()
        }
        None => match resolve_tag_commit(&options.release_version) {
            Ok(commit) => commit,
            Err(error) => {
                eprintln!("Error: {error}");
                process::exit(1);
            }
        },
    };

    println!(
        "Release v{} must be built from {expected_commit}",
        options.release_version
    );

    let mut image_indexes = Vec::new();
    for image in &options.images {
        let reference = if options.match_image_indexes {
            match read_image_digest(image).and_then(|digest| {
                let reference = immutable_image_reference(image, &digest)?;
                image_indexes.push((image.as_str(), digest));
                Ok(reference)
            }) {
                Ok(reference) => reference,
                Err(error) => {
                    failures.push(error);
                    continue;
                }
            }
        } else {
            image.clone()
        };
        match inspect_image_config(&reference).and_then(|raw| {
            verify_image_labels(image, &raw, &expected_commit, &options.release_version)
        }) {
            Ok(platforms) => println!("Verified {image} ({})", platforms.join(", ")),
            Err(error) => failures.push(error),
        }
    }
    failures.extend(image_index_mismatches(&image_indexes));

    for directory in &options.asset_dirs {
        let entries = match sorted_dir_entries(directory) {
            Ok(entries) => entries,
            Err(error) => {
                failures.push(error);
                continue;
            }
        };

        if options.require_complete_assets {
            for name in missing_complete_assets(&options.release_version, &entries) {
                failures.push(format!("{directory} is missing the required release asset {name}"));
            }
        }

        for path in &entries {
            let file_name = path
                .file_name()
                .map(|name| name.to_string_lossy().to_string())
                .unwrap_or_default();

            if file_name.ends_with(".sha256") {
                match fs::read_to_string(path)
                    .map_err(|error| format!("failed to read {file_name}: {error}"))
                    .and_then(|contents| verify_checksum_paths(&file_name, &contents))
                {
                    Ok(names) => println!("Verified {file_name} lists {}", names.join(", ")),
                    Err(error) => failures.push(error),
                }
            }

            if options.skip_attestations {
                continue;
            }

            let Some(repository) = options.repository.as_deref() else {
                failures.push(format!(
                    "--repository is required to verify the attestation of {file_name}"
                ));
                continue;
            };

            match attestation_json(path, repository, &options.release_version, &expected_commit)
                .and_then(|raw| git_commits_in_attestation(&raw))
            {
                Ok(commits) if attested_commit_is_acceptable(&commits, &expected_commit, None) => {
                    println!("Verified {file_name} attests {}", commits_summary(&commits))
                }
                Ok(commits) => failures.push(format!(
                    "{file_name} attests source commit(s) {}, expected {expected_commit}{}",
                    commits_summary(&commits),
                    String::new()
                )),
                Err(error) => failures.push(error),
            }
        }
    }

    if failures.is_empty() {
        println!("All published artifacts point at the release tag commit");
    } else {
        for failure in &failures {
            eprintln!("Error: {failure}");
        }
        process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn image_config(revision: &str, version: &str) -> String {
        format!(
            r#"{{
              "linux/amd64": {{"config": {{"Labels": {{"org.opencontainers.image.revision": "{revision}", "org.opencontainers.image.version": "{version}"}}}}}},
              "linux/arm64": {{"config": {{"Labels": {{"org.opencontainers.image.revision": "{revision}", "org.opencontainers.image.version": "{version}"}}}}}}
            }}"#
        )
    }

    const TAG_COMMIT: &str = "c36818b5386486ab74b88740f683076e4015c750";
    const PREVIOUS_MERGE: &str = "5d12735630a9d5168e2472e54367ce59dfa86dcb";

    #[test]
    fn accepts_images_labeled_with_the_tag_commit() {
        let raw = image_config(TAG_COMMIT, "0.77.0");
        let platforms = verify_image_labels("example:0.77.0", &raw, TAG_COMMIT, "0.77.0").unwrap();
        assert_eq!(platforms, vec!["linux/amd64", "linux/arm64"]);
    }

    #[test]
    fn rejects_the_pre_release_merge_commit_recorded_for_v0_77_0() {
        let raw = image_config(PREVIOUS_MERGE, "0.77.0");
        let error = verify_image_labels("example:0.77.0", &raw, TAG_COMMIT, "0.77.0").unwrap_err();
        assert!(error.contains(PREVIOUS_MERGE), "{error}");
        assert!(error.contains(TAG_COMMIT), "{error}");
    }

    #[test]
    fn rejects_images_without_a_revision_label() {
        let raw = r#"{"linux/amd64": {"config": {"Labels": {}}}, "linux/arm64": {"config": {"Labels": {}}}}"#;
        let error = verify_image_labels("example:0.77.0", raw, TAG_COMMIT, "0.77.0").unwrap_err();
        assert!(
            error.contains("no org.opencontainers.image.revision label"),
            "{error}"
        );
    }

    #[test]
    fn rejects_a_version_label_that_disagrees_with_the_release() {
        let raw = image_config(TAG_COMMIT, "0.76.0");
        let error = verify_image_labels("example:0.77.0", &raw, TAG_COMMIT, "0.77.0").unwrap_err();
        assert!(error.contains("expected 0.77.0"), "{error}");
    }

    #[test]
    fn rejects_a_single_platform_image() {
        let raw = format!(
            r#"{{"config": {{"Labels": {{"org.opencontainers.image.revision": "{TAG_COMMIT}", "org.opencontainers.image.version": "0.77.0"}}}}, "rootfs": {{}}}}"#
        );
        let error = verify_image_labels("example:0.77.0", &raw, TAG_COMMIT, "0.77.0").unwrap_err();
        assert!(
            error.contains("not a multi-platform manifest list"),
            "{error}"
        );
    }

    #[test]
    fn rejects_a_manifest_list_missing_arm64() {
        let raw = format!(
            r#"{{"linux/amd64": {{"config": {{"Labels": {{"org.opencontainers.image.revision": "{TAG_COMMIT}", "org.opencontainers.image.version": "0.77.0"}}}}}}}}"#
        );
        let error = verify_image_labels("example:0.77.0", &raw, TAG_COMMIT, "0.77.0").unwrap_err();
        assert!(error.contains("missing platform linux/arm64"), "{error}");
    }

    #[test]
    fn accepts_checksum_files_that_use_flat_names() {
        let contents = format!(
            "{}  link-assistant-router-0.77.0-linux-arm64.tar.gz\n{}  link-assistant-router-0.77.0-linux-arm64.cdx.json\n",
            "a".repeat(64),
            "b".repeat(64)
        );
        let names = verify_checksum_paths("release.sha256", &contents).unwrap();
        assert_eq!(names.len(), 2);
    }

    #[test]
    fn rejects_checksum_files_that_keep_the_dist_prefix() {
        let contents = format!(
            "{}  dist/link-assistant-router-0.77.0-arm64.tar.gz\n",
            "a".repeat(64)
        );
        let error = verify_checksum_paths("release.sha256", &contents).unwrap_err();
        assert!(error.contains("flat file name"), "{error}");
        assert!(error.contains("dist/"), "{error}");
    }

    #[test]
    fn rejects_empty_checksum_files() {
        let error = verify_checksum_paths("release.sha256", "\n").unwrap_err();
        assert!(error.contains("no checksum entries"), "{error}");
    }

    #[test]
    fn finds_the_source_commit_in_a_slsa_attestation() {
        let raw = format!(
            r#"[{{"verificationResult": {{"statement": {{"predicate": {{"buildDefinition": {{
              "resolvedDependencies": [{{"uri": "git+https://github.com/link-assistant/router@refs/tags/v0.77.0", "digest": {{"gitCommit": "{TAG_COMMIT}"}}}}]
            }}}}}}}}}}]"#
        );
        let commits = git_commits_in_attestation(&raw).unwrap();
        assert!(commits.contains(TAG_COMMIT));
    }

    fn commit_set(commits: &[&str]) -> BTreeSet<String> {
        commits.iter().map(|commit| commit.to_string()).collect()
    }

    #[test]
    fn accepts_an_attestation_naming_the_release_commit_itself() {
        let commits = commit_set(&[TAG_COMMIT]);
        assert!(attested_commit_is_acceptable(
            &commits,
            TAG_COMMIT,
            Some(PREVIOUS_MERGE)
        ));
    }

    /// The v0.83.0 regression: `attest-build-provenance` records `github.sha`, which is
    /// the commit the release commit was built on top of.
    #[test]
    fn rejects_an_attestation_naming_the_release_commits_parent() {
        let commits = commit_set(&[PREVIOUS_MERGE]);
        assert!(!attested_commit_is_acceptable(
            &commits,
            TAG_COMMIT,
            Some(PREVIOUS_MERGE)
        ));
    }

    #[test]
    fn rejects_an_attestation_naming_an_unrelated_commit() {
        let unrelated = "f".repeat(40);
        let commits = commit_set(&[unrelated.as_str()]);
        assert!(!attested_commit_is_acceptable(
            &commits,
            TAG_COMMIT,
            Some(PREVIOUS_MERGE)
        ));
    }

    /// Without a checkout the parent cannot be resolved, so only the exact release
    /// commit is acceptable — the guard must not degrade into accepting anything.
    #[test]
    fn rejects_the_parent_when_no_parent_could_be_resolved() {
        let commits = commit_set(&[PREVIOUS_MERGE]);
        assert!(!attested_commit_is_acceptable(&commits, TAG_COMMIT, None));
    }

    #[test]
    fn rejects_an_attestation_with_no_source_commit_at_all() {
        assert!(!attested_commit_is_acceptable(
            &BTreeSet::new(),
            TAG_COMMIT,
            Some(PREVIOUS_MERGE)
        ));
    }

    #[test]
    fn summarises_missing_commits_as_none() {
        assert_eq!(commits_summary(&BTreeSet::new()), "<none>");
        assert_eq!(commits_summary(&commit_set(&[TAG_COMMIT])), TAG_COMMIT);
    }

    #[test]
    fn reports_attestations_without_any_source_commit() {
        let commits = git_commits_in_attestation(r#"[{"verificationResult": {}}]"#).unwrap();
        assert!(commits.is_empty());
    }

    #[test]
    fn parses_repeated_image_and_asset_arguments() {
        let arguments: Vec<String> = [
            "--release-version",
            "0.77.0",
            "--expected-commit",
            TAG_COMMIT,
            "--image",
            "ghcr.io/link-assistant/router:0.77.0",
            "--image",
            "konard/link-assistant-router:0.77.0",
            "--match-image-indexes",
            "--asset-dir",
            "dist",
            "--require-complete-assets",
        ]
        .iter()
        .map(|value| value.to_string())
        .collect();
        let options = parse_arguments(&arguments).unwrap();
        assert_eq!(options.images.len(), 2);
        assert_eq!(options.asset_dirs, vec!["dist".to_string()]);
        assert_eq!(options.expected_commit.as_deref(), Some(TAG_COMMIT));
        assert!(options.require_complete_assets);
        assert!(options.match_image_indexes);
    }

    #[test]
    fn image_verification_pins_the_index_from_the_selected_registry() {
        let digest = format!("sha256:{}", "a".repeat(64));
        let raw = format!(r#"{{"digest":"{digest}"}}"#);
        assert_eq!(release_image_index::manifest_digest(&raw), Ok(digest.clone()));
        assert!(release_image_index::manifest_digest(r#"{"digest":"sha256:abc"}"#).is_err());
        let tagged = "ghcr.io/link-assistant/router:1.31.2";
        let expected = format!("ghcr.io/link-assistant/router@{digest}");
        assert_eq!(immutable_image_reference(tagged, &digest), Ok(expected.clone()));
        assert_eq!(immutable_image_reference(&expected, &digest), Ok(expected));
    }

    #[test]
    fn equal_labels_do_not_make_different_mirror_indexes_interchangeable() {
        let ghcr = "ghcr.io/link-assistant/router:1.31.2";
        let docker_hub = "docker.io/konard/link-assistant-router:1.31.2";
        let digest = format!("sha256:{}", "a".repeat(64));
        let mut indexes = [(ghcr, digest.clone()), (docker_hub, digest)];
        assert!(image_index_mismatches(&indexes).is_empty());
        indexes[1].1 = format!("sha256:{}", "b".repeat(64));
        let failures = image_index_mismatches(&indexes);
        assert_eq!(failures.len(), 1);
        assert!(failures[0].contains(ghcr));
        assert!(failures[0].contains(docker_hub));
    }

    #[test]
    fn a_partial_download_cannot_verify_a_complete_release() {
        let version = "1.31.2";
        let mut paths: Vec<_> = release_asset_names::required_release_assets(version)
            .into_iter()
            .map(|name| Path::new("published").join(name))
            .collect();
        assert!(missing_complete_assets(version, &paths).is_empty());
        let missing = paths.pop().unwrap();
        assert_eq!(
            missing_complete_assets(version, &paths),
            [missing.file_name().unwrap().to_str().unwrap().to_string()]
        );
    }

    #[test]
    fn rejects_a_short_expected_commit() {
        let arguments: Vec<String> = [
            "--release-version",
            "0.77.0",
            "--expected-commit",
            "c36818b",
        ]
        .iter()
        .map(|value| value.to_string())
        .collect();
        let error = parse_arguments(&arguments).unwrap_err();
        assert!(error.contains("full commit SHA"), "{error}");
    }
}
