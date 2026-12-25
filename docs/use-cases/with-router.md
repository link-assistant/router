# Launch agentic CLIs temporarily with `with`

By default Router uses a temporary client profile and looks for a working
local Router. If it cannot use one, it starts a private loopback listener for
the lifetime of the installed client. **Free providers
may store prompts and code for training.** Set `ROUTER_FREE_PROVIDERS=0` to
disable this behavior. Check [provider eligibility, privacy and caching](free-providers.md)
before working with sensitive data.

```bash
router with codex
router with agy
router with pi
# Equivalent standalone entry point:
with-router codex
```

The wrapper creates an owner-only temporary directory, configures the selected
client below it, launches the real client process, propagates its exit status,
then removes the directory. Client failure and `Ctrl-C` still run cleanup. A
later invocation sweeps directories left behind by a wrapper killed with
`SIGKILL`.

The local session also supports Claude, Gemini, Grok, Qwen, OpenCode, Agent
and Cursor. `antigravity` aliases `agy`. Pi reads `models.json` in a temporary
`PI_CODING_AGENT_DIR`. Cursor requires a native account and uses the Router
through the `ask_router` MCP tool. Its normal chat stays with Cursor.
The profile and Docker defaults below describe explicitly selected deployments
or launches with automatic free discovery disabled.

## Launcher diagnostics

`router with claude` and `with-router claude` keep ordinary launcher diagnostics
in the log by default. Claude inherits stdin, stdout, and stderr and
controls its terminal normally. Router opens its persistent diagnostic log
before discovery, version/authentication/catalog validation, run registration,
or vendor startup. Model-launch context, saved-model decisions, unavailable
models and billing reasons, privacy warnings, connection and setup failures,
cleanup warnings, and child startup/exit outcomes remain inspectable there.

The destination is `$DATA_DIR/launcher/launcher.log`, or
`~/.link-assistant-router/launcher/launcher.log` when `DATA_DIR` is unset.
Both entry points accept `--data-dir` before the client name. For example:

```bash
tail -n 50 ~/.link-assistant-router/launcher/launcher.log
router --data-dir /my/router-state with claude
with-router --data-dir /my/router-state claude
router with --verbose claude
with-router --verbose claude
```

Each JSON Lines record has a timestamp, a `launch_id` for distinguishing
concurrent invocations, an event, and a message. Writes are synchronized across
processes. The current file rotates at 1 MiB; five archives are kept as
`launcher.log.1` (newest) through `launcher.log.5` (oldest), for at most 6 MiB
of normal diagnostic retention. Individual messages are bounded. The directory
and files use Unix permissions `0700` and `0600`; log destinations must not be
symlinks. Token, OAuth, cookie, API-key, URL-credential, and known credential
values are redacted before persistence, truncation, or verbose rendering.
Vendor output and forwarded prompts are never copied into this diagnostic log.

Process launches also retain these sanitized records in Router's shared
`$DATA_DIR/logs/operational.log`, alongside process startup, shutdown signals,
and child termination records. Its separate rotation keeps five files of up to
2 MiB each. The launcher log opens first, so it can record an operational-log
initialization failure before Claude starts.

`--verbose` (or `VERBOSE=1`) also sends Router diagnostics to stderr.
`RUST_LOG` controls tracing detail in the file, including `debug` and `trace`;
use `--verbose` to show that tracing in the terminal. Put wrapper options
before `claude`; `claude --verbose` is Claude's own option.

A failure before vendor startup prints a redacted error on a terminal, records
`launch_failed`, and returns a nonzero exit status. An unavailable or
unwritable log destination prevents launching an unlogged vendor; use
`--verbose` to inspect that destination error. Help/version, permanent
configuration, explicitly requested reset confirmation, and `--json` operation
results keep their existing output contracts. Structured results retain Router
diagnostics and the requested captured child result, while the file log holds
only Router diagnostics. Other clients use the shared operational log and its
quiet default; explicit command results and confirmations stay visible.

## Clients and configuration surfaces

