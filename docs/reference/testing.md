## Testing

### Run all tests

```bash
cargo test
```

This runs the unit, integration, release-workflow, and documentation tests,
including account affinity/caps, provider-scoped token caching, request-routing
metadata, protocol translation, metrics, and configuration validation.

### Run specific test suites

```bash
# Unit tests only
cargo test --lib

# Integration tests only
cargo test --test integration_test

# A specific test
cargo test test_token_roundtrip

# With verbose output
cargo test -- --nocapture
```

### Benchmarks, soak, mutation and upgrade checks

```bash
# Hot-path benchmarks; compare two saved baselines
cargo bench --bench hot_paths -- --save-baseline before
rust-script scripts/compare-benchmarks.rs before after

# One-minute soak (memory, tasks, descriptors, open reservations)
SOAK_SECONDS=60 cargo test --release --test soak_test -- --ignored --nocapture

# Upgrade from a checked-in v1.15.1 data directory
cargo test --test upgrade_fixture_test
```

Mutation testing (`cargo mutants`, configured in `.cargo/mutants.toml`) and the
upgrade matrix over the last three releases run in their own workflows. CI
tests run on Linux. Windows and macOS tests, including the macOS Keychain
suite, are available for local runs. [Testing tiers and commands](../../docs/testing-tiers.md)

### Code quality checks

```bash
# Check formatting
cargo fmt --check

# Run Clippy lints
cargo clippy --all-targets --all-features

# All checks together
cargo fmt --check && cargo clippy --all-targets --all-features && cargo test
```

### Manual end-to-end testing

Use the provided script to test the router locally:

```bash
# Make the script executable
chmod +x scripts/test-manual.sh

# Run manual tests (starts the router, issues a token, tests endpoints)
./scripts/test-manual.sh
```

Or test manually step by step:

```bash
# Terminal 1: Start the router with a test credential file
mkdir -p /tmp/test-claude
echo '{"accessToken": "test-oauth-token"}' > /tmp/test-claude/credentials.json
export TOKEN_SECRET="$(openssl rand -hex 32)"
export CLAUDE_CODE_HOME=/tmp/test-claude
export UPSTREAM_BASE_URL=https://api.anthropic.com
cargo run

# Terminal 2: Test the endpoints

# 1. Health check
curl -s http://localhost:8080/api/health
# Expected: ok

# 2. Issue a token
TOKEN=$(curl -fsS -X POST http://localhost:8080/api/management/tokens \
  -H "Authorization: Bearer $ROUTER_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"ttl_hours": 1, "label": "test"}' | jq -r '.token')
test -n "$TOKEN"

# 3. Test proxy with token (will get auth error from Anthropic since test-oauth-token is not real)
curl -s http://localhost:8080/api/services/anthropic/v1/messages \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "anthropic-version: 2023-06-01" \
  -d '{"model": "claude-sonnet-4-20250514", "max_tokens": 10, "messages": [{"role": "user", "content": "Hi"}]}' | jq .

# 4. Test without token (should get 401)
curl -s http://localhost:8080/api/services/anthropic/v1/messages | jq .

# 5. Test with invalid token (should get 401)
INVALID_TOKEN=invalid
curl -s http://localhost:8080/api/services/anthropic/v1/messages \
  -H "Authorization: Bearer $INVALID_TOKEN" | jq .
```

### Run the example

```bash
cargo run --example basic_usage
```

This demonstrates token issuance, validation, and revocation programmatically.

## Project Structure

See the [repository layout](../../docs/development/project-structure.md) for source trees, generated files and tooling.

### Build cache

Development starts with complete focused JavaScript tests and the full
JavaScript gate described in [CONTRIBUTING.md](../../CONTRIBUTING.md). Rust CI runs
only after every required JavaScript stage passes for the same commit.
Issue #759 prohibits all local Rust tool invocations, including hooks.

`.cargo/config.toml` disables incremental compilation and reduces development
debug information. Repository commit hooks perform source hygiene; they do not
run Rust tools or automatically remove build caches. Cleanup is a separate
reviewed action limited to identified inactive task-owned paths. Preserve other
workers' active output and locks.

CI compiles through [sccache](https://github.com/mozilla/sccache) with the
GitHub Actions backend. Its artifact cache is keyed on `Cargo.lock`, while
sccache keys on each compilation unit. Cache availability follows GitHub's
branch access rules; it does not waive the JavaScript gate.
