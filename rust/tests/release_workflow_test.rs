use std::fs;

#[path = "support/repository.rs"]
mod repository;

#[test]
fn dockerfile_builder_uses_supported_rust_toolchain() {
    let dockerfile =
        fs::read_to_string(repository::path("Dockerfile")).expect("Dockerfile should be readable");
    let builder_tag = rust_builder_tag(&dockerfile).expect("Dockerfile should have a Rust builder");

    assert!(
        builder_tag.contains("trixie"),
        "Rust builder image should stay on trixie to match the runtime image"
    );
    assert!(
        rust_builder_tag_tracks_supported_toolchain(builder_tag),
        "Rust builder image `{builder_tag}` should use Rust {}+ or track the current Rust 1.x line",
        minimum_supported_rust_version()
    );
}

#[test]
fn dockerfile_builder_installs_native_tls_build_dependencies() {
    let dockerfile =
        fs::read_to_string(repository::path("Dockerfile")).expect("Dockerfile should be readable");
    let builder_stage =
        docker_builder_stage(&dockerfile).expect("Dockerfile should have a builder stage");
    let dependency_build = builder_stage
        .find("cargo build --release")
        .expect("builder stage should build dependencies before copying source");
    let setup = &builder_stage[..dependency_build];

    assert!(
        setup.contains("apt-get update"),
        "builder stage should refresh apt metadata before installing native build dependencies"
    );
    assert!(
        setup.contains("--no-install-recommends"),
        "builder stage should avoid recommended packages for a minimal image"
    );
    assert!(
        dockerfile_apt_installs(setup, "pkg-config"),
        "builder stage should install pkg-config so openssl-sys can locate OpenSSL"
    );
    assert!(
        dockerfile_apt_installs(setup, "libssl-dev"),
        "builder stage should install OpenSSL development headers for native TLS crates"
    );
    assert!(
        setup.contains("rm -rf /var/lib/apt/lists/*"),
        "builder stage should clean apt metadata after installing packages"
    );
}

#[test]
fn dockerfile_builder_copies_embedded_admin_ui_before_building_source() {
    let dockerfile =
        fs::read_to_string(repository::path("Dockerfile")).expect("Dockerfile should be readable");
    let builder_stage =
        docker_builder_stage(&dockerfile).expect("Dockerfile should have a builder stage");
    let ui_copy = builder_stage
        .find("COPY ui/dist/ ui/dist/")
        .expect("builder stage should copy the committed admin UI bundle");
    let source_copy = builder_stage
        .find("COPY . .")
        .expect("builder stage should copy the Rust source");

    assert!(
        ui_copy < source_copy,
        "the stable UI bundle should be copied before Rust source to preserve Docker layer caching"
    );
}

#[test]
fn release_workflow_prepares_artifacts_before_stable_publication() {
    let workflow = read_lf(".github/workflows/release.yml");
    assert!(workflow.contains("--prerelease true"));
    assert!(workflow.contains("finalize-release:"));
    assert!(workflow.contains("needs.verify-release-provenance.result == 'success'"));
    assert!(workflow.contains("--prerelease=false --latest"));
    // Packaging jobs build the commit the release tag names, resolved once.
    assert!(workflow.contains("ref: ${{ needs.resolve-release-source.outputs.sha }}"));
    let tag_commit =
        r#"gh api "repos/${GITHUB_REPOSITORY}/commits/refs/tags/v${RELEASE_VERSION}" --jq .sha"#;
    assert!(workflow.contains(tag_commit));
}

#[test]
fn release_workflows_detect_missing_github_releases() {
    let release_workflow = read_lf(".github/workflows/release.yml");
    let reconciliation_workflow = read_lf(".github/workflows/verify-releases.yml");
    let verification_command = "rust-script scripts/check-github-releases.rs --repository \"${{ github.repository }}\" --default-branch main";
    let scoped_verification =
        format!("{verification_command} --release-version \"${{RELEASE_VERSION}}\"");

    assert!(
        release_workflow.contains(&scoped_verification),
        "each release run should fail if the version it just published lacks a GitHub Release"
    );
    let finalize = release_workflow
        .split_once("\n  finalize-release:\n")
        .expect("release workflow should finalize the release")
        .1
        .split_once("\n\n")
        .expect("the finalize job should end before the next section")
        .0;
    assert!(
        finalize.contains("fetch-depth: 0") && finalize.contains(&scoped_verification),
        "the post-release check should fetch the default branch and complete tag history"
    );
    assert!(
        reconciliation_workflow.contains("schedule:")
            && reconciliation_workflow.contains("fetch-depth: 0")
            && reconciliation_workflow.contains(verification_command)
            && !reconciliation_workflow.contains("--historical-orphans warn"),
        "a scheduled reconciliation should fail on any release drift outside release runs"
    );
    assert!(
        release_workflow.contains("rust-script --test scripts/check-github-releases.rs"),
        "CI should exercise the release reconciliation script's regression tests"
    );
    assert!(
        reconciliation_workflow.contains("GIT_CONFIG_KEY_0: init.defaultBranch")
            && reconciliation_workflow.contains("GIT_CONFIG_VALUE_0: main"),
        "standalone checkout must not emit Git's default-branch hint"
    );
}

