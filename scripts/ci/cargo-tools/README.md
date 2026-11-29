# CI Cargo tool dependencies

`releases.tsv` records the crates.io package name, release version and archive SHA-256. `scripts/install-ci-cargo-tool.sh` verifies the published source before installing it with the matching committed lock.

The `cargo-audit` and `cargo-semver-checks` locks use a checksum-verified source patch for `faster-hex` 0.10.1. The affected tool builds enable `std`, so the patch removes the unused `heapless` dependency from the resolved graph. It also calls `__cpuid_count` directly because the pinned Rust toolchain exposes it as a safe intrinsic and treats unused `unsafe` blocks as errors when building this local dependency.

When updating these tools, use the target version's crates.io archive and the checksum from the registry index. In hosted CI after the same-SHA JavaScript gate, verify the archive checksum, extract it and run `cargo update --manifest-path <archive-directory>/Cargo.toml`. Scan the resulting lock for advisories and verify the tool install in its existing consumer jobs. Commit the generated lock with the corresponding release entry and keep the hosted run and artifact digests with the update evidence. The release archives supply their own manifests and are fetched when used.

[Original lock refresh and advisory results](../../../dev/log/issues/810/pulls/811/ci.md#cargo-tool-advisories).
