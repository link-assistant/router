#!/usr/bin/env bash
set -euo pipefail

missing=()
for name in ROUTER_SSH_TARGET ROUTER_SSH_KEY ROUTER_SSH_KNOWN_HOSTS ROUTER_REMOTE_ADDRESS ROUTER_HOST_CLI_TOKEN; do
  if [[ ! ${!name:-} =~ [^[:space:]] ]]; then
    missing+=("$name")
  fi
done

if [[ ${missing[*]} ]]; then
  printf '::error::Configure the required macOS lifecycle secrets in Settings > Secrets and variables > Actions, then run the release again. Missing: %s\n' "${missing[*]}" >&2
  exit 1
fi
