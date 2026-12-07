#!/usr/bin/env rust-script
//! Check delivery of an exact merged source, independently of PR checks.
//! Read-only: never dispatches a release or mutates a tag/artifact.
//! ```cargo
//! [dependencies]
//! serde_json = "1.0.154"
//! tempfile = "3.27.0"
//! tracing = "0.1.44"
//! [target.'cfg(unix)'.dependencies]
//! rustix = { version = "1.1.6", features = ["process"] }
//! [target.'cfg(windows)'.dependencies]
//! process-wrap = { version = "11.0.0", default-features = false, features = ["std", "job-object"] }
//! ```

#[path = "../rust/src/bounded_process.rs"]
mod bounded_process;
/// `bounded_process.rs` spells `Option` through the library's owned-type alias
/// (`rust/src/translation_core/primitives.rs`). This script has no
/// `translation_core`, so it supplies the same alias.
mod translation_core {
    pub type Maybe<T> = Option<T>;
}
#[path = "release-status.rs"]
mod release_status;

use serde_json::{Value, json};
use std::process::Command;
use std::time::Duration;

fn command(program: &str, args: &[&str]) -> Result<String, String> {
    let output = bounded_process::output(Command::new(program).args(args), Duration::from_secs(60))
        .map_err(|error| format!("{program} diagnostic failed: {error}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let detail = stderr
            .trim()
            .lines()
            .next()
            .unwrap_or("no diagnostic output");
        return Err(format!(
            "{program} diagnostic failed (exit {:?}): {detail}",
            output.status.code()
        ));
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().into())
}

const REGISTRY_USER_AGENT: &str =
    "link-assistant-router-delivery-check (+https://github.com/link-assistant/router)";
const DOCKER_HUB_IMAGE: &str = "docker.io/konard/link-assistant-router";

fn registry_curl_args(url: &str) -> [&str; 8] {
    [
        "-fsSL",
        "--connect-timeout",
        "10",
        "--max-time",
        "45",
        "-A",
        REGISTRY_USER_AGENT,
        url,
    ]
}

fn registry_json(registry: &str, url: &str) -> Result<Value, String> {
    let trace = std::env::var("ROUTER_DELIVERY_TRACE").as_deref() == Ok("1");
    if trace {
        eprintln!("Delivery registry check: {registry} {url}");
    }
    let body = command("curl", &registry_curl_args(url))
        .map_err(|error| registry_error(registry, url, &error))?;
    serde_json::from_str(&body)
        .map_err(|error| registry_error(registry, url, &format!("invalid JSON: {error}")))
}

fn registry_error(registry: &str, url: &str, error: &str) -> String {
    format!("{registry} registry check ({url}): {error}")
}

fn state(
    workflow_enabled: bool,
    runs: &[Value],
    tag: bool,
    release: bool,
    artifacts_verified: bool,
) -> (&'static str, &'static str) {
    if artifacts_verified && tag && release {
        return (
            "delivered",
            "source ancestry, version and artifacts verified",
        );
    }
    if tag || release {
        return (
            "partial-publication",
            "release identity exists but complete artifact provenance is not verified",
        );
    }
    if !workflow_enabled {
        return ("merged", "release workflow is disabled or unavailable");
    }
    if runs.is_empty() {
        return (
            "merged",
            "no main delivery run exists for this exact source revision",
        );
    }
    if runs.iter().any(|run| run["validation_complete"] == true) {
        return (
            "validated-candidate",
            "CI succeeded; no verified publication contains this source",
        );
    }
    if runs.iter().any(|run| {
        matches!(
            run["status"].as_str(),
            Some("queued" | "requested" | "waiting" | "pending" | "in_progress")
        )
    }) {
        return (
            "merged",
            "delivery validation is still running; see the exact main run before starting recovery",
        );
    }
    if runs
        .iter()
        .any(|run| run["status"] == "completed" && run["conclusion"] == "success")
    {
        return (
            "merged",
            "a successful main workflow lacks complete release validation; inspect the missing job receipts",
        );
    }
    (
        "merged",
        "no main delivery run for this revision completed successfully; inspect the failed jobs and steps",
    )
}

fn blocked_by_lifecycle_configuration(runs: &[Value]) -> bool {
    runs
        .first()
        .and_then(|run| run["failed_jobs"].as_array())
        .into_iter()
        .flatten()
        .filter_map(|job| job["steps"].as_array())
        .flatten()
        .any(|step| step == "Require macOS lifecycle credentials before release")
}

fn required_assets(version: &str) -> Vec<String> {
    ["linux-amd64", "linux-arm64", "darwin-amd64", "darwin-arm64"]
        .into_iter()
        .flat_map(|platform| {
            ["tar.gz", "cdx.json", "sha256"]
                .into_iter()
                .map(move |extension| {
                    format!("link-assistant-router-{version}-{platform}.{extension}")
                })
        })
        .chain([
            format!("link-assistant-router-{version}.tgz"),
            format!("link_assistant_router-{version}-py3-none-any.whl"),
            format!("link_assistant_router-{version}.tar.gz"),
            format!("router-contracts-{version}.tar.gz"),
            format!("router-integrations-{version}.sha256"),
        ])
        .collect()
}

fn complete_assets(assets: &[Value], version: &str) -> Result<(), String> {
    let names: std::collections::BTreeSet<_> = assets
        .iter()
        .filter_map(|asset| asset["name"].as_str())
        .collect();
    for name in required_assets(version) {
        if !names.contains(name.as_str()) {
            return Err(format!("required platform artifact missing: {name}"));
        }
    }
    Ok(())
}

fn validate_downloads(directory: &std::path::Path, version: &str) -> Result<Value, String> {
    let mut digests = serde_json::Map::new();
    for name in required_assets(version) {
        let path = directory.join(&name);
        let path = path.to_str().ok_or("non UTF-8 asset path")?;
        let digest = command("sha256sum", &[path])?
            .split_whitespace()
            .next()
            .ok_or("asset digest missing")?
            .to_owned();
        digests.insert(name.clone(), json!(digest));
        if name.ends_with(".sha256") {
            let mut check = Command::new("sha256sum");
            check.args(["-c", path]).current_dir(directory);
            let output = bounded_process::output(&mut check, Duration::from_secs(30))
                .map_err(|error| error.to_string())?;
            if !output.status.success() {
                return Err("published checksum verification failed".into());
            }
        }
        if name.starts_with("link-assistant-router-") && name.ends_with(".tar.gz") {
            let names = command("tar", &["-tzf", path])?;
            for binary in ["router", "link-assistant-router", "with-router"] {
                if !names
                    .lines()
                    .any(|name| name.trim_start_matches("./") == binary)
                {
                    return Err(format!("archive is missing {binary}"));
                }
            }
        }
    }
    Ok(json!(digests))
}

fn verify_native_versions(
    directory: &std::path::Path,
    version: &str,
    commit: &str,
) -> Result<(), String> {
    let platform = match (std::env::consts::OS, std::env::consts::ARCH) {
        ("linux", "x86_64") => "linux-amd64",
        ("linux", "aarch64") => "linux-arm64",
        ("macos", "x86_64") => "darwin-amd64",
        ("macos", "aarch64") => "darwin-arm64",
        _ => return Err("native binary version verification unavailable on this platform".into()),
    };
    let extracted = tempfile::tempdir().map_err(|error| error.to_string())?;
    let archive = directory.join(format!("link-assistant-router-{version}-{platform}.tar.gz"));
    command(
        "tar",
        &[
            "-xzf",
            archive.to_str().ok_or("archive path")?,
            "-C",
            extracted.path().to_str().ok_or("extract path")?,
            "./router",
            "./link-assistant-router",
            "./with-router",
        ],
    )?;
    for binary in ["router", "link-assistant-router", "with-router"] {
        let path = extracted.path().join(binary);
        if !std::fs::symlink_metadata(&path)
            .map_err(|error| error.to_string())?
            .file_type()
            .is_file()
        {
            return Err("published native binary is not a regular file".into());
        }
        let actual = command(path.to_str().ok_or("binary path")?, &["--version"])?;
        if !actual.split_whitespace().any(|part| part == version) {
            return Err("published native binary version differs from release identity".into());
        }
        if binary != "with-router" {
            let response: Value = serde_json::from_str(&command(
                path.to_str().ok_or("binary path")?,
                &["version", "--json"],
            )?)
            .map_err(|_| "published binary version contract invalid")?;
            if response["data"]["source_commit"] != commit {
                return Err(
                    "published binary source commit differs from immutable release tag".into(),
                );
            }
        }
    }
    Ok(())
}

fn validate_registry_metadata(
    npm: &Value,
    python: &Value,
    version: &str,
    npm_digest: &str,
    digests: &Value,
) -> Result<(), String> {
    if npm["name"] != "@link-assistant/router"
        || npm["version"] != version
        || npm["dist"]["shasum"] != npm_digest
    {
        return Err(
            "npm distribution version or checksum differs from verified release asset".into(),
        );
    }
    if python["info"]["version"] != version
        || !python["info"]["name"]
            .as_str()
            .is_some_and(|name| name.replace('_', "-").eq_ignore_ascii_case("link-assistant-router"))
    {
        return Err("PyPI package or version differs from verified release identity".into());
    }
    let files = python["urls"]
        .as_array()
        .filter(|files| files.len() == 2)
        .ok_or("PyPI must contain exactly the expected wheel and source distribution")?;
    for name in [
        format!("link_assistant_router-{version}-py3-none-any.whl"),
        format!("link_assistant_router-{version}.tar.gz"),
    ] {
        let file = files
            .iter()
            .find(|file| file["filename"] == name)
            .ok_or_else(|| format!("PyPI distribution missing: {name}"))?;
        if file["yanked"] != false {
            return Err(format!("PyPI distribution is yanked or has no yank status: {name}"));
        }
        if file["digests"]["sha256"] != digests[&name] {
            return Err(format!(
                "PyPI checksum differs from verified release asset: {name}"
            ));
        }
    }
    Ok(())
}

fn verify_registries(
    directory: &std::path::Path,
    version: &str,
    digests: &Value,
) -> Result<(), String> {
    let npm = registry_json(
        "npm",
        &format!("https://registry.npmjs.org/@link-assistant%2Frouter/{version}"),
    );
    let python = registry_json(
        "PyPI",
        &format!("https://pypi.org/pypi/link-assistant-router/{version}/json"),
    );
    let crate_metadata = registry_json(
        "crates.io",
        &format!("https://crates.io/api/v1/crates/link-assistant-router/{version}"),
    );
    // Each publication is independent. Show all missing distributions in the
    // first failing run, even when an earlier registry cannot be reached.
    let errors: Vec<_> = [&npm, &python, &crate_metadata]
        .into_iter()
        .filter_map(|result| result.as_ref().err().map(String::as_str))
        .collect();
    if !errors.is_empty() {
        return Err(errors.join("\n"));
    }
    let package = directory.join(format!("link-assistant-router-{version}.tgz"));
    let digest = command("sha1sum", &[package.to_str().ok_or("npm asset path")?])?;
    validate_registry_metadata(
        &npm?,
        &python?,
        version,
        digest.split_whitespace().next().ok_or("npm digest")?,
        digests,
    )?;
    let crate_metadata = crate_metadata?;
    let published = &crate_metadata["version"];
    if published["crate"] != "link-assistant-router"
        || published["num"] != version
        || published["yanked"] != false
    {
        return Err("crates.io did not return the exact public non-yanked crate version".into());
    }
    Ok(())
}

fn image_digest(image: &str) -> Result<String, String> {
    let raw = command(
        "docker",
        &["buildx", "imagetools", "inspect", image, "--format", "{{json .Manifest}}"],
    )
    .map_err(|error| format!("{image}: {error}"))?;
    let manifest: Value =
        serde_json::from_str(&raw).map_err(|_| format!("{image}: invalid image manifest"))?;
    manifest["digest"]
        .as_str()
        .filter(|digest| {
            digest.strip_prefix("sha256:").is_some_and(|hex| {
                hex.len() == 64 && hex.bytes().all(|byte| byte.is_ascii_hexdigit())
            })
        })
        .map(str::to_owned)
        .ok_or_else(|| format!("{image}: invalid or missing image digest"))
}

fn package_manifest_from_tree(tree: &str) -> Result<&'static str, String> {
    if tree.lines().any(|path| path == "rust/Cargo.toml") {
        Ok("rust/Cargo.toml")
    } else if tree.lines().any(|path| path == "Cargo.toml") {
        Ok("Cargo.toml")
    } else {
        Err("package manifest missing from source tree".into())
    }
}

