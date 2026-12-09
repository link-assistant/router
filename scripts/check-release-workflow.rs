#!/usr/bin/env rust-script
//! Validate release workflow publishing invariants.

use std::fs;
use std::process::exit;

fn main() {
    let workflow = fs::read_to_string(".github/workflows/release.yml")
        .expect("failed to read .github/workflows/release.yml");
    let reconciliation = fs::read_to_string(".github/workflows/verify-releases.yml")
        .expect("failed to read .github/workflows/verify-releases.yml");
    let mirror = fs::read_to_string(".github/workflows/release-dockerhub.yml")
        .expect("failed to read the Docker Hub mirror workflow");
    let recovery = fs::read_to_string(".github/workflows/release-recovery.yml")
        .expect("failed to read the release recovery workflow");
    let cargo_tool_installer = fs::read_to_string("scripts/install-ci-cargo-tool.sh")
        .expect("failed to read scripts/install-ci-cargo-tool.sh");

    let required_snippets = [
        "auto-release:",
        "manual-release:",
        "publish-docker-images:",
        "publish-docker-manifests:",
        "packages: write",
        "CARGO_REGISTRY_TOKEN: ${{ steps.crates-io-auth.outputs.token || secrets.CARGO_REGISTRY_TOKEN || secrets.CARGO_TOKEN }}",
        "rust-script scripts/wait-for-crate.rs",
        "bash scripts/install-ci-cargo-tool.sh rust-script",
        "bash scripts/install-ci-cargo-tool.sh cargo-audit",
        "bash scripts/audit-ci-lockfiles.sh rust",
        "bash scripts/audit-ci-lockfiles.sh npm",
        "bash scripts/audit-ci-lockfiles.sh python",
        "bash scripts/audit-ci-lockfiles.sh snapshot \"$RELEASE_SHA\" \"$inputs\"",
        "test \"$(git rev-parse HEAD)\" = \"$GITHUB_SHA\"",
        "working-directory: .router-ci-tools",
        "needs.release-preflight.result == 'success'",
        "node scripts/release-preflight.mjs",
        "bash scripts/install-ci-cargo-tool.sh cargo-cyclonedx",
        "bash .router-ci-tools/scripts/install-ci-cargo-tool.sh cargo-cyclonedx",
        "cargo cyclonedx --format json --all-features --all --spec-version 1.5",
        "--manifest-path rust/Cargo.toml",
        "--override-filename link-assistant-router.cdx",
        "mv rust/link-assistant-router.cdx.json",
        "artifact-metadata: write",
        "cancel-in-progress: ${{ github.event_name == 'pull_request' }}",
        "queue: ${{ github.event_name == 'pull_request' && 'single' || 'max' }}",
        "cancel-in-progress: false",
        "npm run build 2>&1 | tee /tmp/admin-ui-build.log",
        "git diff --exit-code -- ui/dist",
        "toolchain: ",
        "docker/login-action@",
        "docker/setup-buildx-action@",
        "docker/metadata-action@",
        "docker/build-push-action@",
        "actions/attest-build-provenance@",
        "publish-release-artifacts:",
        // Darwin legs need a longer deadline than Linux (issue #803).
        "timeout-minutes: ${{ matrix.timeout-minutes }}",
        "publish-integration-artifacts:",
        "publish-npm:",
        "publish-crate:",
        "publish-python:",
        "needs.publish-npm.result == 'success'",
        ".\"publish-python\"] | all(.result == \"success\")",
        "--source-ref \"refs/tags/v${RELEASE_VERSION}\"",
        "--source-digest \"${RELEASE_COMMIT}\"",
        "actions/workflows/release.yml/dispatches",
        "return_run_details=true",
        "node scripts/confirm-tagged-release.mjs",
        "subject-path: dist/*",
        "provenance: mode=max",
        "sbom: true",
        "node scripts/upload-release-asset-group.mjs upload dist",
        "gh attestation verify",
        "Verify tag and package version",
        "gh release view \"v${RELEASE_VERSION}\"",
        "platform: linux/amd64",
        "platform: linux/arm64",
        "runner: ubuntu-24.04-arm",
        "runs-on: ${{ matrix.runner }}",
        "platforms: ${{ matrix.platform }}",
        "push-by-digest=true",
        "cache-from: type=gha",
        "cache-to: type=gha,mode=max",
        "docker buildx imagetools create",
        "rust-script scripts/check-docker-platforms.rs",
        "bash scripts/verify-ghcr-visibility.sh",
        "GHCR_IMAGE: ghcr.io/link-assistant/router",
        "org.opencontainers.image.source=https://github.com/link-assistant/router",
        "ghcr.io/${{ github.repository }}",
        "labels: ${{ steps.image-labels.outputs.labels }}",
        "grep -v '^org.opencontainers.image.revision='",
        "needs: [javascript, release-javascript, resolve-release-source, create-github-release]",
        "release-javascript:",
        "sha: ${{ needs.resolve-release-source.outputs.sha }}",
        "release-commit: ${{ steps.tag-commit.outputs.commit }}",
        "ref: ${{ needs.resolve-release-source.outputs.sha }}",
        "org.opencontainers.image.revision=${RELEASE_COMMIT}",
        "rust-script scripts/check-release-provenance.rs",
        "verify-release-provenance:",
        "--crates-io-url \"https://crates.io/crates/link-assistant-router\"",
        "--docker-hub-url \"https://hub.docker.com/r/konard/link-assistant-router\"",
        "rust-script scripts/check-github-releases.rs --repository \"${{ github.repository }}\" --default-branch main",
    ];

    let mut failures = Vec::new();
    for snippet in required_snippets {
        if !workflow.contains(snippet) {
            failures.push(format!(
                "missing required release workflow snippet: {snippet}"
            ));
        }
    }
    if !cargo_tool_installer.contains("--locked --force") {
        failures.push("Cargo tools must replace cached binaries from the reviewed lock".to_string());
    }

    if count_occurrences(&workflow, "packages: write") < 2 {
        failures.push("Docker build and manifest jobs must grant packages: write".to_string());
    }

    if count_occurrences(&workflow, "docker/login-action@") != 3
        || count_occurrences(&mirror, "docker/login-action@") != 1
        || workflow.contains("id: dockerhub-auth")
        || !mirror.contains("DOCKERHUB_IMAGE: konard/link-assistant-router")
        || !mirror.contains("password: ${{ steps.dockerhub-auth.outputs.password }}")
        || !workflow.contains("needs: [javascript, resolve-release-source, finalize-release, publish-docker-manifests]")
        || !workflow.contains("needs.finalize-release.result == 'success'")
    {
        failures.push("GHCR must publish independently and Docker Hub must mirror after stable promotion".to_string());
    }

    if count_occurrences(&workflow, "docker/build-push-action@") != 1 {
        failures
            .push("the variant-and-architecture matrix must use one shared build step".to_string());
    }

    if workflow.contains("docker/setup-qemu-action") {
        failures.push("release images must not use QEMU emulation".to_string());
    }

    let artifact_downloader = fs::read_to_string(".github/actions/download-artifact/action.yml")
        .expect("failed to read the checked-in artifact download action");
    for line in workflow
        .lines()
        .chain(reconciliation.lines())
        .chain(mirror.lines())
        .chain(recovery.lines())
        .chain(artifact_downloader.lines())
        .map(|line| line.trim_start().trim_start_matches("- "))
        .filter_map(|line| line.strip_prefix("uses:"))
    {
        let target = line
            .split_once(" #")
            .map_or(line, |(target, _)| target)
            .trim();
        // Local reusable workflow code is part of the checked-out commit and
        // is audited by the JavaScript-first structural workflow checker.
        if target.starts_with("./.github/workflows/") {
            if !std::path::Path::new(target).is_file() {
                failures.push(format!("local reusable workflow is missing: {target}"));
            }
            continue;
        }
        if let Some(local) = target
            .strip_prefix("./.router-ci-tools/")
            .or_else(|| target.strip_prefix("./"))
        {
            if !std::path::Path::new(local).join("action.yml").is_file() {
                failures.push(format!("local composite action is missing: {local}"));
            }
            continue;
        }
        let revision = target
            .split_once('@')
            .map(|(_, revision)| revision)
            .unwrap_or_default();
        if revision.len() != 40 || !revision.bytes().all(|byte| byte.is_ascii_hexdigit()) {
            failures.push(format!(
                "workflow action is not pinned to an immutable commit: {target}"
            ));
        }
    }

    let toolchain_actions = count_occurrences(&workflow, "dtolnay/rust-toolchain@")
        + count_occurrences(&reconciliation, "dtolnay/rust-toolchain@");
    // The version is not the invariant -- every SHA-pinned toolchain action
    // selecting an explicit numeric toolchain is. Read the one the workflow
    // pins rather than hard-coding it, so a routine upgrade does not fail a
    // check that is not about the upgrade.
    let selected = workflow
        .lines()
        .find_map(|line| line.trim().strip_prefix("toolchain: "))
        .unwrap_or_default()
        .to_string();
    if selected.is_empty()
        || !selected
            .split('.')
            .all(|part| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit()))
    {
        failures.push(format!(
            "the release workflow must pin an explicit numeric toolchain, found {selected:?}"
        ));
    }
    let needle = format!("toolchain: {selected}");
    let pinned_toolchains =
        count_occurrences(&workflow, &needle) + count_occurrences(&reconciliation, &needle);
    if toolchain_actions != pinned_toolchains {
        failures.push("every Rust action must select the reviewed numeric toolchain".to_string());
    }

    // Resolve the mutable tag using a shell-only job, gate its immutable SHA,
    // then use that exact SHA for preparation and packaging (issues #191, #759).
    if count_occurrences(&workflow, "ref: refs/tags/v${{ env.RELEASE_VERSION }}") != 0 {
        failures.push(
            "packaging jobs must check out the resolved release commit, not the tag ref"
                .to_string(),
        );
    }

    if count_occurrences(
        &workflow,
        "ref: ${{ needs.resolve-release-source.outputs.sha }}",
    ) < 6
    {
        failures.push(
            "every image, binary, and verification job must check out the release tag commit"
                .to_string(),
        );
    }

    // Checksum files must name the assets the way `gh release download` writes them.
    if workflow.contains("sha256sum dist/*") || workflow.contains("shasum -a 256 dist/*") {
        failures.push(
            "checksum files must be generated from inside dist/ so they list flat names"
                .to_string(),
        );
    }

    if count_occurrences(&workflow, "sha256sum -c") < 2 {
        failures.push(
            "packaging and the post-publication guard must both verify checksums the way a consumer does"
                .to_string(),
        );
    }

    if !reconciliation.contains("rust-script scripts/check-release-provenance.rs") {
        failures.push(
            "the scheduled reconciliation must re-verify published release provenance".to_string(),
        );
    }

    if count_occurrences(&workflow, "push-by-digest=true") != 1 {
        failures.push("every matrix leg must publish its native image by digest".to_string());
    }

    if count_occurrences(&workflow, "docker buildx imagetools create") != 2 {
        failures.push("GHCR must receive a versioned runtime manifest with a guarded latest update".to_string());
    }

    if count_occurrences(&workflow, "rust-script scripts/check-docker-platforms.rs") != 1 {
        failures.push(
            "the shared manifest job must verify every published multi-platform image".to_string(),
        );
    }

    if count_occurrences(&workflow, "bash scripts/verify-ghcr-visibility.sh") != 1 {
        failures
            .push("the shared manifest job must verify anonymous GHCR visibility once".to_string());
    }

    if workflow.contains("docker-build:")
        || workflow.contains("needs: [lint, test, build, docker-build]")
    {
        failures
            .push("release publication must not wait for a disposable Docker build".to_string());
    }

    let release_page = workflow_job(&workflow, "create-github-release");
    if !release_page.is_some_and(|job| {
        job.contains("needs: [javascript, release-javascript, resolve-release-source, release-audit, release-preflight, build]")
            && job.contains("needs.release-audit.result == 'success' && needs.build.result == 'success'")
            && job.contains("inputs.release_mode == 'publish' && startsWith(github.ref, 'refs/tags/v') && needs.release-preflight.result == 'success'")
            && job.contains("--exact-release true")
            && job.contains("--release-state stable")
    }) {
        failures.push(
            "the exact GitHub stable page must follow immutable source validation and primary registry preflight".to_string(),
        );
    }

    let tagged_build = workflow
        .split_once("\n  build:")
        .and_then(|(_, rest)| rest.split_once("\n  auto-release:"))
        .map(|(job, _)| job);
    if !tagged_build.is_some_and(|job| {
        job.contains("needs: [javascript, lint, test, coverage, release-preflight]")
            && job.contains("inputs.release_mode == 'publish' && startsWith(github.ref, 'refs/tags/v')) || needs.release-preflight.result == 'success'")
    }) {
        failures.push("Build Package must wait for credential preflight on publishing tags".into());
    }

    if !workflow.contains("rust-script --test scripts/check-github-releases.rs") {
        failures.push("CI must test GitHub release reconciliation logic".to_string());
    }

    if count_occurrences(
        &workflow,
        "CARGO_REGISTRY_TOKEN: ${{ steps.crates-io-auth.outputs.token || secrets.CARGO_REGISTRY_TOKEN || secrets.CARGO_TOKEN }}",
    ) != 1
    {
        failures.push(
            "the crate publish step must map CARGO_REGISTRY_TOKEN and CARGO_TOKEN secrets to Cargo's native CARGO_REGISTRY_TOKEN env var"
                .to_string(),
        );
    }

    for publisher in ["publish-crate", "publish-npm", "finalize-release"] {
        let prerequisites = if publisher == "finalize-release" {
            "needs: [javascript, release-javascript, resolve-release-source, release-audit, publish-npm, publish-crate]"
        } else {
            "needs: [javascript, release-javascript, resolve-release-source, release-audit, create-github-release, prepare-registry-retry]"
        };
        if !workflow_job(&workflow, publisher).is_some_and(|job| {
            job.contains(prerequisites)
                && job.contains("needs.release-javascript.outputs.rust_allowed == 'true'")
                && job.contains("needs.release-audit.result == 'success'")
        }) {
            failures.push(format!("{publisher} must require exact source gates and only primary publication prerequisites"));
        }
    }
    let crate_steps = [
        "      id-token: write\n",
        "id: crates-io-auth",
        "uses: rust-lang/crates-io-auth-action@",
        "run: rust-script scripts/publish-crate.rs",
        "run: rust-script scripts/wait-for-crate.rs",
        "await verifyPublicCrate(process.env.RELEASE_VERSION)",
        "run: node scripts/upload-release-asset-group.mjs upload dist-crate",
    ];
    if !workflow_job(&workflow, "publish-crate").is_some_and(|job| has_ordered_steps(job, crate_steps)) {
        failures.push("the crate job must authenticate with OIDC, publish and verify the exact crate before attaching it".to_string());
    }

    let finalization_steps = [
        "needs.publish-npm.result == 'success' && needs.publish-crate.result == 'success'",
        "run: node .router-ci-tools/scripts/release-channels.mjs",
        "--prerelease=false --latest\n",
        "--prerelease=false --latest=false\n",
        concat!(
            "run: rust-script scripts/check-github-releases.rs ",
            "--repository \"${{ github.repository }}\" --default-branch main ",
            "--release-version \"${RELEASE_VERSION}\" --historical-orphans warn --release-state stable",
        ),
    ];
    if !workflow_job(&workflow, "finalize-release").is_some_and(|job| has_ordered_steps(job, finalization_steps)) {
        failures.push("the GitHub channel must advance after npm and crate verification, then verify the exact stable tag".to_string());
    }

    // A workflow-level secret reaches every job, pull request tests included;
    // only the publish steps may see the token (issue #648).
    // Line-based so a CRLF checkout parses the same.
    if workflow
        .lines()
        .take_while(|line| line.trim_end() != "jobs:")
        .any(|line| line.contains("CARGO_REGISTRY_TOKEN:"))
    {
        failures.push("CARGO_REGISTRY_TOKEN must be step-scoped, not workflow-level".to_string());
    }

    // Dispatch inputs are attacker-shaped text; expanding them inside a shell
    // script lets a quote end the argument. Pass them through `env:` instead.
    for line in workflow
        .lines()
        .filter(|line| line.trim_start().starts_with("run:"))
    {
        if line.contains("${{ github.event.inputs.") || line.contains("${{ inputs.") {
            failures.push(format!(
                "pass workflow inputs to run: through env, not ${{{{ }}}} expansion: {}",
                line.trim()
            ));
        }
    }

    // `always()` alone starts a job even after the run is cancelled. Step-level
    // `if: always()` stays allowed: it uploads diagnostics from a failed job.
    for line in workflow.lines() {
        let job_condition = line.starts_with("    if:") || line.starts_with("      always()");
        if job_condition && line.contains("always()") && !line.contains("!cancelled()") {
            failures.push(format!(
                "always() conditions must also require !cancelled(): {}",
                line.trim()
            ));
        }
    }

    // Mutable runner aliases switch OS versions without a diff here: in
    // September 2026 every ubuntu-latest job announced the move to Ubuntu 26.
    for (path, text) in all_workflows() {
        failures.extend(image_index_argument_failures(&path, &text));
        for line in text
            .lines()
            .filter(|line| !line.trim_start().starts_with('#'))
        {
            if line.contains("ubuntu-latest") || line.contains("macos-latest") {
                failures.push(format!(
                    "{path}: pin the runner OS version instead of a -latest alias: {}",
                    line.trim()
                ));
            }
        }
    }

    if count_occurrences(
        &workflow,
        "--crates-io-url \"https://crates.io/crates/link-assistant-router\"",
    ) != 1
    {
        failures.push(
            "the shared GitHub release must include the crates.io release badge/link".to_string(),
        );
    }

    if count_occurrences(
        &workflow,
        "--docker-hub-url \"https://hub.docker.com/r/konard/link-assistant-router\"",
    ) != 1
    {
        failures.push(
            "the shared GitHub release must include the Docker Hub release badge/link".to_string(),
        );
    }

    if failures.is_empty() {
        println!(
            "release workflow builds native images and publishes public, verified multi-platform manifests"
        );
    } else {
        for failure in failures {
            eprintln!("Error: {failure}");
        }
        exit(1);
    }
}

