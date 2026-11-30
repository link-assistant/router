#!/usr/bin/env bash
set -euo pipefail

tool_dir=$(mktemp -d)
archive=lychee-x86_64-unknown-linux-gnu
curl --fail --silent --show-error --location --retry 3 --proto '=https' \
  "https://github.com/lycheeverse/lychee/releases/download/lychee-v0.24.2/$archive.tar.gz" \
  --output "$tool_dir/$archive.tar.gz"
(
  cd "$tool_dir"
  echo "1f4e0ef7f6554a6ed33dd7ac144fb2e1bbed98598e7af973042fc5cd43951c9a  $archive.tar.gz" | sha256sum -c -
  tar -xzf "$archive.tar.gz" --strip-components=1 "$archive/lychee"
  rm -- "$archive.tar.gz"
)
echo "$tool_dir" >> "$GITHUB_PATH"
