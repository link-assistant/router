#!/usr/bin/env bash
# Collect GitHub check-run annotations (warnings/errors/notices) for every job of the given runs.
# Usage: collect-annotations.sh OUT_TSV RUN_ID...
set -euo pipefail
out="$1"; shift
repo="${REPO:-link-assistant/router}"
printf 'run\tjob\tlevel\tpath\tline\tmessage\n' > "$out"
for run in "$@"; do
  gh api "repos/$repo/actions/runs/$run/jobs?per_page=100" --paginate \
    --jq '.jobs[] | [.id, .name] | @tsv' |
  while IFS=$'\t' read -r job name; do
    gh api "repos/$repo/check-runs/$job/annotations?per_page=100" --paginate \
      --jq '.[] | [.annotation_level, .path, (.start_line|tostring), .message] | @tsv' |
    while IFS= read -r annotation; do
      printf '%s\t%s\t%s\n' "$run" "$name" "$annotation" >> "$out"
    done
  done
done