On a selected deployment, a temporary run either **extends** the client's own configuration — adding
process-local connection variables or Codex CLI config overlays and nothing
else — or gives the client a **router profile**, when routing it depends on a
file the router writes. A profile is kept between runs under
`$XDG_CONFIG_HOME/link-assistant-router/clients/<client>/home`, so sessions
stay resumable and onboarding is answered once; `--isolated-config` makes it
disposable instead (issues #277, #298).

| Tool | Dialect and router base | Temporary run | Permanent target |
| --- | --- | --- | --- |
| `codex` | Responses, `URL/api/services/codex/v1` | extends your own through `-c` overlays | `$CODEX_HOME/config.toml` or `~/.codex/config.toml` |
| `claude` (`claude-code`) | Anthropic Messages, `URL/api/services/anthropic` | persistent Router-owned profile | `$CLAUDE_CONFIG_DIR/settings.json` or `~/.claude/settings.json` |
| `gemini` (`gemini-cli`) | Gemini native, `URL/api/services/gemini` | router profile | temporary only; API-key endpoint override is environmental |
| `grok` (`grok-cli`) | Chat Completions, `URL/api/services/openai/v1` | extends your own | owner-only managed environment file |
| `opencode` | Chat Completions, `URL/api/services/openai/v1` | router profile | `$XDG_CONFIG_HOME/opencode/opencode.json` |
| `qwen` (`qwen-code`) | Chat Completions, `URL/api/services/qwen/v1` | extends your own | `$QWEN_HOME/settings.json` or `~/.qwen/settings.json` |
| `agent` | Chat Completions, `URL/api/services/openai/v1` | router profile | `$XDG_CONFIG_HOME/link-assistant-agent/opencode.json` |
| `agy` (`antigravity`) | Gemini native, `URL/api/services/gemini` | temporary Gemini settings | none |
| `pi` | Chat Completions, `URL/api/services/openai/v1` | temporary models file | none |
| `cursor-agent` (`cursor`) | local MCP | automatic session only, native Connect-RPC unsupported | none |

Each name is the command the client installs as, which is what your shell
already has; the descriptive form in parentheses is kept as an alias, so
`with claude-code` and `configure qwen-code` continue to work.

Each client-specific document keeps a binary-free manual path with the exact
environment variables or config fields. On selected servers Cursor fails before
launch with the verified limitation instead of pretending a private protocol
can use an OpenAI URL.

For Codex, an ordinary temporary run leaves `HOME`, `CODEX_HOME`, the config
file, session history, personality, reasoning effort and MCP servers in place.
Repeatable global `-c` arguments select only the router provider for that
process, and `LINK_ASSISTANT_TOKEN` carries the credential. Use
`--isolated-config` when a disposable Codex home is intentionally required.

For Claude on an explicitly selected deployment, the default profile persists below
`$XDG_CONFIG_HOME/link-assistant-router/clients/claude/home`. Router creates
only the owner-only directory and lets Claude populate it. The normal settings,
credentials, shell files, sessions, permissions, theme, account data and model
cache remain byte-identical. `--extend-global-config` explicitly uses the
normal Claude profile; `--isolated-config` uses a disposable empty profile.

The Claude process also receives privacy-conscious defaults for
`DISABLE_ERROR_REPORTING`, `DISABLE_AUTOUPDATER`, and
`DISABLE_FEEDBACK_COMMAND`. Router sets each to `1` only when the invoking
environment did not already define it, and never persists those defaults.
Router does not install `DISABLE_TELEMETRY`,
`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`, or `DO_NOT_TRACK`: in Claude Code
2.1.265 these controls can disable feature-flag evaluation and hide gated
built-in tools such as `Monitor`. When an active blocker is inherited, Router
preserves it and records a warning in the launcher log with the exact variable name. Upstream
currently exposes no supported environment combination that both disables
usage telemetry and guarantees fresh remote feature flags.

The process overlay sets Router's URL/token, clears the higher-priority API key,
enables gateway discovery, and adds a dynamic `modelPicker` through Claude's
supported `--settings` option. Gateway discovery supplies exact Claude IDs;
the picker adds every authorized ID that Claude's discovery filter would hide.
A row carries `behavesAs` only when that exact live catalog row supplies a
verified capability; a row without it is still listed (issue #620). Router does
not assign one identity to every model owned by z.ai or infer an identity from a
GLM name, and it does not write a model cache or invent prefixes. On a z.ai-only
catalog the picker replaces Claude's built-in family rows, and Router pins the
family variables behind the `Default (recommended)` row to an authorized exact
model, so every selectable row, Default included, names a model the token can
reach (issue #630). Claude Code 2.1.255 or newer is
required; 2.1.265 is the pinned test baseline, not a maximum.

When present, that identity is load-bearing twice over. It sets the context window Claude Code assumes:
an identity describing a smaller window than the provider offers makes the
client auto-compact sessions that still had room. It is also the only thing
Claude Code's auto-mode gate reads — the gate refuses a fixed set of identities
outright, so advertising one of those reported `auto mode unavailable for this
model` for every model of the provider, however capable (issue #565). Router
Router therefore leaves an unverified identity absent and refuses a launch that
would require it. The provider model id sent on the wire is unchanged.

The same `--settings` also sets `verbose: true`, which keeps a completed
thinking trace visible instead of collapsing it to `Thought for Ns` once the
response finishes. The Router-owned profile deliberately copies nothing from
your normal Claude profile, so this restores the presentation you already have
there without `--extend-global-config`, `Ctrl+O`, or a per-launch flag. It
changes presentation only: nothing is fabricated for a response that returns no
thinking, and Router's `--settings` precedes your own arguments so an explicit
override still wins.

Reset only this Router-owned Claude profile before launch with
`router with claude --reset-to-default-configuration`. The command asks for
interactive confirmation; put `--yes` before `claude` to skip it. Reset is
serialized, refuses an active profile, and retains an owner-only backup. Setup
or spawn failure restores the previous profile.

## Arguments, interaction, and models

Wrapper options go before the tool name. Everything after the tool name belongs
to the tool, even when its name collides with a wrapper option. The single
documented exception is Claude's exact
`--reset-to-default-configuration` operation immediately after `claude`; an
explicit `--` forces even that spelling through to Claude:

```bash
router with --non-interactive gemini "hi"
router with opencode run "hi"
router with codex --server https://router.example "hi"
router with codex -- --server client-owned-value
```

The explicit `--` is optional, but useful to make the boundary visible in
scripts.

**Session or task.** A bare positional is a prompt and selects the client's
native one-shot mode; a flag is an option passed to a session and does not.
Streams that are not a terminal are one-shot, so CI and pipelines need no flag.
`--interactive` and `--non-interactive` override the rule in either direction,
and when the mode is inferred from flags alone the wrapper records its decision
in Claude's launcher log or the shared operational log for other clients.

```bash
router with claude "fix the tests"     # one-shot: a prompt was given
router with claude --resume <id>       # a session: --resume is an option
echo "hi" | router with claude         # one-shot: no terminal
```

**Model and effort.** In an automatic session Router supplies the first
compatible model when the client needs an ID. A disposable free session offers
every model that passed discovery unless you narrow the selection.
On an explicitly selected deployment, `with` changes how the client reaches the model. Which
model that is, and how hard it thinks, are the user's own settings and are left
alone: no `--model`, no `MAX_THINKING_TOKENS`, no `model_reasoning_effort` and
no `OPENAI_REASONING_EFFORT` is passed unless asked for. The client's own
configuration decides, and the user's own environment variables reach it as
they would without the router.

`--model <id>` names one explicitly. `--pick-model` asks the router to choose
from the target's live catalog and reports what it picked and why. `opencode`,
`qwen` and `agent` are always given an id because their configuration embeds
the catalog and they cannot start without one. When a model is named, the
wrapper fetches the client's canonical `/api/services/*/models` route with the run token before execution and refuses an
unavailable one, listing what the selected server advertises.

## Selecting a server and token

A bare launch or `--local` probes loopback, starting with `ROUTER_PORT` and
8080. A saved server or stopped container cannot suppress this search.
The launcher can reuse a saved token for the same origin. It leaves the
selection file untouched. A usable existing Router supplies its own authorized
models. Without a local listener, usable credential or compatible catalog,
the default is a [disposable free session](free-providers.md). Authentication
errors and malformed responses remain errors. Cursor uses the disposable MCP
bridge even when a Router is running.

- Use `--server URL` or `LINK_ASSISTANT_ROUTER_URL` (alias `ROUTER_URL`) to
  choose a deployment. `--local` ignores an environment URL.
- Use `--managed` to request Docker even with a saved or environment URL.
- Supplying a credential, management URL, profile extension or reset selects
  the regular deployment workflow. The credential options are `--token`,
  `--token-stdin`, `LINK_ASSISTANT_ROUTER_TOKEN` and `LINK_ASSISTANT_TOKEN`.
- With `ROUTER_FREE_PROVIDERS=0`, `CI` or `GITHUB_ACTIONS`, automatic free
  discovery stays off. Regular selection uses flags, environment, saved
  selection, then local discovery or managed Docker. In this mode `--local`
  requires a running listener. Global configuration keeps its own selection.

On a fresh [manual installation](../install/README.md), `router with claude`
can use the [local launcher credential](../install/secrets.md) for the running
server. The client receives only its own run token.

```bash
# Explicit remote server; starts nothing locally.
printf '%s\n' "$ROUTER_TOKEN" | \
  with-router --server https://router.example.internal --token-stdin codex "hi"

# Persist a selection. The token file is owner-readable only and never echoed.
printf '%s\n' "$ROUTER_TOKEN" | \
  router server use https://router.example.internal --token-stdin
router server status
router server use --clear
```

When the administrator listener is separate, persist it explicitly while the
positional URL remains the client-facing inference origin:

```bash
printf '%s\n' "$ROUTER_ADMIN_TOKEN" | router server use \
  https://router.example \
  --ca-cert /secure/router-inference-ca.pem \
  --management-server https://router-admin.example \
  --management-ca-cert /secure/router-management-ca.pem \
  --token-stdin
router with claude
```

The wrapper checks health and catalogs only on the inference listener, mints
and revokes only on the management listener, and exposes only the inference
origin to the launched client. Each optional PEM bundle is validated, copied
to owner-only Router state, and trusted only for its associated origin. Normal
chain, validity, hostname, and IP SAN checks stay enabled. Claude receives the
inference bundle through `NODE_EXTRA_CA_CERTS`; Router never sets
`NODE_TLS_REJECT_UNAUTHORIZED` or persists an insecure-verification flag. The
source PEM need not remain in the project, and `router server use --clear`
removes only the Router-owned copies for that selection.

Passing `--token` is convenient but records the value in shell history. Prefer
stdin or the environment for a credential. An ordinary token is validated and
used unchanged. An admin credential is never given to the client: the wrapper
mints a short-lived ordinary token labelled with a non-identifying run suffix,
optionally applies `--run-max-requests`, and revokes it when the client exits.
Expired or revoked run credentials are compacted during later issuance, so
repeated wrapper runs do not grow durable token storage forever. Mint failure
stops before client launch; a one-hour default TTL is the crash backstop.

## Managed local Docker server

In managed mode, one locked, shared container named
`link-assistant-router-managed` is created from
`ghcr.io/link-assistant/router:latest`. Its state lives in the named volume
`link-assistant-router-managed-data`. Concurrent wrappers register their PIDs;
the last live user stops the container but never removes it. A detached reaper
and next-run stale-PID pruning handle wrapper crashes.

```bash
router server status
router server start       # keep running explicitly
router server claim       # reveal and claim bootstrap admin once
router server stop        # preserves container and volume
router server remove      # refuses and explains credential loss
router server remove --yes
```

`remove --yes` permanently deletes issued tokens, logs, and authorized vendor
subscriptions from the managed volume. Docker-not-installed, stopped-daemon,
and socket-permission failures have separate remediation messages. Port 8080 is
used when free; otherwise an available loopback port is recorded. A container
with the managed name but without the ownership label is never adopted.

Inside another container, its own `localhost` is not the host. Supply a URL
reachable from that network, for example `--server
http://host.docker.internal:8080` where the runtime provides that hostname.

Before `server claim`, the router-minted bootstrap administrator remains in the
managed container's startup log. The wrapper reads it only to mint a
short-lived ordinary token; neither the host-side lifecycle state nor the
client receives it. `server claim` deliberately prints that credential once
and closes unattended minting. Existing runs keep their ordinary tokens, while
each later run must receive `--token`, `--token-stdin`, or
`LINK_ASSISTANT_ROUTER_TOKEN`. An ordinary token can be issued directly in the
managed container with:

```bash
docker exec link-assistant-router-managed router tokens issue \
  --ttl-hours 24 --label with-router
```

## Permanent configuration and exact undo

Permanent changes are opt-in, and have their own name:

```bash
router configure codex --server https://router.example.internal
router configure --undo codex
```

`with --global codex` and `with --global --undo codex` are the same command
under an older name and keep working — they map onto `configure` rather than
carrying a second implementation that can disagree with it.

The first command saves the original bytes, ownership marker, and permissions,
mints a credential from the target and stores it outside the client config at
mode 0600. Undo restores the file exactly, revokes that credential, and removes
wrapper-owned backups. If the user edits the managed config after setup, undo
refuses to overwrite those newer edits. Tokens are never persisted in client
configuration. Cursor and Gemini report their client-side limitation; Grok has
no persistent base-URL setting, so `configure grok` writes the credential file
that is its whole configuration and says to source it.

See [configure-clients.md](configure-clients.md) for the full surface.

## Quick verification

First check the selected router, then ask the client a tiny question:

```bash
curl -fsS https://router.example.internal/api/health
with-router --server https://router.example.internal --token-stdin codex "reply only: hi"
```

Expect the health check to identify a reachable router and the client to reply
`hi`. If no subscription is usable, the wrapper stops before launch and names
the `router auth <provider>` command to run on the router host.