/// Verify the current version after creating its prerelease and before publishing
/// artifacts. Earlier orphan tags are reported as warnings. See issues #128 and #850.
#[test]
fn historical_orphan_tags_do_not_block_the_current_release() {
    let workflow = read_lf(".github/workflows/release.yml");
    let (prerelease, artifacts) = workflow
        .split_once("\n  create-github-release:\n")
        .expect("release workflow should prepare a prerelease")
        .1
        .split_once("\n  publish-release-artifacts:\n")
        .expect("release workflow should publish the verified artifacts");
    let (artifacts, _) = artifacts
        .split_once("\n  publish-integration-artifacts:\n")
        .expect("binary and integration artifacts should have separate jobs");
    let create_release = prerelease
        .find("- name: Create GitHub Release\n        env:")
        .expect("the release job should create the GitHub release");
    let verification = prerelease
        .find("--release-version \"${RELEASE_VERSION}\" --historical-orphans warn")
        .expect("reconciliation should verify the current version and warn on other orphans");
    assert!(
        create_release < verification,
        "reconciliation should check the newly created prerelease"
    );
    assert!(
        artifacts.contains("needs.create-github-release.result == 'success'"),
        "binary publication should wait for prerelease reconciliation to pass"
    );
    assert_eq!(
        prerelease
            .matches("scripts/check-github-releases.rs")
            .count(),
        1,
        "the prerelease should be checked once for both current and earlier releases"
    );
}

#[test]
fn release_workflow_publishes_one_native_image_per_architecture() {
    let workflow = read_lf(".github/workflows/release.yml");

    assert!(
        workflow.contains("strategy:\n      fail-fast: false\n      matrix:\n        include:"),
        "Docker image variants should be separate matrix jobs"
    );
    assert!(
        workflow.contains("runner: ubuntu-24.04\n")
            && workflow.contains("runner: ubuntu-24.04-arm"),
        "native architecture builds should run concurrently as matrix jobs"
    );
    assert_eq!(
        workflow.matches("variant: runtime").count(),
        2,
        "the runtime variant should have one native matrix leg per architecture"
    );
    assert_eq!(
        workflow.matches("variant: claude-cli").count(),
        0,
        "a second image variant must not return"
    );
    assert_eq!(
        workflow.matches("docker/build-push-action@").count(),
        workflow.matches("cache-to: type=gha").count(),
        "every Buildx invocation should persist its cache"
    );
    assert_eq!(
        workflow.matches("docker/build-push-action@").count(),
        workflow.matches("cache-from: type=gha").count(),
        "every Buildx invocation should restore its architecture- and target-specific cache"
    );
}

#[test]
fn release_workflow_refreshes_cached_audit_and_sbom_tools() {
    let workflow = read_lf(".github/workflows/release.yml");
    let installer = read_lf("scripts/install-ci-cargo-tool.sh");

    for tool in ["cargo-audit", "cargo-cyclonedx"] {
        assert!(workflow.contains(&format!("bash scripts/install-ci-cargo-tool.sh {tool}")));
    }
    assert!(installer.contains("--locked --force"));
}

#[test]
fn release_workflow_reuses_current_cached_coverage_tools() {
    let workflow = read_lf(".github/workflows/release.yml");
    let coverage = workflow
        .split_once("  coverage:\n")
        .expect("CI must define a dedicated coverage job")
        .1
        .split_once("  build:\n")
        .expect("coverage must precede the build job")
        .0;
    assert!(
        coverage.contains(
            "command -v rust-script >/dev/null || bash scripts/install-ci-cargo-tool.sh rust-script"
        ),
        "the coverage job should reuse a cached rust-script binary from the approved lock"
    );
    let lock_identity = "hashFiles('scripts/ci/cargo-tools/rust-script/Cargo.lock', 'scripts/ci/cargo-tools/releases.tsv')";
    for cache_prefix in coverage
        .lines()
        .filter(|line| line.contains("-cargo-coverage-"))
    {
        assert!(
            cache_prefix.contains(lock_identity),
            "each coverage cache key must include the rust-script lock and release manifest"
        );
    }
    assert_eq!(coverage.matches(lock_identity).count(), 2);
}

