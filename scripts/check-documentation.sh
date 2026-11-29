#!/usr/bin/env bash
set -euo pipefail

check_sections() {
  local file=$1
  shift
  local section
  for section in "$@"; do
    if ! grep -Fxq "## $section" "$file"; then
      printf '::error::%s must contain the section "%s"\n' "$file" "$section" >&2
      status=1
    fi
  done
}

check_public_links() (
  report=$(mktemp) || return 1
  trap 'rm -- "$report"' EXIT
  result=0
  lychee --scheme https --scheme http --exclude-all-private --no-progress \
    --max-concurrency 4 --max-retries 2 --timeout 12 --format json --output "$report" -- "$@" || result=$?
  # Lychee uses 2 for link failures and other nonzero codes for tool errors.
  if (( result != 0 && result != 2 )); then
    printf 'Public link check could not produce a report (Lychee exit %d)\n' "$result" >&2
    return "$result"
  fi
  jq -r '
    "Public links resolved: \(.successful). Lookup errors: \(.errors). Timeouts: \(.timeouts).",
    ((.error_map, .timeout_map) | to_entries[] | .key as $document | .value[] |
      (if .status.code == 404 or .status.code == 410 then "Broken" else "Unverified" end)
      + " public link in \($document | @json): \(.url | @json) (\(.status.text | @json))")
  ' "$report" || return 1
  jq -e 'all(.error_map[][]; .status.code != 404 and .status.code != 410)' "$report" >/dev/null
)

public_links=false
if [[ ${1:-} == --public-links ]]; then
  public_links=true
  shift
fi

status=0
check_sections README.md 'Overview' 'Quick Start' 'Configuration'
check_sections CONTRIBUTING.md 'Development Workflow' 'Testing Guidelines' 'Release Process'

documents=(README.md CONTRIBUTING.md)
for document in "$@"; do
  case "$document" in
    # The release pipeline owns the changelog. The archives preserve historical links.
    README.md|CONTRIBUTING.md|CHANGELOG.md|docs/case-studies/*|dev/log/*) continue ;;
    *.md|*.html) documents+=("$document") ;;
  esac
done

for document in "${documents[@]}"; do
  lines=$(awk 'END { print NR }' "$document")
  if (( lines > 2500 )); then
    printf '::error::%s has %d lines, exceeding the 2500-line documentation limit\n' "$document" "$lines" >&2
    status=1
  fi
done

lychee --offline --include-fragments=anchor-only --no-progress -- "${documents[@]}" || status=1
if [[ $public_links == true ]]; then
  check_public_links "${documents[@]}" || status=1
fi
exit "$status"