fn all_workflows() -> Vec<(String, String)> {
    let mut workflows: Vec<_> = fs::read_dir(".github/workflows")
        .expect("failed to read .github/workflows")
        .map(|entry| entry.expect("workflow entry").path())
        .filter(|path| path.extension().is_some_and(|extension| extension == "yml"))
        .map(|path| {
            let text = fs::read_to_string(&path).expect("failed to read workflow");
            (path.display().to_string(), text)
        })
        .collect();
    workflows.sort();
    workflows
}

fn count_occurrences(haystack: &str, needle: &str) -> usize {
    haystack.match_indices(needle).count()
}

fn workflow_job<'a>(workflow: &'a str, id: &str) -> Option<&'a str> {
    let marker = format!("\n  {id}:\n");
    let (_, body) = workflow.split_once(marker.as_str())?;
    let end = body
        .match_indices("\n  ")
        .find(|(offset, _)| {
            body[*offset + 3..]
                .lines()
                .next()
                .is_some_and(|line| !line.starts_with([' ', '#']) && line.ends_with(':'))
        })
        .map_or(body.len(), |(offset, _)| offset);
    Some(&body[..end])
}

fn has_ordered_steps<const N: usize>(job: &str, steps: [&str; N]) -> bool {
    steps.into_iter().try_fold(job, |rest, step| {
        rest.split_once(step).map(|(_, rest)| rest)
    }).is_some()
}