#[test]
fn cargo_lock_package_version_matches_manifest() {
    let manifest =
        fs::read_to_string(repository::path("Cargo.toml")).expect("Cargo.toml should be readable");
    let lockfile =
        fs::read_to_string(repository::path("Cargo.lock")).expect("Cargo.lock should be readable");

    let manifest_version =
        package_version(&manifest).expect("Cargo.toml should declare a package version");
    let lockfile_version = lockfile_package_version(&lockfile, "link-assistant-router")
        .expect("Cargo.lock should contain the link-assistant-router package");

    assert_eq!(
        lockfile_version, manifest_version,
        "Cargo.lock package version should stay synced with Cargo.toml so cargo package does not dirty the checkout"
    );
}

#[test]
fn release_version_bump_updates_and_commits_cargo_locks() {
    let script = read_lf("scripts/version-and-commit.rs");

    assert!(
        script.contains("fn update_cargo_lock"),
        "release versioning must update the Router package entry in both Cargo.lock files"
    );
    assert!(
        script.contains("for lock in [&cargo_lock, &fuzz_lock]")
            && script.contains(r#"update_cargo_lock(lock, "link-assistant-router", &new_version)"#),
        "the release path must synchronize both locks with the Router version"
    );
    assert!(
        script.contains("Ok(true) => updated_locks.push(lock.as_str())")
            && script.contains("release_files.extend(updated_locks)")
            && script.contains(r#"exec("git", &release_files)"#),
        "both updated Cargo.lock files must be included in the release commit"
    );
    assert!(
        read_lf(".github/workflows/release.yml")
            .contains("rust-script --test scripts/version-and-commit.rs"),
        "CI must execute the release script's behavioral unit tests"
    );
}

#[test]
fn release_workflow_uses_supported_action_runtimes() {
    let workflow = read_lf(".github/workflows/release.yml");
    // One reviewed exception: the native profile oracle step runs the
    // translator guards, which accept only Node 20. From Node 22.23/24 on,
    // `util.types.isProxy` prints as an anonymous native and the guards reject
    // it (see "Native profile oracle step: BLOCKED" in
    // docs/case-studies/issue-759/current/continuation-772.md).
    let native_profile_node = "      - name: Setup Node for native profile source orchestration
        id: native-profile-node
        if: ${{ always() && !cancelled() && vars.ROUTER_REQUIRE_NATIVE_PROFILE_ORACLES == '1' && (runner.os == 'Linux' || runner.os == 'macOS') }}
        uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1
        with:
          node-version: '20.20.2'
";
    assert_eq!(
        workflow.matches(native_profile_node).count(),
        1,
        "the Node 20 exception must stay limited to the native profile step"
    );
    let workflow = workflow.replacen(native_profile_node, "", 1);

    for obsolete in [
        "actions/checkout@v4",
        "actions/cache@v4",
        "actions/cache/restore@v4",
        "actions/cache/save@v4",
        "actions/setup-node@v4",
    ] {
        assert!(
            !workflow.contains(obsolete),
            "CI should not use deprecated runtime configuration `{obsolete}`"
        );
    }
    for supported in [
        "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
        "actions/cache/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9",
        "actions/cache/save@55cc8345863c7cc4c66a329aec7e433d2d1c52a9",
        "actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1",
        "node-version: '26.13.1'",
    ] {
        assert!(
            workflow.contains(supported),
            "CI should use supported runtime configuration `{supported}`"
        );
    }
    assert!(
        workflow
            .lines()
            .filter_map(|line| line.trim().strip_prefix("node-version: "))
            .all(|version| version == "'26.13.1'"),
        "every general release step must use the current Node pin"
    );
}

#[test]
fn release_workflows_pin_actions_tools_and_artifact_identity() {
    let release = read_lf(".github/workflows/release.yml");
    let verify = read_lf(".github/workflows/verify-releases.yml");
    // A local reusable workflow (`uses: ./…`) is part of the same commit and
    // has no revision to pin.
    for line in release
        .lines()
        .chain(verify.lines())
        .filter(|line| line.trim_start().starts_with("uses:"))
        .filter(|line| !line.trim_start().starts_with("uses: ./"))
    {
        let revision = line
            .split_once('@')
            .map_or_default(|(_, revision)| revision.split_whitespace().next().unwrap_or_default());
        assert_eq!(
            revision.len(),
            40,
            "action must use a full commit SHA: {line}"
        );
        assert!(
            revision.bytes().all(|byte| byte.is_ascii_hexdigit()),
            "action revision must be hexadecimal: {line}"
        );
    }
    // The version itself is not the invariant -- every SHA-pinned toolchain
    // action having an explicit numeric toolchain is. Read the version the
    // workflow uses rather than hard-coding it, so a routine upgrade does not
    // fail a test that is not about the upgrade.
    let pinned_toolchain = release
        .lines()
        .find_map(|line| line.trim().strip_prefix("toolchain: "))
        .expect("the release workflow pins a toolchain");
    assert!(
        pinned_toolchain
            .split('.')
            .all(|part| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit())),
        "the toolchain must be an explicit version, found {pinned_toolchain}"
    );
    assert_eq!(
        release.matches("dtolnay/rust-toolchain@").count(),
        release
            .matches(&format!("toolchain: {pinned_toolchain}"))
            .count(),
        "a SHA-pinned rust-toolchain action needs an explicit numeric toolchain"
    );
    for workflow in [&release, &verify] {
        assert!(!workflow.contains("cargo install rust-script"));
        assert!(workflow.contains("bash scripts/install-ci-cargo-tool.sh rust-script"));
    }
    assert!(!release.contains("cargo install cargo-cyclonedx"));
    assert!(
        release.contains("bash .router-ci-tools/scripts/install-ci-cargo-tool.sh cargo-cyclonedx"),
        "the release SBOM must use the installer from the verified workflow revision"
    );
    let tool_releases = read_lf("scripts/ci/cargo-tools/releases.tsv");
    for tool in ["cargo-audit", "cargo-cyclonedx", "rust-script"] {
        let row = tool_releases
            .lines()
            .find(|line| line.split('\t').next() == Some(tool))
            .expect("a release tool must have a verified crates.io source");
        let fields: Vec<_> = row.split('\t').collect();
        assert_eq!(
            fields.len(),
            3,
            "tool release {tool} must have three fields"
        );
        let version = fields[1];
        assert!(
            version.split('.').count() == 3
                && version.split('.').all(|part| {
                    !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit())
                }),
            "tool {tool} must pin an exact release"
        );
        assert_eq!(fields[2].len(), 64, "tool {tool} must pin a SHA-256 digest");
        assert!(fields[2].bytes().all(|byte| byte.is_ascii_hexdigit()));
        let lock = read_lf(&format!("scripts/ci/cargo-tools/{tool}/Cargo.lock"));
        assert_eq!(lockfile_package_version(&lock, tool), Some(version));
    }
    assert!(
        release.contains("cargo cyclonedx --format json --all-features --all --spec-version 1.5")
    );
    assert!(release.contains("(.components | length > 1) and (.dependencies | length > 0)"));
    assert!(release.contains("ref: ${{ needs.resolve-release-source.outputs.sha }}"));
    assert!(
        release.contains("link-assistant-router-${RELEASE_VERSION}-${PLATFORM}.tar.gz"),
        "release assets must be named per platform, not per architecture alone"
    );
    for target in [
        "x86_64-unknown-linux-gnu",
        "aarch64-unknown-linux-gnu",
        "aarch64-apple-darwin",
        "x86_64-apple-darwin",
    ] {
        assert!(
            release.contains(target),
            "release must publish binaries for {target}"
        );
    }
    assert!(
        release.contains("cargo build --locked --release --bins --target ${{ matrix.target }}"),
        "each matrix leg must build its own target explicitly"
    );
    assert!(
        release.contains("shasum -a 256 -- *.tar.gz *.cdx.json"),
        "macOS runners have no sha256sum, so checksums need a shasum fallback"
    );
    assert!(
        release.contains("sha256sum -- *.tar.gz *.cdx.json"),
        "checksums must be digested from inside dist/ so consumers see flat names"
    );
    assert!(
        release.contains("verify-macos-client-lifecycle:") && release.contains("runs-on: macos-26"),
        "the release must exercise the client lifecycle on macOS"
    );
    assert!(
        release.contains("node scripts/check-release-macos-lifecycle.mjs dist/package"),
        "the macOS job must test the extracted release binaries"
    );
    assert!(
        release.contains("-L \"127.0.0.1:18080:${ROUTER_REMOTE_ADDRESS}\""),
        "the macOS lifecycle must reach the remote router over an SSH forward"
    );
    assert!(release.contains("subject-path: dist/*"));
    assert!(release.contains("gh attestation verify \"$artifact\""));
    assert!(release.contains("Verify tag and package version"));
    assert!(release.contains("Verify published image attestation"));
    assert!(release.contains("gh release view \"v${RELEASE_VERSION}\""));
}

