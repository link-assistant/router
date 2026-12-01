#!/usr/bin/env bash
# Manual stand-in for the pre-commit hooks (pre-commit is not installed here):
# trailing-whitespace, end-of-file-fixer, check-merge-conflict and
# check-added-large-files over the staged and untracked files.
set -euo pipefail
status=0
files=$( { git diff --cached --name-only --diff-filter=ACM; git diff --name-only --diff-filter=ACM; git ls-files -o --exclude-standard; } | sort -u | grep -Ev '^(dev/log/|docs/case-studies/|experiments/|(rust/)?ui/dist/)' || true)
for f in $files; do
  [ -f "$f" ] || continue
  if grep -nE '[[:space:]]+$' "$f" >/dev/null; then echo "trailing whitespace: $f"; status=1; fi
  if [ -s "$f" ] && [ "$(tail -c1 "$f" | od -An -tx1 | tr -d " \n")" != "0a" ]; then echo "missing final newline: $f"; status=1; fi
  if [ -s "$f" ] && [ "$(tail -c2 "$f" | od -An -tx1 | tr -d " \n")" = "0a0a" ]; then echo "extra final newline: $f"; status=1; fi
  if grep -nE '^(<<<<<<< |>>>>>>> |=======$)' "$f" >/dev/null; then echo "merge conflict marker: $f"; status=1; fi
  # check-added-large-files only looks at files being added, not edits.
  if ! git cat-file -e "HEAD:$f" 2>/dev/null && [ "$(stat -c %s "$f")" -gt 512000 ]; then echo "large file: $f"; status=1; fi
done
for f in $files; do
  case "$f" in
    *.yml|*.yaml) ruby -e 'require "yaml"; YAML.load_stream(File.read(ARGV[0]))' "$f" || { echo "bad yaml: $f"; status=1; } ;;
    *.toml) python3 -c 'import sys,tomllib; tomllib.load(open(sys.argv[1],"rb"))' "$f" || { echo "bad toml: $f"; status=1; } ;;
  esac
done
for f in $(echo "$files" | grep '\.rs$' || true); do
  lines=$(wc -l < "$f"); [ "$lines" -le 1000 ] || { echo "over 1000 lines: $f ($lines)"; status=1; }
done
[ $status -eq 0 ] && echo "hook checks passed"
exit $status
