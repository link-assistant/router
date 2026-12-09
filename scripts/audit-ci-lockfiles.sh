#!/usr/bin/env bash
# Audit the operational and CI lockfiles from committed declarations.
set -euo pipefail

rust_locks=(Cargo.lock rust/fuzz/Cargo.lock experiments/issue-725/test-sharder/Cargo.lock)
npm_projects=(js ts scripts/ci experiments/issue-781 ui)

snapshot_inputs() {
  local source=$1 destination=$2 project file entry
  if [[ ! "$source" =~ ^[0-9a-f]{40}$ ]] || [[ "$(git rev-parse --verify "$source^{commit}")" != "$source" ]]; then
    printf 'Release audit requires an available full Git commit SHA\n' >&2
    return 1
  fi
  mkdir -m 700 -- "$destination"
  local inputs=("${rust_locks[@]}" packages/python/pyproject.toml packages/python/uv.lock)
  for project in "${npm_projects[@]}"; do
    inputs+=("$project/package.json" "$project/package-lock.json")
  done
  git ls-tree --full-tree -rz --name-only "$source" -- scripts/ci/cargo-tools > "$destination/.git-lock-paths"
  local tool_count=0
  while IFS= read -r -d '' file; do
    if [[ "$file" =~ ^scripts/ci/cargo-tools/[^/.][^/]*/Cargo\.lock$ ]]; then
      inputs+=("$file")
      tool_count=$((tool_count + 1))
    fi
  done < "$destination/.git-lock-paths"
  rm -- "$destination/.git-lock-paths"
  if (( tool_count == 0 )); then
    printf 'Missing required audit inputs: scripts/ci/cargo-tools/*/Cargo.lock\n' >&2
    return 1
  fi
  for file in "${inputs[@]}"; do
    entry=$(git --literal-pathspecs ls-tree --full-tree "$source" -- "$file")
    case "${entry%%$'\t'*}" in
      '100644 blob '*|'100755 blob '*) ;;
      '') printf 'Missing required audit input: %q\n' "$file" >&2; return 1 ;;
      *) printf 'Audit input is not a regular Git blob: %q\n' "$file" >&2; return 1 ;;
    esac
    mkdir -p -- "$destination/$(dirname -- "$file")"
    git show "$source:$file" > "$destination/$file"
  done
  printf 'Staged %s dependency declarations from %s\n' "${#inputs[@]}" "$source"
}

if [[ "${1:-}" == snapshot ]]; then
  snapshot_inputs "${2:?Expected a Git commit SHA}" "${3:?Expected a new audit input directory}"
  exit
fi
if [[ "${1:-}" != rust && -n "${ROUTER_AUDIT_INPUTS:-}" ]]; then
  cd -- "$ROUTER_AUDIT_INPUTS"
fi
status=0
case "${1:-}" in
  rust)
    # Cargo Audit reads its policy from the working directory. Keep the
    # workflow's policy while reading only dependency locks from the snapshot.
    if [[ ! -f .cargo/audit.toml ]]; then
      printf 'Missing required audit policy: .cargo/audit.toml\n' >&2
      exit 1
    fi
    inputs=${ROUTER_AUDIT_INPUTS:-.}
    lockfiles=()
    for lock in "${rust_locks[@]}"; do
      lockfiles+=("$inputs/$lock")
    done
    lockfiles+=("$inputs"/scripts/ci/cargo-tools/*/Cargo.lock)
    for lock in "${lockfiles[@]}"; do
      printf '::group::Auditing %s\n' "$lock"
      cargo audit --file "$lock" || status=1
      printf '::endgroup::\n'
    done
    ;;
  npm)
    for project in "${npm_projects[@]}"; do
      printf '::group::Auditing %s/package-lock.json\n' "$project"
      # npm can otherwise resolve the enclosing workspace if a lock is missing.
      if [[ -f "$project/package-lock.json" ]]; then
        npm audit --prefix "$project" --package-lock-only --ignore-scripts --audit-level=low || status=1
      else
        printf 'Missing required lockfile: %s/package-lock.json\n' "$project" >&2
        status=1
      fi
      printf '::endgroup::\n'
    done
    ;;
  python)
    audit_environment=$(mktemp -d)
    trap 'rm -rf -- "$audit_environment"' EXIT
    export UV_PROJECT_ENVIRONMENT="$audit_environment/venv"
    audit_python=$(command -v python3)
    # The pinned uv accepts --no-install-project on sync, and run must not sync again.
    uv sync --project packages/python --python "$audit_python" --locked --no-install-project &&
      uv run --project packages/python --python "$audit_python" --no-sync python3 -m pip_audit --skip-editable || status=1
    ;;
  *)
    printf 'Usage: bash scripts/audit-ci-lockfiles.sh {rust|npm|python|snapshot <commit> <directory>}\n' >&2
    exit 2
    ;;
esac
exit "$status"
