use std::fs;

#[path = "support/repository.rs"]
mod repository;

fn read_lf(path: &str) -> String {
    fs::read_to_string(repository::path(path))
        .unwrap_or_else(|error| panic!("failed to read {path}: {error}"))
        .replace("\r\n", "\n")
}

#[test]
fn release_workflow_uses_the_cyclonedx_filename_that_the_generator_creates() {
    let workflow = read_lf(".github/workflows/release.yml");
    assert!(workflow.contains("--override-filename link-assistant-router.cdx\n"));
    assert!(!workflow.contains("--override-filename link-assistant-router.cdx.json"));
    // The root manifest is a virtual workspace; cargo-cyclonedx writes the SBOM
    // beside the member manifest, so the release job must read it from rust/
    // (issue #801).
    assert!(workflow.contains("--manifest-path rust/Cargo.toml \\\n"));
    assert!(workflow.contains("mv rust/link-assistant-router.cdx.json \\\n"));
    assert!(!workflow.contains("mv link-assistant-router.cdx.json"));
}

/// The Darwin legs of the release artifact matrix need a longer deadline than
/// Linux.
///
/// The fat-LTO release build of the three binaries takes about 8 minutes on
/// the Linux runners and 20-37 minutes on the 3-vCPU `macos-26` VM. Checkout
/// on that runner has taken another 11 minutes, so a Darwin leg can need about
/// 54 minutes in total. On v1.25.3 both Darwin legs were cancelled at the
/// shared 30-minute limit while still in `Build release binaries`. The SBOM,
/// attestation and upload steps never ran, so provenance verification and the
/// npm and Python package publication stayed blocked (issue #803).
#[test]
fn darwin_release_artifact_legs_have_room_to_finish_the_release_build() {
    let workflow = read_lf(".github/workflows/release.yml");
    let job = workflow
        .split_once("\n  publish-release-artifacts:\n")
        .expect("release workflow should publish attested binaries")
        .1
        .split_once("\n  publish-integration-artifacts:\n")
        .expect("integration artifacts should follow the binary matrix")
        .0;
    let job_level: Vec<&str> = job
        .lines()
        .filter(|line| line.starts_with("    timeout-minutes:"))
        .collect();
    assert_eq!(
        job_level,
        ["    timeout-minutes: ${{ matrix.timeout-minutes }}"],
        "the job deadline must come from each matrix leg, not one shared value"
    );

    let matrix = job
        .split_once("        include:\n")
        .expect("the binary matrix should list its legs explicitly")
        .1
        .split_once("\n    runs-on:")
        .expect("the matrix should precede the runner selection")
        .0;
    let legs: Vec<&str> = matrix.split("          - os: ").skip(1).collect();
    assert_eq!(legs.len(), 4, "two Linux and two Darwin legs are expected");
    let mut darwin_legs = 0;
    for leg in legs {
        let os = leg.lines().next().unwrap_or_default().trim();
        let minutes: u32 = leg
            .lines()
            .find_map(|line| line.trim().strip_prefix("timeout-minutes: "))
            .unwrap_or_else(|| panic!("matrix leg {os} must declare timeout-minutes"))
            .parse()
            .unwrap_or_else(|error| panic!("matrix leg {os} timeout must be a number: {error}"));
        match os {
            "darwin" => {
                darwin_legs += 1;
                assert!(
                    minutes >= 75,
                    "a Darwin release leg needs at least 75 minutes, found {minutes}"
                );
            }
            "linux" => assert!(
                (30..=45).contains(&minutes),
                "Linux legs build in about 8 minutes; keep their deadline tight, found {minutes}"
            ),
            other => panic!("unexpected release artifact platform {other}"),
        }
    }
    assert_eq!(
        darwin_legs, 2,
        "both Darwin slices must get the longer deadline"
    );
}

#[test]
fn image_attestation_can_persist_artifact_metadata_without_warnings() {
    let workflow = read_lf(".github/workflows/release.yml");
    let image_job = workflow
        .split_once("  publish-docker-images:\n")
        .expect("release workflow should publish Docker images")
        .1
        .split_once("\n  publish-docker-manifests:\n")
        .expect("image publication should precede manifest publication")
        .0;
    assert!(image_job.contains("artifact-metadata: write"));
}

