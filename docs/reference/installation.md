# Other installation methods and Claude credentials

Start with the [manual installation guide](../../docs/install/README.md) for Cargo instructions.

### Prerequisites

- [Rust 1.100+](https://www.rust-lang.org/tools/install) (for building from source)
- [Docker](https://docs.docker.com/get-docker/) (for containerized deployment)
- A Claude MAX subscription with an active Claude Code OAuth session

### 1. Install a released binary (Linux and macOS)

Every release publishes attested, checksummed archives for `linux-amd64`,
`linux-arm64`, `darwin-arm64`, and `darwin-amd64`. Pick the platform slice that
matches the machine, verify it, and install both binaries:

```bash
VERSION=$(gh release view --repo link-assistant/router --json tagName --jq '.tagName | ltrimstr("v")')
# macOS on Apple Silicon: darwin-arm64. Intel Macs: darwin-amd64.
PLATFORM=darwin-arm64
gh release download "v${VERSION}" --repo link-assistant/router \
  --pattern "link-assistant-router-${VERSION}-${PLATFORM}.*"

# Checksums, then the signed provenance of the build itself.
shasum -a 256 -c "link-assistant-router-${VERSION}-${PLATFORM}.sha256"
gh attestation verify "link-assistant-router-${VERSION}-${PLATFORM}.tar.gz" \
  --repo link-assistant/router

tar -xzf "link-assistant-router-${VERSION}-${PLATFORM}.tar.gz"
install -m 755 router with-router /usr/local/bin/
```

Updating is the same sequence with a newer `VERSION`: the archive contains only
the two binaries, so overwriting them in place leaves configuration untouched.
On Linux, `sha256sum -c` replaces `shasum -a 256 -c`.

### 2. Build from source

```bash
git clone https://github.com/link-assistant/router.git
cd router
cargo build --release
```

The binary will be at `target/release/link-assistant-router`.

#### Nix

The repository ships a flake, so a machine with Nix (flakes enabled) needs no
Rust toolchain of its own:

```bash
nix build                 # builds router, link-assistant-router and with-router
./result/bin/router --help

nix run . -- --help       # run the CLI without installing it
nix run . -- doctor
nix run .#with-router -- claude

nix develop               # dev shell with cargo, rustfmt, clippy and the
                          # native dependencies; cargo build/test/fmt/clippy
                          # all work inside it
nix flake check           # builds the package and checks formatting
```

Nix is an additional path, not a replacement: `cargo build`, the released
binaries, the Docker image and CI are unchanged.

### 3. Set up Claude Code credentials

The router reads OAuth credentials from the Claude Code home directory. By default, it looks in `~/.claude` for credential files. Make sure you have an active Claude Code session:

```bash
# Log in with Claude Code (this creates the session files)
claude
```

The router searches these files in order:
- `credentials.json`
- `.credentials.json`
- `auth.json`
- `oauth.json`
- `config.json`

**On macOS**, Claude Code keeps its live credential in the login Keychain
(`Claude Code-credentials`) and leaves `~/.claude/.credentials.json` behind as a
snapshot that nothing rotates. The router reads both and uses whichever is
newer, so it no longer reports a revoked subscription while the vendor client —
on the same account — keeps working. `router doctor` names the store each
credential came from (`store: keychain` or `store: file`). The Keychain is
consulted only for the default home, so a pooled account or a mounted
credential directory keeps reading exactly the file it was given.

Two on-disk layouts are supported automatically:

- **Nested** (the format real Claude Code writes to `~/.claude/.credentials.json`):

  ```json
  {
    "claudeAiOauth": {
      "accessToken": "sk-ant-oat01-...",
      "refreshToken": "sk-ant-ort01-...",
      "expiresAt": 1781050618000,
      "scopes": ["user:inference", "user:profile"],
      "subscriptionType": "max"
    }
  }
  ```

- **Flat** (convenient for tests and minimal setups):

  ```json
  { "accessToken": "sk-ant-oat01-..." }
  ```

For the nested layout the router reads `accessToken` and `expiresAt` from inside
`claudeAiOauth`. For the flat layout it reads `accessToken` (or `access_token`,
`oauthToken`, `oauth_token`) from the top level of the first file found. The
file is only ever read — the router never writes back to or deletes your
credential files.

### 4. Start the router

```bash
router serve
```

For a source build, substitute `./target/release/router`. Check [key storage](../../docs/install/secrets.md)
before migrating an existing server. Verify readiness with `curl -fsS http://127.0.0.1:8080/api/health`.

### 5. Issue a Claude-bound client token

```bash
export ROUTER_ADMIN_TOKEN='<admin-token>'
export ROUTER_CLIENT_TOKEN="$(curl -fsS -X POST \
  http://localhost:8080/api/management/tokens/client \
  -H "Authorization: Bearer ${ROUTER_ADMIN_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{"client_kind":"claude","ttl_hours":24,"label":"manual-claude"}' \
  | jq -er .token)"
```

The response contains the canonical binding, subscriber principal, and token ID
alongside the one-time token value. Use the ID to revoke or rotate the token.

```json
{
  "token": "<client-token>",
  "id": "<token-id>",
  "ttl_hours": 24,
  "label": "manual-claude",
  "client_kind": "claude",
  "principal_id": "primary",
  "budget_usd": null,
  "budget_reset": null
}
```

To cap spend, include `budget_usd` and optional `budget_reset` in the request,
or run `router tokens issue --client claude --budget-usd 5 --budget-reset daily`.
See [dollar budgets](../../docs/use-cases/dollar-budgets.md) for reset modes and pricing.

An unbound token, a different client kind, or a provider the bound client is not
entitled to use is rejected before Router contacts an upstream.

### 6. Use the router as an Anthropic API proxy

```bash
# Select an exact model advertised to this same bound token.
MODEL="$(curl -fsS http://localhost:8080/api/services/anthropic/v1/models \
  -H "Authorization: Bearer ${ROUTER_CLIENT_TOKEN}" | jq -er '.data[0].id')"

curl -fsS http://localhost:8080/api/services/anthropic/v1/messages \
  -H "Authorization: Bearer ${ROUTER_CLIENT_TOKEN}" \
  -H "Content-Type: application/json" \
  -H "anthropic-version: 2023-06-01" \
  -H "User-Agent: claude-cli/2.1.259" \
  -d '{
    "model": "'"${MODEL}"'",
    "max_tokens": 100,
    "messages": [{"role": "user", "content": "Hello!"}]
  }' | jq .
```

The router will:

1. Validate the signed `claude` client binding, principal, request evidence,
   model ownership, and provider entitlement.
2. Replace only the Router authentication material with the upstream OAuth
   credential.
3. Strip ingress forwarding and client-IP metadata.
4. Preserve the other native client headers and body unchanged, without
   inventing a missing `anthropic-version` or `anthropic-beta` value.
5. Forward to the native Anthropic Messages resource and relay the response.

## Use-case documentation

Each supported scenario has its own document under
[docs/use-cases/](../../docs/use-cases/README.md), so you can read only the one you
need:

| Document | Scenario |
| --- | --- |
| [per-task-tokens.md](../../docs/use-cases/per-task-tokens.md) | One `la_sk_…` token per task — audit, monitoring, security, isolation |
| [dollar-budgets.md](../../docs/use-cases/dollar-budgets.md) | A per-token dollar limit across every model, daily or lifetime, with a 429 `budget_exceeded` refusal |
| [audit-and-monitoring.md](../../docs/use-cases/audit-and-monitoring.md) | Aggregate `/api/management/metrics`, admin-only per-token `/api/management/usage`, and the JSONL audit log |
| [with-router.md](../../docs/use-cases/with-router.md) | Temporary-by-default one-line launcher, remote selection, managed Docker lifecycle, and exact global undo |
| [claude-max-in-codex.md](../../docs/use-cases/claude-max-in-codex.md) | Historical Claude MAX → Codex bridge, disabled by default behind one exact risk acceptance |
| [chatgpt-in-claude-code.md](../../docs/use-cases/chatgpt-in-claude-code.md) | Historical subscription bridge defaults superseded; API-key adapters remain separate |
| [zai-coding-plan.md](../../docs/use-cases/zai-coding-plan.md) | Experimental, subscriber-bound z.ai GLM Coding Plan routing with explicit policy acknowledgements |
| [lefine.md](../../docs/use-cases/lefine.md) | Lefine API-key provider with native Chat Completions/SSE, live exact IDs, and atomic credential acceptance |
| [openai-chat-server-applications.md](../../docs/use-cases/openai-chat-server-applications.md) | Server application on an OpenAI-compatible provider with a budgeted `openai-chat` client token |
| [Runtime configuration](../../docs/use-cases/runtime-configuration.md) | TOML, scoped management API, live payload rules and CORS |
| [cli-claude-code.md](../../docs/use-cases/cli-claude-code.md) | Claude Code configuration |
| [cli-codex.md](../../docs/use-cases/cli-codex.md) | Codex CLI configuration |
| [cli-qwen-code.md](../../docs/use-cases/cli-qwen-code.md) | Qwen Code configuration |
| [cli-gemini-cli.md](../../docs/use-cases/cli-gemini-cli.md) | Gemini CLI configuration |
| [cli-opencode.md](../../docs/use-cases/cli-opencode.md) | opencode configuration |
| [cli-grok-cli.md](../../docs/use-cases/cli-grok-cli.md) | Grok CLI configuration |
| [cli-agent.md](../../docs/use-cases/cli-agent.md) | Link.Assistant Agent configuration |
| [cli-cursor.md](../../docs/use-cases/cli-cursor.md) | Cursor CLI — **not implemented**, why, and what an adapter would take |

## Using with Claude Code

The supported consumer-subscription use case is routing a subscriber's managed
Claude Code through the proxy without exposing its Claude OAuth credential.

### Step 1: Start the router (on the server/host machine)

```bash
router serve
```

### Step 2: Configure or launch the bound Claude client

```bash
router with claude
# or: router clients setup claude
```

The wrapper uses a persistent, owner-only Claude profile below Router's user
configuration directory. It does not copy or edit the normal Claude profile;
onboarding happens once and sessions started through Router remain resumable.
Use `--extend-global-config` before `claude` to opt into the normal Claude
profile, or `--isolated-config` for a disposable clean-room profile.

Ordinary Claude launches hand the terminal directly to Claude: Router writes
its launcher diagnostics to `$DATA_DIR/launcher/launcher.log`, defaulting to
`~/.link-assistant-router/launcher/launcher.log`. Inspect it with
`tail -n 50 ~/.link-assistant-router/launcher/launcher.log`. The log includes
saved-model decisions, unavailable-model and billing reasons, privacy warnings,
connection failures, and child startup/exit outcomes. It uses JSON Lines,
redacts credentials, and has owner-only permissions on Unix. Each file is
limited to 1 MiB with five rotated archives (`launcher.log.1` through `.5`).
`--data-dir` selects a different state root. Put `--verbose` before `claude`
to also show Router diagnostics on stderr; Claude's own output stays inherited.
See [launcher diagnostics](../../docs/use-cases/with-router.md#launcher-diagnostics)
for structured output and failure handling.

For `router with claude`, Router defaults error reporting, automatic updates,
and the feedback command off in the child process. It deliberately leaves
`DISABLE_TELEMETRY`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`, and
`DO_NOT_TRACK` unset because Claude Code 2.1.265 also uses those controls to
disable the feature evaluation needed by built-in tools such as `Monitor`.
An inherited user value is never cleared; Router records each active blocker
in the launcher log and explains that gated tools may be unavailable. Claude Code
currently provides no supported environment
combination that both disables usage telemetry and guarantees freshly evaluated
remote feature flags.

Released Claude Code (checked through 2.1.283) still resolves authentication
once for the whole process:
the Router bearer and non-Anthropic base URL correctly route inference and
model discovery, but take precedence over a stored Claude.ai login. Router
therefore prints the exact limitation during setup, repair, and status checks,
and rejects explicit Claude.ai-only operations (`--cloud`, `--environment`,
`--remote-control`, `--teleport`, and `ultrareview`) before server discovery or
token minting.
Connectors, Remote Control, `/schedule`, notification preferences, cloud
sessions, remote managed settings, and organization policy are unavailable in
that Router-directed process. Run those operations directly with Claude.ai
authentication. Router never reads, copies, patches, logs, or deletes the
stored Claude login. These Claude.ai operations stay refused for every Claude
release, including ones newer than the pinned test baseline, until Claude Code
ships a supported split-auth mechanism; a newer release is otherwise not
refused by version number alone.

Reset only the Router-owned profile, retain a recoverable private backup, and
launch Claude against a new empty profile with:

```bash
router with --yes claude --reset-to-default-configuration
```

Omit `--yes` for an interactive confirmation. Reset refuses while another
Router-launched Claude process is using the profile.

### Step 3: Manual configuration only with an already bound token

```bash
# Set the base URL to point to the router
export ANTHROPIC_BASE_URL=http://your-server:8080/api/services/anthropic

# The token must carry client_kind=claude and the matching principal_id.
export ANTHROPIC_API_KEY="$ROUTER_CLIENT_TOKEN"
export CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY=1

# Run Claude Code normally — all requests go through the router
claude
```

Inference and `/v1/models` discovery use only the Router token. The native
Claude.ai services listed above are not proxied and remain unavailable until
Claude Code exposes an officially supported split-auth mechanism.

Release assets and images are built in the release tag's workflow context.
Verify a downloaded asset against that immutable source before installing it:

```sh
gh attestation verify <asset> --repo link-assistant/router --source-ref refs/tags/vX.Y.Z
# Also constrain the source commit when it is known:
gh attestation verify <asset> --repo link-assistant/router --source-ref refs/tags/vX.Y.Z --source-digest <tag-commit>
router version --json
```

`version --json` reports the package version and embedded source commit. The
release gate checks the tag ref and digest for every asset and both image
architectures before stable promotion. Historical releases retain their
original provenance; this enforcement starts with the next release.
