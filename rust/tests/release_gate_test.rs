//! Release publication requires verified core packages and reports supplemental failures.

#[path = "support/repository.rs"]
mod repository;

fn job<'a>(workflow: &'a str, name: &str) -> &'a str {
    let marker = format!("\n  {name}:\n");
    let start = workflow
        .find(&marker)
        .unwrap_or_else(|| panic!("missing job {name}"));
    let rest = &workflow[start + marker.len()..];
    let end = rest
        .match_indices("\n  ")
        .find(|(index, _)| {
            rest[index + 3..].starts_with(|character: char| character.is_ascii_lowercase())
        })
        .map_or(rest.len(), |(index, _)| index);
    &rest[..end]
}

#[test]
fn stable_channel_requires_verified_packages_and_reports_supplemental_failures() {
    let contents = std::fs::read_to_string(repository::path(".github/workflows/release.yml"))
        .unwrap()
        .replace("\r\n", "\n");
    let workflow = contents.as_str();
    for preparation in ["auto-release", "manual-release", "create-github-release"] {
        assert!(!job(workflow, preparation).contains("scripts/publish-crate.rs"));
        assert!(!job(workflow, preparation).contains("--prerelease=false"));
    }
    let creation = job(workflow, "create-github-release");
    assert!(creation.contains("--exact-release true"));
    assert!(creation.contains("--release-state stable"));
    assert!(creation.contains("needs.build.result == 'success'"));

    let promotion = job(workflow, "finalize-release");
    let summary = job(workflow, "pipeline-summary");
    for primary in ["publish-crate", "publish-npm"] {
        assert!(job(workflow, primary).contains("needs.create-github-release.result == 'success'"));
        assert!(promotion.contains(&format!("needs.{primary}.result == 'success'")));
    }
    for supplemental in [
        "publish-docker-manifests",
        "publish-release-artifacts",
        "verify-release-provenance",
        "publish-python",
    ] {
        assert!(!promotion.contains(supplemental));
        assert!(summary.contains(supplemental));
    }
    assert!(job(workflow, "publish-crate").contains("scripts/publish-crate.rs"));
    assert!(promotion.contains("--prerelease=false --latest"));
}

#[test]
fn pull_requests_build_the_real_amd64_runtime_without_pushing() {
    let path = repository::path(".github/workflows/docker-build.yml");
    let workflow = std::fs::read_to_string(path).unwrap().replace("\r\n", "\n");
    let scope = job(&workflow, "scope");
    assert!(scope.contains("uses: ./.github/workflows/ci-scope.yml"));
    assert!(scope.contains("profile: docker-build.yml"));
    let javascript = job(&workflow, "javascript");
    assert!(javascript.contains("needs: [scope]"));
    assert!(javascript.contains("needs.scope.result == 'success'"));
    assert!(javascript.contains("needs.scope.outputs.selected == 'true'"));
    let runtime = job(&workflow, "runtime");
    assert!(runtime.contains("needs: [javascript]"));
    assert!(runtime.contains("needs.javascript.outputs.rust_allowed == 'true'"));
    assert!(runtime.contains("platforms: linux/amd64"));
    assert!(runtime.contains("push: false"));
    assert!(runtime.contains("target: runtime"));
}
