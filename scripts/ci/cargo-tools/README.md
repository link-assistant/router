# CI Cargo tool dependencies

`releases.tsv` records the crates.io package name, release version and archive SHA-256. `scripts/install-ci-cargo-tool.sh` verifies the published source before installing it with the matching committed lock.

The `cargo-audit` and `cargo-semver-checks` locks use a checksum-verified source patch for `faster-hex` 0.10.1. The affected tool builds enable `std`, so the patch removes the unused `heapless` dependency from their lockfiles. It also calls `__cpuid_count` directly because the pinned Rust toolchain exposes it as a safe intrinsic and treats unused `unsafe` blocks as errors when building this local dependency.

The `cargo-mutants` 27.1.0 patch applies with zero context fuzz to the original
archive verified by `releases.tsv`. It replaces the deprecated filetime call
with the equivalent standard-library mtime update, preserving access time and
the original failure context. It moves `test-log`, used only by the upstream
tests, to dev dependencies. The committed lock removes just the no-longer-used
direct `filetime` edge; `cp_r` still needs the same locked package. No registry
version or checksum changes. Hosted tool installation must qualify this patch
and lock together; local Rust execution remains forbidden.

Set `ROUTER_CARGO_TOOLCHAIN` to pass an explicit `cargo +<toolchain>` selector.
This avoids Cargo's implicit environment-override warning when installing the
stable fuzz driver before selecting the separately pinned nightly fuzz build.

When updating these tools, use the target version's crates.io archive and the checksum from the registry index. In hosted CI after the same-SHA JavaScript gate, verify the archive checksum, extract it and run `cargo update --manifest-path <archive-directory>/Cargo.toml`. Scan the resulting lock for advisories and verify the tool install in its existing consumer jobs. Commit the generated lock with the corresponding release entry and keep the hosted run and artifact digests with the update evidence. The release archives supply their own manifests and are fetched when used.

[Original lock refresh and advisory results](../../../dev/log/issues/810/pulls/811/ci.md#cargo-tool-advisories).
