#!/usr/bin/env bash
set -euo pipefail

checker="$PWD/scripts/check-documentation.sh"
fixture=$(mktemp -d)
trap 'rm -rf "$fixture"' EXIT
cd "$fixture"

assert_fixture_diagnostic() {
  if ! grep -Fq -- "$1" result; then
    printf 'Missing documentation fixture diagnostic "%s"\n' "$1" >&2
    return 1
  fi
}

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
assert_fixture_diagnostic 'CONTRIBUTING.md must contain the section "Release Process"'
assert_fixture_diagnostic 'User Guide.md has 2501 lines'
assert_fixture_diagnostic 'missing-heading'

printf '## Development Workflow\n## Testing Guidelines\n## Release Process\n' > CONTRIBUTING.md
export REAL_LYCHEE
REAL_LYCHEE=$(command -v lychee)
mkdir bin
cat > bin/lychee <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
if [[ $1 == --offline ]]; then
  exec "$REAL_LYCHEE" "$@"
fi
while [[ $1 != --output ]]; do shift; done
if [[ $LINK_RESPONSE == tool-error ]]; then
  exit 1
fi
jq -n --argjson code "$LINK_RESPONSE" '{successful: 1, errors: 1, timeouts: 0, timeout_map: {}, error_map: {"README.md": [
  {url: "https://example.com/guide", status: {code: $code, text: "HTTP \($code)"}}
]}}' > "$2"
exit 2
EOF
chmod +x bin/lychee
export PATH="$PWD/bin:$PATH"

LINK_RESPONSE=429 bash "$checker" --public-links > result 2>&1
assert_fixture_diagnostic 'Unverified public link in "README.md"'
for missing in 404 410; do
  if LINK_RESPONSE=$missing bash "$checker" --public-links > result 2>&1; then
    echo "Expected HTTP $missing to reject the link" >&2
    exit 1
  fi
  assert_fixture_diagnostic 'Broken public link in "README.md"'
done
if LINK_RESPONSE=tool-error bash "$checker" --public-links > result 2>&1; then
  echo 'Expected a link checker failure to fail validation' >&2
  exit 1
fi
assert_fixture_diagnostic 'Public link check could not produce a report (Lychee exit 1)'
