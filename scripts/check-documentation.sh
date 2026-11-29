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
exit "$status"
