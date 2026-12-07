#!/usr/bin/env rust-script
//! Check if a release is needed based on changelog fragments and version state
//!
//! This script checks:
//! 1. If there are changelog fragments to process
//! 2. If the current version has already been published to crates.io
//! 3. If the corresponding public images, npm and PyPI packages, and GitHub assets exist
//!
//! IMPORTANT: This script checks external release artifacts, NOT git tags.
//! This is critical because:
//! - Git tags can exist without the package being published
//! - GitHub releases create tags but do not publish to crates.io or Docker Hub
//! - A crates.io publish can succeed while later Docker/GitHub release steps fail
//!
//! Supports both single-language and multi-language repository structures:
//! - Single-language: Cargo.toml in repository root
//! - Multi-language: Cargo.toml in rust/ subfolder
//!
//! Usage: rust-script scripts/check-release-needed.rs [--rust-root <path>]
//!
//! Environment variables:
//!   - HAS_FRAGMENTS: 'true' if changelog fragments exist (from get-bump-type.rs)
//!   - DOCKERHUB_IMAGE: Docker Hub image name to verify (default: konard/link-assistant-router)
//!   - GITHUB_REPOSITORY: GitHub repository to verify (for example: link-assistant/router)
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
use serde_json::Value;
use std::env;
use std::fs;
use std::path::Path;
use std::process::Command;
use std::process::exit;
use std::time::Duration;

#[path = "release-status.rs"]
mod release_status;
#[path = "release-asset-names.rs"]
mod release_asset_names;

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

fn get_dockerhub_image() -> String {
    get_arg("dockerhub-image")
        .or_else(|| get_arg("docker-hub-image"))
        .unwrap_or_else(|| "konard/link-assistant-router".to_string())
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

fn get_crate_name(cargo_toml_path: &str) -> Result<String, String> {
    let content = fs::read_to_string(cargo_toml_path)
        .map_err(|e| format!("Failed to read {}: {}", cargo_toml_path, e))?;

    let re = Regex::new(r#"(?m)^name\s*=\s*"([^"]+)""#).unwrap();

    if let Some(caps) = re.captures(&content) {
        Ok(caps.get(1).unwrap().as_str().to_string())
    } else {
        Err(format!("Could not find name in {}", cargo_toml_path))
    }
}

fn registry_record(url: &str, headers: &[(&str, &str)]) -> Result<Option<Value>, String> {
    read_registry_record(url, headers, None)
}

fn confirms_oci_manifest_absence(body: &Value) -> bool {
    body["errors"].as_array().is_some_and(|errors| {
        !errors.is_empty() && errors.iter().all(|error| error["code"] == "MANIFEST_UNKNOWN")
    })
}

fn read_registry_record(
    url: &str,
    headers: &[(&str, &str)],
    confirm_absence: Option<fn(&Value) -> bool>,
) -> Result<Option<Value>, String> {
    let agent = ureq::Agent::new_with_config(
        ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(30)))
            .max_redirects(0)
            .http_status_as_error(false)
            .build(),
    );
    let response = || {
        let mut request = agent
            .get(url)
            .header("User-Agent", "link-assistant-router-release-check");
        for &(name, value) in headers {
            request = request.header(name, value);
        }
        request.call()
    };
    for delay in [Some(1), Some(2), None] {
        let diagnostic = match response() {
            Ok(mut response) => match response.status().as_u16() {
                200 => match response.body_mut().read_to_vec() {
                    Ok(bytes) => {
                        return serde_json::from_slice(&bytes)
                            .map(Some)
                            .map_err(|error| format!("{url} returned invalid JSON: {error}"));
                    }
                    Err(error) => format!("{url} returned an unreadable response: {error}"),
                },
                404 => {
                    if let Some(confirm) = confirm_absence {
                        let bytes = response.body_mut().read_to_vec()
                            .map_err(|error| format!("{url} returned an unreadable absence response: {error}"))?;
                        let detail = serde_json::from_slice(&bytes)
                            .map_err(|error| format!("{url} returned invalid absence metadata: {error}"))?;
                        if !confirm(&detail) {
                            return Err(format!("{url} did not confirm the requested manifest was absent"));
                        }
                    }
                    return Ok(None);
                }
                status if matches!(status, 429 | 500..=599)
                    || (status == 403
                        && (response.headers().contains_key("retry-after")
                            || response.headers().get("x-ratelimit-remaining").is_some_and(|value| value == "0"))) =>
                {
                    format!("{url} returned HTTP {status}")
                }
                status => return Err(format!("{url} returned HTTP {status}")),
            },
            Err(error) => format!("{url} could not be read: {error}"),
        };
        let Some(delay) = delay else {
            return Err(diagnostic);
        };
        eprintln!("{diagnostic}. Retrying in {delay}s.");
        std::thread::sleep(Duration::from_secs(delay));
    }
    unreachable!("the last registry attempt has no retry delay")
}