/// The remaining artifact consumers download verified raw files and extract them outside Node,
/// avoiding the deprecated ZIP code in actions/download-artifact#484.
#[test]
fn artifact_download_avoids_the_known_node_buffer_warning() {
    for path in [
        ".github/workflows/workflows.yml",
        ".github/workflows/upgrade-matrix.yml",
    ] {
        let workflow = read_lf(path);
        assert!(workflow.contains("uses: ./.github/actions/download-artifact"));
        assert!(!workflow.contains("actions/download-artifact@"));
    }
    let release = read_lf(".github/workflows/release.yml");
    assert!(!release.contains("actions/download-artifact"));

    let action = read_lf(".github/actions/download-artifact/action.yml");
    for required in [
        "uses: actions/download-artifact@",
        "skip-decompress: true",
        "digest-mismatch: error",
        "NODE_OPTIONS: --throw-deprecation",
        "scripts/extract-artifacts.py",
    ] {
        assert!(action.contains(required), "missing {required}");
    }
}

/// PR validation can be superseded. Main, tag, and channel writers keep queued runs.
#[test]
fn release_writers_are_not_cancelled_by_a_new_run() {
    let workflow = read_lf(".github/workflows/release.yml");
    let (_, after_concurrency) = workflow.split_once("\nconcurrency:\n").unwrap();
    let header = after_concurrency.split_once("\npermissions:").unwrap().0;
    let group = concat!(
        "group: ${{ github.workflow }}-${{ github.event_name == 'pull_request' && ",
        "format('pr-{0}', github.event.number || github.event.pull_request.number || github.run_id) ",
        "|| github.ref }}\n",
    );
    assert!(header.contains(group));
    assert!(header.contains("cancel-in-progress: ${{ github.event_name == 'pull_request' }}\n"));
    assert!(
        header.contains("queue: ${{ github.event_name == 'pull_request' && 'single' || 'max' }}")
    );
    for group in [
        "release-docker-channels",
        "release-npm-channel",
        "release-github-channel",
    ] {
        assert!(workflow.contains(&format!(
            "group: {group}\n      cancel-in-progress: false\n      queue: max"
        )));
    }
}

#[test]
fn lint_builds_and_checks_the_committed_admin_ui_bundle() {
    let workflow = read_lf(".github/workflows/release.yml");
    assert!(workflow.contains("working-directory: ui\n        run: npm ci"));
    assert!(workflow.contains("npm run build 2>&1 | tee /tmp/admin-ui-build.log"));
    assert!(workflow.contains("Admin console build emitted a warning"));
    assert!(workflow.contains("git diff --exit-code -- ui/dist"));
}

#[test]
fn committed_admin_ui_chunks_stay_below_vites_warning_threshold() {
    for entry in fs::read_dir(repository::path("ui/dist/assets")).expect("UI assets should exist") {
        let entry = entry.expect("UI asset should be readable");
        if entry.path().extension().is_some_and(|ext| ext == "js") {
            let size = entry
                .metadata()
                .expect("UI asset metadata should exist")
                .len();
            assert!(
                size <= 500_000,
                "{} is {size} bytes and triggers Vite's 500 kB chunk warning",
                entry.path().display()
            );
        }
    }
}

