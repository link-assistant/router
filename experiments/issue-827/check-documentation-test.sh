#!/usr/bin/env bash
set -euo pipefail

checker="$PWD/scripts/check-documentation.sh"
fixture=$(mktemp -d)
trap 'rm -rf "$fixture"' EXIT
cd "$fixture"

printf '## Overview\n## Quick Start\n## Configuration\n' > README.md
printf '## Development Workflow\n## Testing Guidelines\n## Release Process\n' > CONTRIBUTING.md
printf '[Start](README.md#quick-start)\n' > 'User Guide.md'
bash "$checker" 'User Guide.md'

printf '## Development Workflow\n## Testing Guidelines\n' > CONTRIBUTING.md
printf 'Broken [target](README.md#missing-heading)\n' > 'User Guide.md'
awk 'BEGIN { for (line=0; line<2500; line++) print "Line" }' >> 'User Guide.md'
if bash "$checker" 'User Guide.md' > result 2>&1; then
  echo 'Expected validation to reject broken documentation' >&2
  exit 1
fi
grep -F 'CONTRIBUTING.md must contain the section "Release Process"' result
grep -F 'User Guide.md has 2501 lines' result
grep -F 'missing-heading' result