fn crate_published(record: Option<Value>, crate_name: &str, version: &str) -> Result<bool, String> {
    let Some(record) = record else {
        return Ok(false);
    };
    let release = &record["version"];
    if release["crate"] != crate_name || release["num"] != version || release["yanked"] != false {
        return Err(format!("crates.io did not return the exact non-yanked {crate_name} {version}"));
    }
    Ok(true)
}

fn check_version_on_crates_io(crate_name: &str, version: &str) -> Result<bool, String> {
    let url = format!("https://crates.io/api/v1/crates/{crate_name}/{version}");
    crate_published(registry_record(&url, &[])?, crate_name, version)
}

fn split_docker_image(image: &str) -> Option<(&str, &str)> {
    let mut parts = image.split('/');
    let namespace = parts.next()?;
    let repository = parts.next()?;
    if parts.next().is_some() || namespace.is_empty() || repository.is_empty() {
        None
    } else {
        Some((namespace, repository))
    }
}

fn check_docker_hub_tag(image: &str, version: &str) -> Result<bool, String> {
    let (namespace, repository) = split_docker_image(image)
        .ok_or_else(|| format!("Invalid Docker Hub image {image}, expected namespace/repository"))?;

    let url = format!(
        "https://hub.docker.com/v2/repositories/{}/{}/tags/{}",
        namespace, repository, version
    );

    match registry_record(&url, &[])? {
        None => Ok(false),
        Some(record) if record["name"] == version => Ok(true),
        Some(_) => Err(format!("Docker Hub did not return the exact tag {image}:{version}")),
    }
}

fn check_ghcr_tag(repository: &str, version: &str) -> Result<bool, String> {
    let url = format!("https://ghcr.io/token?service=ghcr.io&scope=repository:{repository}:pull");
    let token = registry_record(&url, &[])?;
    let token = token.as_ref()
        .and_then(|record| record["token"].as_str().or_else(|| record["access_token"].as_str()))
        .filter(|token| !token.is_empty())
        .ok_or("GHCR did not grant anonymous access to the release image")?;
    let authorization = format!("Bearer {token}");
    let url = format!("https://ghcr.io/v2/{repository}/manifests/{version}");
    let headers = [
        ("Authorization", authorization.as_str()),
        ("Accept", "application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json"),
    ];
    match read_registry_record(&url, &headers, Some(confirms_oci_manifest_absence))? {
        None => Ok(false),
        Some(record) if record["schemaVersion"] == 2
            && record["manifests"].as_array().is_some_and(|manifests| !manifests.is_empty()) => Ok(true),
        Some(_) => Err(format!("GHCR did not return an image index for {repository}:{version}")),
    }
}

fn check_npm(version: &str) -> Result<bool, String> {
    let url = format!("https://registry.npmjs.org/@link-assistant%2Frouter/{version}");
    match registry_record(&url, &[])? {
        None => Ok(false),
        Some(record) if record["name"] == "@link-assistant/router" && record["version"] == version
            && record["dist"]["integrity"].as_str().is_some_and(|digest| !digest.is_empty()) => Ok(true),
        Some(_) => Err(format!("npm did not return exact distribution metadata for {version}")),
    }
}

