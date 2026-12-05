#!/usr/bin/env bash
set -euo pipefail

archive="$RUNNER_TEMP/gitleaks.tar.gz"
curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
  https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_linux_x64.tar.gz -o "$archive"
printf '%s  %s\n' 551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb "$archive" | sha256sum --check
tar -xzf "$archive" -C "$RUNNER_TEMP" gitleaks

bash experiments/issue-832/check-gitleaks-recovery.sh "$RUNNER_TEMP/gitleaks"

if [[ "${BASE_SHA:-}" =~ ^[0-9a-f]{40}$ && ! "$BASE_SHA" =~ ^0+$ ]]; then
  git cat-file -e "${BASE_SHA}^{commit}"
  revision="${BASE_SHA}..${GITHUB_SHA}"
elif [[ "$GITHUB_EVENT_NAME" == workflow_dispatch ]]; then
  revision="${GITHUB_SHA}^..${GITHUB_SHA}"
else
  echo '::error::Cannot determine the source range for the secret scan'
  exit 1
fi
"$RUNNER_TEMP/gitleaks" git --log-opts="--diff-merges=first-parent $revision" --redact=100 --no-banner --log-level=info
