#!/usr/bin/env bash
# Install a published command with the dependency lock verified in Router CI.
set -euo pipefail

tool=${1:-}
if [[ -z "$tool" ]]; then
  printf 'Usage: %s <package> [--refresh-lock output | cargo install options]\n' "$0" >&2
  exit 2
fi
shift

scripts_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
tool_dir="$scripts_dir/ci/cargo-tools"
version=
while IFS=$'\t' read -r package release checksum; do
  if [[ "$package" == "$tool" ]]; then
    version=$release
    break
  fi
done < "$tool_dir/releases.tsv"
if [[ -z "$version" ]]; then
  printf 'No verified Cargo tool release for %s\n' "$tool" >&2
  exit 2
fi

archive_name="$tool-$version"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
download_crate() {
  local package=$1 release=$2 expected=$3 archive actual
  archive="$work/$package-$release.crate"
  curl --fail --silent --show-error --location --retry 3 --proto '=https' \
    "https://static.crates.io/crates/$package/$package-$release.crate" --output "$archive"
  if command -v sha256sum >/dev/null; then
    actual=$(sha256sum < "$archive")
  else
    actual=$(shasum -a 256 < "$archive")
  fi
  if [[ "${actual%% *}" != "$expected" ]]; then
    printf 'Crate archive checksum mismatch for %s %s\n' "$package" "$release" >&2
    exit 1
  fi
  tar -xzf "$archive" -C "$work"
}

download_crate "$tool" "$version" "$checksum"
case "$tool" in
  cargo-audit|cargo-semver-checks)
    # Both tools request faster-hex's std feature. Cargo still resolves its
    # unused no-alloc heapless dependency because target cfgs ignore features.
    download_crate faster-hex 0.10.1 04839bdf9d8c10f66806fad16b852fc72aab80873aebc3cb69d85b4fa41543ed
    patch -f -p1 -d "$work/faster-hex-0.10.1" < "$tool_dir/faster-hex-std.patch"
    cat >> "$work/$archive_name/Cargo.toml" <<'EOF'

[patch.crates-io]
faster-hex = { path = "../faster-hex-0.10.1" }
EOF
    ;;
esac
cp -- "$tool_dir/$tool/Cargo.lock" "$work/$archive_name/Cargo.lock"
if [[ ${1:-} == --refresh-lock ]]; then
  if [[ $# != 2 || -z $2 ]]; then
    printf 'Specify the candidate lockfile destination after --refresh-lock\n' >&2
    exit 2
  fi
  cargo update --manifest-path "$work/$archive_name/Cargo.toml"
  cp -- "$work/$archive_name/Cargo.lock" "$2"
  exit 0
fi
# The restored binary can have the same tool version but a different lock.
cargo install --path "$work/$archive_name" --locked --force "$@"