fn pypi_published(record: Option<Value>, version: &str) -> Result<bool, String> {
    let Some(record) = record else { return Ok(false); };
    let name_matches = record["info"]["name"].as_str()
        .is_some_and(|name| name.replace('_', "-").eq_ignore_ascii_case("link-assistant-router"));
    if !name_matches || record["info"]["version"] != version {
        return Err(format!("PyPI did not return the exact package identity for {version}"));
    }
    let files = record["urls"].as_array().ok_or("PyPI omitted distribution metadata")?;
    if files.iter().any(|file| !file["filename"].is_string() || file["yanked"] != false) {
        return Err(format!("PyPI returned invalid or yanked distributions for {version}"));
    }
    let expected = [
        format!("link_assistant_router-{version}-py3-none-any.whl"),
        format!("link_assistant_router-{version}.tar.gz"),
    ];
    if files.len() > expected.len()
        || files.iter().any(|file| !expected.iter().any(|name| file["filename"] == name.as_str()))
        || files.len() == 2 && files[0]["filename"] == files[1]["filename"] {
        return Err(format!("PyPI returned an unexpected distribution set for {version}"));
    }
    Ok(files.len() == 2)
}

fn check_pypi(version: &str) -> Result<bool, String> {
    let url = format!("https://pypi.org/pypi/link-assistant-router/{version}/json");
    pypi_published(registry_record(&url, &[])?, version)
}

fn github_release_published(record: Option<Value>, tag: &str) -> Result<bool, String> {
    let Some(record) = record else {
        return Ok(false);
    };
    if record["tag_name"] != tag || !record["draft"].is_boolean() || !record["prerelease"].is_boolean() {
        return Err(format!("GitHub returned invalid exact-tag metadata for {tag}"));
    }
    if !release_status::is_stable_release(&record) {
        return Ok(false);
    }
    let version = tag.strip_prefix('v').ok_or("Expected a tag starting with v")?;
    let assets = record["assets"].as_array().ok_or("GitHub omitted release assets")?;
    Ok(release_asset_names::required_release_assets(version).iter().all(|name| {
        assets.iter().any(|asset| asset["name"] == name.as_str() && asset["state"] == "uploaded")
    }))
}