fn image_index_argument_failures(path: &str, workflow: &str) -> Vec<String> {
    let mut failures = Vec::new();
    let mut command = String::new();
    let mut start = 1;
    for (index, line) in workflow.lines().enumerate() {
        if command.is_empty() {
            start = index + 1;
        }
        if let Some(part) = line.strip_suffix('\\') {
            command.push_str(part);
            continue;
        }
        command.push_str(line);
        if command.contains("check-release-provenance.rs") {
            let script = command.trim_start();
            let script = script
                .strip_prefix("- run:")
                .or_else(|| script.strip_prefix("run:"))
                .unwrap_or(script);
            let words = literal_shell_words(script);
            let args = match words.as_slice() {
                [runner, script, args @ ..]
                    if runner == "rust-script"
                        && script
                            .trim_start_matches("./")
                            .trim_start_matches(".router-ci-tools/")
                            == "scripts/check-release-provenance.rs" =>
                {
                    args
                }
                _ => &[],
            };
            if let Some(count) = insufficient_image_arguments(args) {
                failures.push(format!(
                    "{path}:{start}: --match-image-indexes requires at least two --image arguments in the same provenance command (found {count})"
                ));
            }
        }
        command.clear();
    }
    failures
}

fn insufficient_image_arguments(args: &[String]) -> Option<usize> {
    let mut args = args.iter().map(String::as_str);
    let mut comparing = false;
    let mut count = 0;
    while let Some(arg) = args.next() {
        match arg {
            "--match-image-indexes" => comparing = true,
            "--image" => {
                if args
                    .next()
                    .is_some_and(|value| !value.is_empty() && !value.starts_with("--"))
                {
                    count += 1;
                }
            }
            "--asset-dir" | "--expected-commit" | "--release-version" | "--repository" => {
                args.next();
            }
            _ => {}
        }
    }
    (comparing && count < 2).then_some(count)
}

