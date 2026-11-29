#!/usr/bin/env bash
# Audit the operational and CI lockfiles from the current checkout.
set -euo pipefail

status=0
case "${1:-}" in
  rust)
    for lock in Cargo.lock rust/fuzz/Cargo.lock experiments/issue-725/test-sharder/Cargo.lock scripts/ci/cargo-tools/*/Cargo.lock; do
      printf '::group::Auditing %s\n' "$lock"
      cargo audit --file "$lock" || status=1
      printf '::endgroup::\n'
    done
    ;;
  npm)
    for project in js ts scripts/ci experiments/issue-781 ui; do
      printf '::group::Auditing %s/package-lock.json\n' "$project"
      # npm can otherwise resolve the enclosing workspace if a lock is missing.
      if [[ -f "$project/package-lock.json" ]]; then
        npm audit --prefix "$project" --package-lock-only --audit-level=low || status=1
      else
        printf 'Missing required lockfile: %s/package-lock.json\n' "$project" >&2
        status=1
      fi
      printf '::endgroup::\n'
    done
    ;;
  python)
    uv run --project packages/python --python "$(command -v python3)" --locked python3 -m pip_audit --skip-editable || status=1
    ;;
  *)
    printf 'Usage: bash scripts/audit-ci-lockfiles.sh {rust|npm|python}\n' >&2
    exit 2
    ;;
esac
exit "$status"