#[test]
fn archived_development_evidence_is_not_treated_as_product_source() {
    assert!(read_lf("scripts/check-file-size.rs").contains(r#""dev/log""#));
    assert!(read_lf("Cargo.toml").contains(r#"exclude = ["dev/log/**"]"#));
}

/// Local builds must not accumulate an unbounded incremental cache.
///
/// A debug build links many integration-test binaries plus the `[[bin]]`
/// targets and evicts nothing, so `target/` can grow without bound. CI already
/// sets `CARGO_INCREMENTAL=0`; this keeps local builds matched to it.
#[test]
fn local_builds_disable_the_unbounded_incremental_cache() {
    let config = read_lf(".cargo/config.toml");

    assert!(
        config.contains("incremental = false"),
        "the incremental cache is the largest single contributor to target/ growth"
    );
    assert!(
        config.contains("debug = 1"),
        "full debug info across 41 linked binaries is what makes each one large"
    );
}

/// Local commits run only the generic pre-commit checks, never Cargo.
///
/// Rust formatting, Clippy, tests and the `cargo-sweep`/`cargo-clean` cache
/// hooks were removed on purpose: Rust is verified only by the gated CI, so a
/// commit cannot build (or fill) `target/` behind the developer's back.
#[test]
fn local_commit_hooks_never_run_cargo() {
    let hooks = read_lf(".pre-commit-config.yaml");

    assert!(!hooks.contains("cargo"), "{hooks}");
    assert!(!hooks.contains("scripts/clear-build-cache.sh"), "{hooks}");
    for generic in ["trailing-whitespace", "end-of-file-fixer", "check-yaml"] {
        assert!(
            hooks.contains(generic),
            "{generic} must stay enabled:\n{hooks}"
        );
    }
}

/// Whoever builds locally can still reclaim the cache by hand.
#[test]
fn manual_build_cache_cleanup_remains_available() {
    assert!(
        read_lf("scripts/clear-build-cache.sh").contains("cargo clean"),
        "the manual cleanup must reclaim the complete Cargo build cache"
    );
    assert!(
        read_lf(".gitignore").contains("sweep.timestamp"),
        "the sweep marker is local state, not a tracked file"
    );
}

/// The build script must not name a missing file as a rebuild trigger.
///
/// Cargo treats a missing `rerun-if-changed` path as changed on every run. CI
/// checkouts have no `.git/packed-refs`, so the Windows loop, which runs Cargo
/// once per integration target, rebuilt the whole library for each of them.
#[test]
fn build_script_tracks_only_existing_git_metadata() {
    let script = read_lf("build.rs");

    assert!(script.contains("cargo:rerun-if-changed={path}"), "{script}");
    assert!(
        script.contains("std::path::Path::new(path).exists()"),
        "a missing tracked path makes every Cargo invocation rebuild the library"
    );
}

/// CI compiles through sccache, which still hits when a dependency moves and
/// the `Cargo.lock`-keyed artifact cache misses entirely.
#[test]
fn ci_compiles_through_a_compilation_level_cache() {
    let workflow = read_lf(".github/workflows/release.yml");

    for job in ["lint", "audit", "test", "build"] {
        let declaration = format!("\n  {job}:\n");
        let (_, body) = workflow
            .split_once(declaration.as_str())
            .unwrap_or_else(|| panic!("missing release workflow job {job}"));
        let body = body
            .lines()
            .take_while(|line| line.trim().is_empty() || line.starts_with("    "))
            .collect::<Vec<_>>()
            .join("\n");
        for required in [
            "uses: actions/cache/restore@",
            "uses: mozilla-actions/sccache-action@",
            "RUSTC_WRAPPER=sccache",
            "SCCACHE_GHA_ENABLED=true",
        ] {
            assert!(body.contains(required), "{job} must include {required}");
        }
    }
}

/// A Windows child retaining a test target's handles must identify that target
/// promptly instead of leaving the whole opaque Cargo invocation stuck until
/// the job timeout.
#[test]
fn windows_ci_bounds_every_integration_test_target() {
    let workflow = read_lf(".github/workflows/release.yml");

    // The package lives in `rust/`, so its integration tests are not in `tests/`.
    assert!(workflow.contains("Get-ChildItem rust/tests -File -Filter '*_test.rs'"));
    assert!(workflow.contains("$process.WaitForExit(180000)"));
    assert!(workflow.contains("Windows integration target $target exceeded 180 seconds"));
    assert!(workflow.contains("--test', $target, '--', '--test-threads=1"));
}

/// `RUSTC_WRAPPER` must never be set where the binary is not installed.
///
/// Setting it workflow-wide made every cargo invocation in jobs without the
/// install step fail outright with "could not execute process `sccache`" —
/// three jobs died in under 20 seconds. The wrapper and the step that provides
/// it have to travel together.
#[test]
fn the_compiler_wrapper_is_never_set_workflow_wide() {
    let workflow = read_lf(".github/workflows/release.yml");

    // A workflow-level `env:` block applies to every job, including those that
    // never install sccache.
    let header = workflow.split("\njobs:").next().unwrap_or_default();
    assert!(
        !header.contains("RUSTC_WRAPPER"),
        "the wrapper must be scoped to jobs that install it, not the workflow"
    );
}