fn inspect(repository: &str, source: &str, verify: bool) -> Result<Value, String> {
    command(
        "git",
        &["merge-base", "--is-ancestor", source, "origin/main"],
    )?;
    let workflow: Value = serde_json::from_str(&command(
        "gh",
        &[
            "api",
            &format!("repos/{repository}/actions/workflows/release.yml"),
        ],
    )?)
    .map_err(|error| error.to_string())?;
    let runs: Vec<Value> = serde_json::from_str(&command(
        "node",
        &["scripts/release-run-receipts.mjs", repository, source],
    )?)
    .map_err(|error| error.to_string())?;
    let manifest_tree = command(
        "git",
        &["ls-tree", "--name-only", "origin/main", "--", "Cargo.toml", "rust/Cargo.toml"],
    )?;
    let manifest_path = package_manifest_from_tree(&manifest_tree)?;
    let manifest = command("git", &["show", &format!("origin/main:{manifest_path}")])?;
    let version = manifest
        .lines()
        .find_map(|line| {
            line.strip_prefix("version = \"")
                .and_then(|rest| rest.strip_suffix('"'))
        })
        .ok_or("version missing")?;
    let tag = format!("v{version}");
    let revision = command("git", &["rev-parse", &format!("refs/tags/{tag}^{{}}")]).ok();
    let contains_source = revision.as_ref().is_some_and(|revision| {
        command("git", &["merge-base", "--is-ancestor", source, revision]).is_ok()
    });
    let release = command(
        "gh",
        &["api", &format!("repos/{repository}/releases/tags/{tag}")],
    )
    .ok()
    .and_then(|text| serde_json::from_str::<Value>(&text).ok());
    let release_stable = release
        .as_ref()
        .is_some_and(release_status::is_stable_release);
    let mut artifacts_verified = false;
    let mut artifact_error = None;
    let mut asset_digests = None;
    let mut verified_image_digest = None;
    if verify && contains_source && release.is_some() {
        let directory = tempfile::tempdir().map_err(|error| error.to_string())?;
        let dir = directory.path().to_str().ok_or("asset path is not UTF-8")?;
        let assets = release
            .as_ref()
            .and_then(|release| release["assets"].as_array())
            .ok_or("release asset inventory absent")?;
        let outcome = complete_assets(assets, version).and_then(|()| {
            command("gh", &["release", "download", &tag, "--repo", repository, "--dir", dir])?;
            let image = format!("ghcr.io/{repository}:{version}");
            let digest = image_digest(&image)?;
            let docker_hub = format!("{DOCKER_HUB_IMAGE}:{version}");
            let docker_hub_digest = image_digest(&docker_hub)?;
            if digest != docker_hub_digest {
                return Err(format!("container index digest differs between {image} and {docker_hub}"));
            }
            // All provenance checks resolve this immutable digest, avoiding a
            // tag movement between the report and its verification.
            let immutable = format!("ghcr.io/{repository}@{digest}");
            let immutable_docker_hub = format!("{DOCKER_HUB_IMAGE}@{digest}");
            let mut guard = Command::new("rust-script");
            guard.args(["scripts/check-release-provenance.rs", "--release-version", version,
                "--expected-commit", revision.as_deref().expect("tag"), "--repository", repository,
                "--image", &immutable, "--image", &immutable_docker_hub, "--asset-dir", dir]);
            let output = bounded_process::output(&mut guard, Duration::from_secs(900)).map_err(|error| error.to_string())?;
            if !output.status.success() { return Err("binary/checksum/attestation or image revision/version/platform verification failed".into()); }
            let digests = validate_downloads(directory.path(), version)?;
            verify_native_versions(directory.path(), version, revision.as_deref().expect("tag"))?;
            verify_registries(directory.path(), version, &digests)?;
            asset_digests = Some(digests);
            verified_image_digest = Some(digest);
            Ok(())
        });
        artifacts_verified = outcome.is_ok();
        artifact_error = outcome.err();
    }
    let (delivery, reason) = state(
        workflow["state"] == "active",
        &runs,
        contains_source,
        release_stable && contains_source,
        artifacts_verified,
    );
    let recovery_prerequisite = blocked_by_lifecycle_configuration(&runs).then_some(
        "Configure the required macOS lifecycle secrets in Settings > Secrets and variables > Actions before starting release recovery. See the failed release job for the missing names.",
    );
    Ok(
        json!({"schema":"link-assistant-router/delivery/v1","source_revision":source,"version":version,"release_revision":revision,"release_contains_source":contains_source,"release_stable":release_stable,"workflow_state":workflow["state"],"runs":runs,"state":delivery,"reason":reason,"artifacts_verified":artifacts_verified,"artifact_error":artifact_error,"asset_digests":asset_digests,"image_digest":verified_image_digest,"recovery":format!("gh workflow run release.yml --repo {repository} --ref main -f release_mode=recover -f bump_type=patch"),"recovery_prerequisite":recovery_prerequisite,"mutation_performed":false}),
    )
}