fn check_github_release(repository: &str, version: &str) -> Result<bool, String> {
    let tag = format!("v{version}");
    let url = format!("https://api.github.com/repos/{repository}/releases/tags/{tag}");
    let authorization = env::var("GITHUB_TOKEN").ok().filter(|token| !token.is_empty())
        .map(|token| format!("Bearer {token}"));
    let mut headers = vec![("Accept", "application/vnd.github+json")];
    if let Some(authorization) = &authorization {
        headers.push(("Authorization", authorization.as_str()));
    }
    github_release_published(registry_record(&url, &headers)?, &tag)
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
        // No fragments - check every artifact of the current release.
        let crate_name = match get_crate_name(&cargo_toml) {
            Ok(name) => name,
            Err(e) => {
                eprintln!("Error: {}", e);
                exit(1);
            }
        };

        let current_version = match get_current_version(&cargo_toml) {
            Ok(version) => version,
            Err(e) => {
                eprintln!("Error: {}", e);
                exit(1);
            }
        };

        let dockerhub_image = get_dockerhub_image();
        let repository = get_github_repository().unwrap_or_else(|| {
            eprintln!("Error: GITHUB_REPOSITORY is required to verify release state");
            exit(1);
        });
        let checks = [
            ("crates.io", check_version_on_crates_io(&crate_name, &current_version)),
            ("Docker Hub", check_docker_hub_tag(&dockerhub_image, &current_version)),
            ("GHCR", check_ghcr_tag(&repository.to_ascii_lowercase(), &current_version)),
            ("GitHub release assets", check_github_release(&repository, &current_version)),
            ("npm", check_npm(&current_version)),
            ("PyPI", check_pypi(&current_version)),
        ];
        for (registry, check) in &checks {
            match check {
                Ok(published) => println!("{registry}: v{current_version} published: {published}"),
                Err(error) => eprintln!("{registry}: {error}"),
            }
        }
        if checks.iter().any(|(_, check)| check.is_err()) {
            eprintln!("Release status is unknown. Refusing automatic publication until the checks succeed.");
            exit(1);
        }

        if checks.iter().all(|(_, check)| matches!(check, Ok(true))) {
            println!(
                "No changelog fragments and v{} is fully published",
                current_version
            );
            set_output("should_release", "false");
        } else {
            println!(
                "No changelog fragments but v{} is missing at least one release artifact",
                current_version
            );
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
    use serde_json::json;

    #[test]
    fn a_missing_oci_manifest_requires_an_explicit_registry_error() {
        assert!(confirms_oci_manifest_absence(&json!({"errors": [{"code": "MANIFEST_UNKNOWN"}]})));
        assert!(!confirms_oci_manifest_absence(&json!({"message": "not found"})));
        assert!(!confirms_oci_manifest_absence(&json!({"errors": []})));
        assert!(!confirms_oci_manifest_absence(&json!({
            "errors": [{"code": "MANIFEST_UNKNOWN"}, {"code": "DENIED"}]
        })));
    }

    #[test]
    fn recovery_preserves_partial_identity_and_requires_a_new_trigger_for_changed_source() {
        assert_eq!(recovery_skip_bump(false, true), Ok(true));
        assert_eq!(recovery_skip_bump(true, true), Ok(true));
        assert_eq!(recovery_skip_bump(true, false), Ok(false));
        assert!(recovery_skip_bump(false, false).is_err());
    }

    #[test]
    fn missing_metadata_differs_from_an_incorrect_or_yanked_crate() {
        let metadata = json!({"version": {"crate": "router", "num": "1.2.3", "yanked": false}});
        assert_eq!(crate_published(None, "router", "1.2.3"), Ok(false));
        assert_eq!(crate_published(Some(metadata.clone()), "router", "1.2.3"), Ok(true));
        assert!(crate_published(Some(metadata.clone()), "other", "1.2.3").is_err());
        assert!(crate_published(Some(metadata), "router", "1.2.4").is_err());
        let yanked = json!({"version": {"crate": "router", "num": "1.2.3", "yanked": true}});
        assert!(crate_published(Some(yanked), "router", "1.2.3").is_err());
    }

    #[test]
    fn only_the_requested_public_stable_release_is_already_published() {
        let assets: Vec<_> = release_asset_names::required_release_assets("1.2.3").iter()
            .map(|name| json!({"name": name, "state": "uploaded"}))
            .collect();
        let stable = json!({"tag_name": "v1.2.3", "draft": false, "prerelease": false, "assets": assets});
        let staged = json!({"tag_name": "v1.2.3", "draft": false, "prerelease": true});
        assert_eq!(github_release_published(Some(stable.clone()), "v1.2.3"), Ok(true));
        assert_eq!(github_release_published(Some(staged), "v1.2.3"), Ok(false));
        assert_eq!(github_release_published(None, "v1.2.3"), Ok(false));
        assert!(github_release_published(Some(stable), "v1.2.4").is_err());
        assert!(github_release_published(Some(json!({"tag_name": "v1.2.3"})), "v1.2.3").is_err());
        let incomplete = json!({"tag_name": "v1.2.3", "draft": false, "prerelease": false, "assets": []});
        assert_eq!(github_release_published(Some(incomplete), "v1.2.3"), Ok(false));
    }

    #[test]
    fn incomplete_python_distributions_differ_from_invalid_metadata() {
        let wheel = json!({"filename": "link_assistant_router-1.2.3-py3-none-any.whl", "yanked": false});
        let source = json!({"filename": "link_assistant_router-1.2.3.tar.gz", "yanked": false});
        let mut metadata = json!({"info": {"name": "link-assistant-router", "version": "1.2.3"}, "urls": [wheel]});
        assert_eq!(pypi_published(Some(metadata.clone()), "1.2.3"), Ok(false));
        metadata["urls"].as_array_mut().unwrap().push(source);
        assert_eq!(pypi_published(Some(metadata.clone()), "1.2.3"), Ok(true));
        metadata["urls"][0]["yanked"] = json!(true);
        assert!(pypi_published(Some(metadata), "1.2.3").is_err());
    }
}