// Match literal arguments in an authored workflow command. Keep quoted text
// together, and stop at any unquoted shell operator or comment.
fn literal_shell_words(command: &str) -> Vec<String> {
    let mut words = Vec::new();
    let mut word = String::new();
    let mut started = false;
    let mut quote = None;
    let mut chars = command.chars();
    while let Some(ch) = chars.next() {
        match (quote, ch) {
            (Some(open), close) if open == close => quote = None,
            (None | Some('"'), '\\') => {
                started = true;
                word.extend(chars.next());
            }
            (Some(_), _) => word.push(ch),
            (None, '\'' | '"') => {
                quote = Some(ch);
                started = true;
            }
            (None, ';' | '&' | '|' | '<' | '>') => break,
            (None, '#') if !started => break,
            (None, space) if space.is_whitespace() => {
                if started {
                    words.push(std::mem::take(&mut word));
                    started = false;
                }
            }
            (None, _) => {
                word.push(ch);
                started = true;
            }
        }
    }
    if started {
        words.push(word);
    }
    words
}

#[cfg(test)]
mod tests {
    use super::image_index_argument_failures;

    const FILE: &str = "release.yml";

    #[test]
    fn rejects_the_single_image_regression() {
        let source = r#"        run: |
          rust-script scripts/check-release-provenance.rs \
            --match-image-indexes \
            --image "ghcr.io/${{ github.repository }}:${RELEASE_VERSION}" \
            --asset-dir published --require-complete-assets"#;
        let failures = image_index_argument_failures(FILE, source);
        assert_eq!(failures.len(), 1);
        assert!(failures[0].starts_with("release.yml:2:"));
        assert!(failures[0].ends_with("(found 1)"));
    }

