#!/usr/bin/env bash
set -euo pipefail

root="$(git rev-parse --show-toplevel)"
scanner="$(realpath "$(command -v "${1:-gitleaks}")")"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT

git init --quiet "$temp/repo"
cd "$temp/repo"
revision="$(git -C "$root" rev-parse HEAD)"
evidence=dev/log/issues/832/pulls/833
session="$evidence/sessions/test-run"
mkdir -p "$session"
printf 'sourcegraph documentation\nrevision = "%s"\nexample = "%s%s"\nSOURCEGRAPH_TOKEN = "%s"\n' \
  "$revision" 'sgp_' "$revision" "$revision" > "$session/codex-test-run.jsonl"
printf 'sourcegraph documentation\nrevision = "%s"\n' "$revision" > "$session/other.jsonl"
printf 'sourcegraph documentation\nrevision = "%s"\n' "$revision" > "$session/solve.log"
printf '{"sourcegraph_token":"%s"}\n' "$revision" > "$session/metadata.json"
printf 'Sourcegraph notes\nBenchmark SHA `%s`.\nSOURCEGRAPH_TOKEN = "%s"\n' \
  "$revision" "$revision" > "$evidence/ci.md"
git add dev
git -c user.name='Gitleaks regression' -c user.email='regression@example.invalid' \
  -c commit.gpgSign=false commit --quiet -m 'Add synthetic scan fixtures'

status=0
"$scanner" git --log-opts='--all' --config "$root/.gitleaks.toml" --redact=100 --no-banner \
  --log-level=error --report-format json --report-path "$temp/report.json" || status=$?
test "$status" -eq 1
jq -e --arg session "$session" --arg evidence "$evidence" '
  (map([.File, .StartLine, .RuleID]) | sort) == [
    [$evidence + "/ci.md", 3, "sourcegraph-legacy-token-in-evidence"],
    [$session + "/codex-test-run.jsonl", 3, "sourcegraph-access-token"],
    [$session + "/codex-test-run.jsonl", 4, "sourcegraph-legacy-token-in-evidence"],
    [$session + "/metadata.json", 1, "sourcegraph-legacy-token-in-evidence"],
    [$session + "/other.jsonl", 2, "sourcegraph-access-token"]
  ]
' "$temp/report.json" >/dev/null
printf 'Verified session paths, unrelated IDs, and both Sourcegraph token formats.\n'