fn main() {
    let mut repository =
        std::env::var("GITHUB_REPOSITORY").unwrap_or_else(|_| "link-assistant/router".into());
    let mut source = None;
    let mut verify = false;
    let mut output = "target/verification/delivery.json".to_string();
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--repository" => repository = args.next().expect("repository"),
            "--source-sha" => source = args.next(),
            "--output" => output = args.next().expect("output"),
            "--verify-artifacts" => verify = true,
            _ => {
                eprintln!(
                    "usage: check-delivery.rs [--repository owner/name] [--source-sha SHA] [--verify-artifacts] [--output PATH]"
                );
                std::process::exit(2);
            }
        }
    }
    let result = source
        .map_or_else(|| command("git", &["rev-parse", "origin/main"]), Ok)
        .and_then(|source| inspect(&repository, &source, verify));
    let report=result.unwrap_or_else(|reason|json!({"schema":"link-assistant-router/delivery/v1","state":"failed","reason":reason,"artifacts_verified":false,"mutation_performed":false}));
    let path = std::path::Path::new(&output);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).expect("output directory");
    }
    let rendered = serde_json::to_string_pretty(&report).unwrap();
    std::fs::write(path, format!("{rendered}\n")).expect("delivery report");
    println!("{rendered}");
    if report["state"] != "delivered" {
        if let Some(prerequisite) = report["recovery_prerequisite"].as_str() {
            eprintln!("{prerequisite}");
        }
        if let Some(error) = report["artifact_error"].as_str() {
            eprintln!("Release delivery verification failed: {error}");
        } else if let Some(reason) = report["reason"].as_str() {
            eprintln!("Release delivery verification did not pass: {reason}");
        }
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn package_manifest_selection_supports_both_repository_layouts() {
        assert_eq!(package_manifest_from_tree("Cargo.toml\n").unwrap(), "Cargo.toml");
        assert_eq!(package_manifest_from_tree("rust/Cargo.toml\n").unwrap(), "rust/Cargo.toml");
        assert_eq!(package_manifest_from_tree("Cargo.toml\nrust/Cargo.toml\n").unwrap(), "rust/Cargo.toml");
    }
    #[test]
    fn manifest_selection_refuses_absence_and_similar_path_names() {
        assert!(package_manifest_from_tree("").is_err());
        assert!(package_manifest_from_tree("rust/Cargo.toml.backup\nother/Cargo.toml\n").is_err());
    }

    use super::*;
    #[test]
    fn registry_probes_identify_themselves_to_every_registry() {
        let args = registry_curl_args("https://crates.io/api/v1/crates/link-assistant-router/1.2.3");
        assert_eq!(args[0], "-fsSL");
        assert_eq!(args[1..6], ["--connect-timeout", "10", "--max-time", "45", "-A"]);
        assert!(args[6].contains("link-assistant-router"));
        assert_eq!(args[7], "https://crates.io/api/v1/crates/link-assistant-router/1.2.3");
    }
    #[test]
    fn registry_diagnostic_identifies_the_endpoint_and_preserves_curl_error() {
        let endpoint = "https://pypi.org/pypi/link-assistant-router/1.24.0/json";
        let detail = "curl diagnostic failed (exit Some(22)): curl: (22) The requested URL returned error: 404";
        assert_eq!(
            registry_error("PyPI", endpoint, detail),
            format!("PyPI registry check ({endpoint}): {detail}"),
        );
    }
    #[test]
    fn failed_commands_report_their_own_diagnostic() {
        let error = command("sh", &["-c", "echo blocked-by-registry >&2; exit 22"]).unwrap_err();
        assert!(error.contains("blocked-by-registry"), "{error}");
        assert!(error.contains("22"), "{error}");
    }
    #[test]
    fn every_platform_binary_and_checksum_is_required() {
        assert!(complete_assets(&[], "1.2.3").is_err());
        let mut assets: Vec<_> = required_assets("1.2.3")
            .into_iter()
            .map(|name| json!({"name":name}))
            .collect();
        assert!(complete_assets(&assets, "1.2.3").is_ok());
        assets.pop();
        assert!(complete_assets(&assets, "1.2.3").is_err());
    }
    #[test]
    fn registries_must_contain_the_exact_verified_distributions() {
        let npm = json!({"name":"@link-assistant/router", "version":"1.2.3", "dist":{"shasum":"npm-sha1"}});
        let python = json!({"info":{"name":"link-assistant-router", "version":"1.2.3"}, "urls":[
            {"filename":"link_assistant_router-1.2.3-py3-none-any.whl", "yanked":false, "digests":{"sha256":"wheel-sha"}},
            {"filename":"link_assistant_router-1.2.3.tar.gz", "yanked":false, "digests":{"sha256":"sdist-sha"}}]});
        let digests = json!({"link_assistant_router-1.2.3-py3-none-any.whl":"wheel-sha", "link_assistant_router-1.2.3.tar.gz":"sdist-sha"});
        assert!(validate_registry_metadata(&npm, &python, "1.2.3", "npm-sha1", &digests).is_ok());
        assert!(validate_registry_metadata(&npm, &python, "1.2.3", "other-sha", &digests).is_err());
        let mut missing = python.clone();
        missing["urls"].as_array_mut().unwrap().pop();
        assert!(validate_registry_metadata(&npm, &missing, "1.2.3", "npm-sha1", &digests).is_err());
        let mut yanked = python.clone();
        yanked["urls"][0]["yanked"] = json!(true);
        assert!(validate_registry_metadata(&npm, &yanked, "1.2.3", "npm-sha1", &digests).is_err());
        let mut extra = python.clone();
        extra["urls"].as_array_mut().unwrap().push(json!({"filename":"other.zip"}));
        assert!(validate_registry_metadata(&npm, &extra, "1.2.3", "npm-sha1", &digests).is_err());
        let mut wrong = python;
        wrong["urls"][0]["digests"]["sha256"] = json!("other-wheel");
        assert!(validate_registry_metadata(&npm, &wrong, "1.2.3", "npm-sha1", &digests).is_err());
    }
    #[test]
    fn a_green_pr_or_old_release_cannot_prove_delivery() {
        assert_eq!(state(true, &[], false, false, false).0, "merged");
        assert_eq!(state(false, &[], false, false, false).0, "merged");
        assert_eq!(
            state(
                true,
                &[json!({"conclusion":"failure"})],
                false,
                false,
                false
            )
            .0,
            "merged"
        );
        assert_eq!(
            state(
                true,
                &[json!({"conclusion":"success","validation_complete":true})],
                false,
                false,
                false
            )
            .0,
            "validated-candidate"
        );
        assert_eq!(
            state(true, &[], true, false, false).0,
            "partial-publication"
        );
        assert_eq!(state(true, &[], true, true, false).0, "partial-publication");
        assert_eq!(state(true, &[], true, true, true).0, "delivered");
    }

    #[test]
    fn pending_delivery_is_distinct_from_a_failed_pipeline() {
        let failed = json!({"status":"completed", "conclusion":"failure"});
        let active = json!({"status":"in_progress", "conclusion":null});
        let failed_state = state(true, std::slice::from_ref(&failed), false, false, false);
        let pending_state = state(true, &[failed, active], false, false, false);
        assert_eq!(failed_state.0, pending_state.0);
        assert!(failed_state.1.contains("completed successfully"));
        assert!(pending_state.1.contains("still running"));
    }

    #[test]
    fn a_green_run_without_the_required_jobs_cannot_validate_delivery() {
        let incomplete = json!({"status":"completed","conclusion":"success","validation_complete":false});
        let (state, reason) = state(true, &[incomplete], false, false, false);
        assert_eq!(state, "merged");
        assert!(reason.contains("missing job receipts"));
    }

    #[test]
    fn recovery_uses_the_most_recent_runs_lifecycle_failure() {
        let blocked = json!({"failed_jobs":[{"steps":["Require macOS lifecycle credentials before release"]}]});
        assert!(blocked_by_lifecycle_configuration(std::slice::from_ref(&blocked)));
        assert!(!blocked_by_lifecycle_configuration(&[json!({"status":"in_progress"}), blocked]));
    }
}