    #[test]
    fn accepts_one_image_without_comparison_and_two_images_with_comparison() {
        let source = r#"        run: rust-script scripts/check-release-provenance.rs --image ghcr.io/router:v1
        run: |
          rust-script .router-ci-tools/scripts/check-release-provenance.rs \
            '--match-image-indexes' --image ghcr.io/router:v1 --image ghcr.io/router:latest"#;
        assert!(image_index_argument_failures(FILE, source).is_empty());
    }

    #[test]
    fn ignores_flags_in_comments_values_and_other_commands() {
        let source = r#"        run: |
          # rust-script scripts/check-release-provenance.rs --match-image-indexes
          rust-script scripts/check-release-provenance.rs --match-image-indexes --image '' --asset-dir "--image example" # --image fake
          rust-script scripts/check-release-provenance.rs --match-image-indexes --image first; echo --image second
          rust-script scripts/check-release-provenance.rs --image other
          rust-script scripts/check-release-provenance.rs --image ghcr.io/router:v1 --asset-dir "--match-image-indexes"
        - run: rust-script ./scripts/check-release-provenance.rs --match-image-indexes"#;
        let failures = image_index_argument_failures(FILE, source);
        assert_eq!(failures.len(), 3);
        assert!(failures[0].ends_with("(found 0)"));
        assert!(failures[1].ends_with("(found 1)"));
        assert!(failures[2].ends_with("(found 0)"));
    }
}
