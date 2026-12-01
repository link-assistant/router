#!/usr/bin/env bash
# Reproduce issue #834: the scheduled "Merged Source Delivery" JavaScript gate
# fails when js/package.json installs TypeScript 7 in the slot that the
# deadline source audit reads as its pinned 5.9.3 compiler API.
#
# Usage: experiments/issue-834/reproduce-deadline-compiler.sh [revision] [log-directory]
#   revision       defaults to HEAD; 9c5aee13fd88f4a1174ce83f9f943f7574a12517
#                  is the failing scheduled-run commit.
#   log-directory  defaults to ./ci-logs (ignored by Git).
#
# The script checks out the revision in a temporary Git worktree, runs the
# same lockfile install as CI (`npm ci --prefix js --ignore-scripts`), prints
# the installed compiler versions, and runs the CI command for the deadline
# audit test file. It leaves the current checkout untouched.
set -euo pipefail

revision="${1:-HEAD}"
logs="$(realpath -m "${2:-ci-logs}")"
repository="$(git rev-parse --show-toplevel)"
commit="$(git -C "$repository" rev-parse --verify "$revision^{commit}")"
worktree="$(mktemp -d)"
mkdir -p "$logs"
cleanup() { git -C "$repository" worktree remove --force "$worktree" >/dev/null 2>&1 || rm -rf "$worktree"; }
trap cleanup EXIT

git -C "$repository" worktree add --quiet --detach "$worktree" "$commit" >/dev/null
cd "$worktree"
echo "revision: $commit"
echo "js/package.json typescript pin: $(node -p "require('./js/package.json').devDependencies.typescript")"
npm ci --prefix js --ignore-scripts >"$logs/issue-834-npm-ci-${commit:0:9}.log" 2>&1
echo "installed js/node_modules/typescript: $(node -p "require('./js/node_modules/typescript/package.json').version")"

log="$logs/issue-834-deadlines-${commit:0:9}.log"
set +e
node scripts/run-node-tests.mjs --outer-timeout-ms=180000 scripts/test/node-case-deadlines.test.mjs >"$log" 2>&1
status=$?
set -e
grep -E '^# (pass|fail) ' "$log" || true
grep -m1 -o 'Deadline source audit requires installed TypeScript5.9.3' "$log" || true
echo "exit status: $status (full log: $log)"
exit "$status"
