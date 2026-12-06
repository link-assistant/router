#!/usr/bin/env bash
set -euo pipefail

missing=''
for name in ROUTER_SSH_TARGET ROUTER_SSH_KEY ROUTER_SSH_KNOWN_HOSTS ROUTER_REMOTE_ADDRESS ROUTER_HOST_CLI_TOKEN; do
  if [[ ! ${!name:-} =~ [^[:space:]] ]]; then
    missing+=" $name"
  fi
done

if [[ -z $missing ]]; then
  printf 'configured=true\n' >> "$GITHUB_OUTPUT"
else
  printf 'configured=false\n' >> "$GITHUB_OUTPUT"
  message="Remote macOS lifecycle skipped. Configure all five Actions secrets to enable it. Missing:$missing"
  printf '::notice::%s\n' "$message"
  printf '%s\n' "$message" >> "$GITHUB_STEP_SUMMARY"
fi