#[test]
fn dependency_audit_fails_on_warnings() {
    let audit = read_lf(".cargo/audit.toml");

    assert!(
        audit.contains("[output]") && audit.contains(r#"deny = ["warnings"]"#),
        "cargo-audit warnings must fail CI instead of producing a green check"
    );
}

#[test]
fn release_workflow_prevents_silent_lockfile_rewrites() {
    let workflow = read_lf(".github/workflows/release.yml");

    assert!(
        workflow.contains("cargo check --locked"),
        "CI must validate the committed lockfile before another Cargo command can rewrite it"
    );
    for command in [
        "cargo clippy --locked",
        "cargo test --locked",
        "cargo build --locked",
        "cargo package --locked",
    ] {
        assert!(
            workflow.contains(command),
            "CI command `{command}` must fail instead of silently repairing Cargo.lock"
        );
    }
}

#[test]
fn release_workflow_enforces_single_platform_coverage() {
    let workflow = read_lf(".github/workflows/release.yml");

    let coverage = workflow
        .split_once("  coverage:\n")
        .expect("CI must define a dedicated coverage job")
        .1
        .split_once("\n  # === BUILD ===")
        .expect("coverage must run alongside tests before the build job")
        .0;

    assert!(coverage.contains("runs-on: ubuntu-24.04"));
    assert!(
        !coverage.contains("matrix."),
        "instrumented coverage should run on exactly one platform"
    );
    assert!(coverage.contains("cargo llvm-cov"));
    assert!(
        coverage.contains("cargo llvm-cov clean --workspace"),
        "coverage must discard stale profiles before collecting a new measurement"
    );
    assert!(coverage.contains("rust-script scripts/check-coverage.rs"));
    assert!(coverage.contains("GITHUB_STEP_SUMMARY"));
    assert!(
        !coverage.contains("continue-on-error: true"),
        "instrumentation and coverage failures must fail closed"
    );

    let build = workflow
        .split_once("\n  build:\n")
        .and_then(|(_, jobs)| jobs.split_once("\n  auto-release:\n"))
        .expect("CI must define the package build before auto release")
        .0;
    let build_dependencies = build
        .lines()
        .find_map(|line| line.strip_prefix("    needs: ["))
        .and_then(|needs| needs.strip_suffix(']'))
        .expect("the package build should declare its prerequisites");
    let requires_coverage = build_dependencies
        .split(',')
        .any(|job| job.trim() == "coverage");
    assert!(
        requires_coverage && build.contains("needs.coverage.result == 'success'"),
        "the package build must be gated by coverage"
    );
}

#[test]
fn coverage_gate_is_behaviorally_tested_in_ci() {
    let workflow = read_lf(".github/workflows/release.yml");

    assert!(
        workflow.contains("rust-script --test scripts/check-coverage.rs"),
        "CI must test the independent absolute-floor, ratchet, and baseline-update rules"
    );
    assert!(
        fs::metadata(repository::path("coverage-baseline.txt")).is_ok(),
        "the reviewable line-coverage baseline must be committed"
    );
}

#[test]
fn coverage_tool_install_is_idempotent_after_cache_restore() {
    let workflow = read_lf(".github/workflows/release.yml");
    let coverage = workflow
        .split_once("  coverage:\n")
        .expect("CI must define a dedicated coverage job")
        .1
        .split_once("\n  build:\n")
        .expect("coverage must run before the build job")
        .0;

    assert!(coverage.contains("LLVM_COV_VERSION: '0.9.2'"));
    assert!(
        coverage.contains(
            r#"cargo llvm-cov --version 2>/dev/null | grep -Fqx "cargo-llvm-cov $LLVM_COV_VERSION""#
        ),
        "a restored coverage binary at the pinned version should be reused"
    );
    assert!(
        coverage.contains(
            r#"cargo install cargo-llvm-cov --version "$LLVM_COV_VERSION" --locked --force"#
        ),
        "a stale cached coverage binary should be replaced using the same pin"
    );
}

#[test]
fn lockfile_package_version_handles_windows_line_endings() {
    let lockfile = "[[package]]\r\nname = \"dependency\"\r\nversion = \"1.1.4\"\r\n\r\n[[package]]\r\nname = \"link-assistant-router\"\r\nversion = \"0.13.0\"\r\n";

    assert_eq!(
        lockfile_package_version(lockfile, "link-assistant-router"),
        Some("0.13.0")
    );
}

#[test]
fn release_workflow_maps_crates_io_token_fallback_to_cargo_native_env() {
    let workflow = read_lf(".github/workflows/release.yml");

    let mapping = "CARGO_REGISTRY_TOKEN: ${{ steps.crates-io-auth.outputs.token || secrets.CARGO_REGISTRY_TOKEN || secrets.CARGO_TOKEN }}";
    assert!(
        workflow.contains(mapping),
        "release workflow should support both CARGO_REGISTRY_TOKEN and CARGO_TOKEN secrets"
    );
    assert_eq!(
        workflow.matches(mapping).count(),
        1,
        "the final publish step should use Cargo's native token variable"
    );
    let global_env = workflow
        .split_once("\njobs:\n")
        .expect("release workflow should define jobs")
        .0;
    assert!(
        !global_env.contains("CARGO_REGISTRY_TOKEN:"),
        "the publish token must be step-scoped, not exposed to every job (issue #648)"
    );
    assert!(
        !workflow
            .contains("CARGO_TOKEN: ${{ secrets.CARGO_REGISTRY_TOKEN || secrets.CARGO_TOKEN }}"),
        "workflow should not map fallback secrets only to the non-native CARGO_TOKEN env var"
    );
}

#[test]
fn release_workflow_publishes_crates_io_with_oidc_trusted_publishing() {
    // Issue #797: the crate job exchanges its OIDC token for a short-lived
    // crates.io token; long-lived secrets are only an explicit fallback.
    let workflow = read_lf(".github/workflows/release.yml");
    let job = workflow
        .split_once("\n  finalize-release:\n")
        .expect("release workflow should define finalize-release")
        .1;
    let job = job
        .split_once("\n  # === MANUAL CHANGELOG PR")
        .map_or(job, |(job, _)| job);
    assert!(
        job.contains("      id-token: write\n"),
        "crate publishing needs id-token: write"
    );
    let auth = job
        .find("uses: rust-lang/crates-io-auth-action@")
        .expect("crate publishing must use rust-lang/crates-io-auth-action");
    let publish = job
        .find("rust-script scripts/publish-crate.rs")
        .expect("publish step");
    assert!(auth < publish, "authenticate before publishing");
    assert!(job.contains("id: crates-io-auth"));
    assert!(job.contains("if: vars.CRATES_IO_TOKEN_FALLBACK != 'true'"));
    assert!(!job.contains("continue-on-error"));
}

#[test]
fn release_workflow_adds_crates_io_link_to_github_releases() {
    let workflow = fs::read_to_string(repository::path(".github/workflows/release.yml"))
        .expect("release workflow should be readable");
    let release_script = fs::read_to_string(repository::path("scripts/create-github-release.rs"))
        .expect("release script should be readable");

    let crates_url_arg = "--crates-io-url \"https://crates.io/crates/link-assistant-router\"";
    assert_eq!(
        workflow.matches(crates_url_arg).count(),
        1,
        "the shared GitHub release job should include the crates.io package URL"
    );
    assert!(
        release_script
            .contains("https://img.shields.io/crates/v/link-assistant-router.svg?label=crates.io"),
        "release notes should render a visible crates.io badge"
    );
}

#[test]
fn release_script_avoids_unsupported_regex_lookaround() {
    let release_script = fs::read_to_string(repository::path("scripts/create-github-release.rs"))
        .expect("release script should be readable");

    for token in ["(?=", "(?<=", "(?!", "(?<!"] {
        assert!(
            !release_script.contains(token),
            "release script should not use Rust regex look-around token `{token}`"
        );
    }
    assert!(
        release_script.contains(r#"Regex::new(r"(?m)^## \[")"#)
            && release_script.contains("next_section_re.find(body)"),
        "release script should find the next changelog section without look-around"
    );
}

#[test]
fn readme_exposes_release_status_badges() {
    let readme =
        fs::read_to_string(repository::path("README.md")).expect("README should be readable");

    assert!(
        readme
            .contains("https://img.shields.io/crates/v/link-assistant-router.svg?label=crates.io"),
        "README should show the crates.io version badge"
    );
    assert!(
        readme.contains("https://img.shields.io/docsrs/link-assistant-router?label=docs.rs"),
        "README should show the docs.rs badge"
    );
    assert!(
        readme.contains(
            "https://img.shields.io/docker/v/konard/link-assistant-router?label=docker%20hub"
        ),
        "README should show the Docker Hub image version badge"
    );

    // The legacy `/workflows/<name>/badge.svg` form is not branch-scoped, so it
    // reports the newest run on *any* branch — a failing PR branch made the
    // README claim main was broken while main was green.
    assert!(
        !readme.contains("/workflows/CI%2FCD%20Pipeline/badge.svg"),
        "the CI badge must not use the unscoped legacy URL"
    );
    assert!(
        readme.contains(
            "https://github.com/link-assistant/router/actions/workflows/release.yml/badge.svg?branch=main"
        ),
        "the CI badge must report the default branch explicitly"
    );

    // A hardcoded minimum Rust version drifts out of date silently; read it
    // from the manifest instead so the badge cannot contradict the build.
    assert!(
        !readme.contains("badge/rust-1.70"),
        "the Rust badge must not hardcode a version that Cargo.toml contradicts"
    );
    assert!(
        readme.contains("query=%24.package.rust-version"),
        "the Rust badge should read rust-version from Cargo.toml"
    );
}

/// The advertised minimum Rust version must be the one the manifest declares.
#[test]
fn readme_rust_badge_tracks_the_manifest() {
    let manifest =
        fs::read_to_string(repository::path("Cargo.toml")).expect("manifest should be readable");
    let declared = manifest
        .lines()
        .find_map(|line| line.strip_prefix("rust-version = "))
        .map(|value| value.trim().trim_matches('"').to_string())
        .expect("Cargo.toml should declare rust-version");

    let readme =
        fs::read_to_string(repository::path("README.md")).expect("README should be readable");
    // The badge renders the manifest value, so the README must not also state a
    // different one in prose.
    assert!(
        !readme.contains("rust-1.70"),
        "README still advertises Rust 1.70 while the manifest declares {declared}"
    );
}

#[test]
fn release_workflow_publishes_synced_docker_hub_image_before_crate() {
    let workflow = read_lf(".github/workflows/release.yml");

    assert!(
        workflow.contains("DOCKERHUB_IMAGE: konard/link-assistant-router"),
        "workflow should publish the router image under the konard Docker Hub account"
    );
    assert_eq!(
        workflow
            .matches("password: ${{ steps.dockerhub-auth.outputs.password }}")
            .count(),
        3,
        "Docker build, manifest and provenance-verification jobs should use the proved Docker Hub credential"
    );
    assert_eq!(
        workflow
            .matches("username: ${{ steps.dockerhub-auth.outputs.username }}")
            .count(),
        3,
        "Docker build, manifest and provenance-verification jobs should use the selected Docker Hub identity"
    );
    assert_eq!(
        workflow.matches("id: dockerhub-auth").count(),
        3,
        "each Docker Hub login should have its own credential selection step"
    );
    assert!(
        !workflow.contains("password: ${{ secrets.DOCKERHUB_TOKEN }}"),
        "Docker Hub logins must not bypass trusted publishing with the fallback secret"
    );
    assert_eq!(
        workflow.matches("docker/login-action@").count(),
        6,
        "Docker build, manifest and provenance-verification jobs should log in to both GHCR and Docker Hub"
    );
    assert_eq!(
        workflow.matches("docker/metadata-action@").count(),
        1,
        "the shared native matrix should preserve standard OCI image metadata"
    );
    assert_eq!(
        workflow.matches("docker/build-push-action@").count(),
        1,
        "all native matrix legs should share one image build step"
    );

    let finalization = workflow
        .split_once("\n  finalize-release:\n")
        .expect("artifact-gated finalization job")
        .1;
    let publish = finalization.find("- name: Publish to Crates.io").unwrap();
    let wait = finalization
        .find("- name: Wait for Crate availability on Crates.io")
        .unwrap();
    let promote = finalization
        .find("- name: Promote verified release to stable and latest")
        .unwrap();
    assert!(publish < wait && wait < promote);
    assert!(finalization.contains("needs.publish-docker-manifests.result == 'success'"));
    assert!(finalization.contains("needs.publish-release-artifacts.result == 'success'"));
}

#[test]
fn release_scripts_check_all_release_artifacts() {
    let release_check = fs::read_to_string(repository::path("scripts/check-release-needed.rs"))
        .expect("release check script should be readable");
    let wait_for_crate = fs::read_to_string(repository::path("scripts/wait-for-crate.rs"))
        .expect("crate availability wait script should be readable");
    let release_script = fs::read_to_string(repository::path("scripts/create-github-release.rs"))
        .expect("release script should be readable");

    assert!(
        release_check.contains("check_docker_hub_tag"),
        "release-needed check should include Docker Hub tag state"
    );
    assert!(
        release_check.contains("check_github_release"),
        "release-needed check should include GitHub release state"
    );
    assert!(
        wait_for_crate.contains("crates.io/api/v1/crates"),
        "release workflow should have a reusable crates.io availability wait"
    );
    assert!(
        release_script.contains("--docker-hub-url"),
        "GitHub release creation should accept a Docker Hub URL"
    );
    assert!(
        release_script.contains("fn docker_hub_badge")
            && release_script.contains("badge_escape(&image_tag)"),
        "GitHub release notes should include a version-specific Docker image badge"
    );
}

fn rust_builder_tag(dockerfile: &str) -> Option<&str> {
    dockerfile.lines().find_map(|line| {
        let trimmed = line.trim();
        let rest = trimmed.strip_prefix("FROM rust:")?;
        let mut parts = rest.split_whitespace();
        let tag = parts.next()?;
        if parts.next() == Some("AS") && parts.next() == Some("builder") {
            Some(tag)
        } else {
            None
        }
    })
}

fn docker_builder_stage(dockerfile: &str) -> Option<&str> {
    let start = dockerfile.find("FROM rust:")?;
    let rest = &dockerfile[start..];
    let end = rest.find("\nFROM ").unwrap_or(rest.len());
    Some(&rest[..end])
}

fn dockerfile_apt_installs(section: &str, package: &str) -> bool {
    section
        .lines()
        .map(|line| line.trim().trim_end_matches('\\').trim())
        .any(|line| line == package || line.starts_with(&format!("{package} ")))
}

/// The crate's own `rust-version`, so the floor this test enforces cannot
/// drift away from the one Cargo enforces.
fn minimum_supported_rust_version() -> String {
    let manifest =
        fs::read_to_string(repository::path("Cargo.toml")).expect("Cargo.toml should be readable");
    manifest
        .lines()
        .find_map(|line| line.strip_prefix("rust-version = "))
        .map(|value| value.trim().trim_matches('"').to_string())
        .expect("Cargo.toml should declare rust-version")
}

fn rust_builder_tag_tracks_supported_toolchain(tag: &str) -> bool {
    let tag = tag.split('@').next().unwrap_or(tag);
    if tag == "1-slim-trixie" {
        true
    } else {
        let parse = |version: &str| {
            let mut parts = version.split('.');
            let major = parts.next().and_then(|part| part.parse::<u64>().ok());
            let minor = parts.next().and_then(|part| part.parse::<u64>().ok());
            (major, minor)
        };
        let (floor_major, floor_minor) = parse(&minimum_supported_rust_version());
        let (major, minor) = parse(tag.split('-').next().unwrap_or_default());

        matches!((major, minor), (Some(major), Some(minor))
            if (major, minor) >= (floor_major.unwrap_or(1), floor_minor.unwrap_or(0)))
    }
}

#[test]
fn external_container_bases_are_digest_pinned() {
    for path in ["Dockerfile", "docker/tunnel/Dockerfile"] {
        let dockerfile = read_lf(path);
        for line in dockerfile.lines().filter(|line| line.starts_with("FROM ")) {
            let image = line
                .split_whitespace()
                .nth(1)
                .expect("FROM image reference");
            if image == "runtime-base" {
                continue;
            }
            assert!(
                image.contains("@sha256:")
                    && image
                        .rsplit_once("@sha256:")
                        .is_some_and(|(_, digest)| digest.len() == 64),
                "{path} base image must use an immutable digest: {line}"
            );
        }
    }
}

fn package_version(manifest: &str) -> Option<&str> {
    manifest
        .lines()
        .find_map(|line| quoted_value(line.trim(), "version"))
}

fn lockfile_package_version<'a>(lockfile: &'a str, package_name: &str) -> Option<&'a str> {
    let mut in_package = false;
    let mut found_package = false;
    let mut found_version = None;

    for line in lockfile.lines() {
        let trimmed = line.trim();
        if trimmed == "[[package]]" {
            if found_package {
                return found_version;
            }
            in_package = true;
            found_package = false;
            found_version = None;
            continue;
        }

        if !in_package {
            continue;
        }

        if quoted_value(trimmed, "name") == Some(package_name) {
            found_package = true;
            if found_version.is_some() {
                return found_version;
            }
        } else if let Some(version) = quoted_value(trimmed, "version") {
            found_version = Some(version);
            if found_package {
                return found_version;
            }
        }
    }

    found_package.then_some(found_version).flatten()
}

fn quoted_value<'a>(line: &'a str, key: &str) -> Option<&'a str> {
    let rest = line.strip_prefix(key)?.trim_start();
    let rest = rest.strip_prefix('=')?.trim_start();
    rest.strip_prefix('"')?.strip_suffix('"')
}

/// Read a repository file with line endings normalised to `\n`.
///
/// A Windows checkout may convert these files to CRLF, which would otherwise
/// break the newline-anchored matching below.
fn read_lf(path: &str) -> String {
    fs::read_to_string(repository::path(path))
        .unwrap_or_else(|e| panic!("{path} should be readable: {e}"))
        .replace("\r\n", "\n")
}
