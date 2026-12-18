## Configuration

Configuration is read by `lino-arguments` in this order: CLI flags,
environment variables, `.lenv`, then `.env`. The default file format is
Lino-style key/value notation:

```text
UPSTREAM_PROVIDER: openai-compatible
OPENAI_COMPATIBLE_PROVIDER_NAME: litellm
OPENAI_COMPATIBLE_BASE_URL: http://litellm:4000/v1
OPENAI_COMPATIBLE_MODEL: claude-sonnet
OPENAI_COMPATIBLE_MODELS: claude-sonnet,gpt-4o
OPENAI_COMPATIBLE_SUPPORTED_CLIENTS: opencode
```

Manual installations [create and reuse a key](../../docs/install/secrets.md). Keep administrator credentials separate. Router refuses published example secrets. Management on the combined listener is loopback-only by default;
`MANAGEMENT_ALLOW_REMOTE=true` explicitly enables remote access. Five consecutive
failed authentications ban that socket peer IP for 30 minutes; loopback is exempt
by default. Settings, proxy trust, recovery, deploy and bot interactions are in
[Management access](../../docs/security/management-access.md).

Every flag listed in `--help` has an env-var alias and can be configured from
`.lenv` with the same env-var key.

### Core

| Flag / env | Default | Required | Description |
|---|---|---|---|
| `--token-secret` / `TOKEN_SECRET` | Per-user file | Optional override | Secret key for signing/validating JWT tokens and encrypting stored provider keys. A command that only reads local files or acts on another deployment does not need one |
| `--port` / `ROUTER_PORT` | `8080` | No | Port to listen on |
| `--host` / `ROUTER_HOST` | `0.0.0.0` | No | IP or network alias to resolve once and bind to |
| `--listener` / `LISTENERS` | — | No | Repeatable `ADDR=combined\|inference-only,http\|tls` primary listener. `LISTENERS` separates entries with `;`. When present, these replace the legacy `--host`/`--port` primary listener; otherwise existing single-listener behavior is unchanged |
| `--claude-code-home` / `CLAUDE_CODE_HOME` | `~/.claude` | No | Primary Claude Code credentials directory |
| `--upstream-provider` / `UPSTREAM_PROVIDER` | `auto` | No | Automatically route by model across healthy credentials, or pin `anthropic`, `codex`, `gemini`, `qwen`, `gonka`, `crater`, `openai-compatible`, or `z.ai-coding-plan` |
| `--allow-subscription-bridge` / `SUBSCRIPTION_BRIDGE_OVERRIDES` | — | No | Repeatable exact `CLIENT:PROVIDER` risk acceptance, such as `codex:claude`; no broad compatibility switch exists |
| `--allow-proxied-client` / `PROXIED_CLIENT_OVERRIDES` | — | No | Repeatable reviewed proxy identity; currently only `codex`, permitting a Codex-bound Bearer token plus `X-Link-Assistant-Proxied-Client: codex` to call canonical Codex Responses without the native CLI fingerprint |
| `--upstream-base-url` / `UPSTREAM_BASE_URL` | `https://api.anthropic.com` | No | Upstream Anthropic API URL |
| `UPSTREAM_CONNECT_TIMEOUT_SECS` | `10` | No | Seconds to wait for an upstream TCP and TLS connection; `0` disables the bound |
| `UPSTREAM_FIRST_BYTE_TIMEOUT_SECS` | `120` | No | Seconds to wait for an upstream's response headers; `0` disables the bound |
| `UPSTREAM_IDLE_TIMEOUT_SECS` / `UPSTREAM_READ_TIMEOUT_SECS` | `120` | No | Seconds to wait for the *next byte* from an upstream before failing the request; `0` disables the bound. A long answer may legitimately stream for many minutes, but a backend that has gone silent must not leave a client waiting forever. A stream that stalls mid-answer ends with one in-band error event (`timeout_error` for Anthropic clients) |
| `--model-catalog-sources` / `MODEL_CATALOG_SOURCES` | (none) | No | Comma-separated URLs or file paths for validated operator definitions over live model inventory; later sources win ([format and precedence](../../docs/model-catalog-sources.md)) |
| `--model-catalog-refresh-secs` / `MODEL_CATALOG_REFRESH_SECS` | `10800` | No | Source refresh interval; failures retain each source's last good definitions |
| `--local-model name=provider:upstream` | (none) | No | Repeatable local definitions with highest precedence; exact upstream IDs must exist in authorized live inventory |
| `UPSTREAM_ALLOW_PRIVATE_NETWORKS` | (none) | No | Comma-separated address classes an API-key provider base URL may reach: `loopback`, `private`, `link-local`, or `all`. By default these and cloud metadata addresses are refused when the provider is configured, when it is used, and again when its host name is resolved (DNS rebinding). Requests sent through a system `HTTPS_PROXY` are resolved by the proxy, so the resolve-time check does not apply to them |
| `--api-format` / `UPSTREAM_API_FORMAT` | (auto) | No | Restrict the proxy to `anthropic` / `bedrock` / `vertex` |
| `--bridge-model` / `ANTHROPIC_BRIDGE_MODEL` | (from live catalog) | No | Upstream model used when the Anthropic service is served from a non-Anthropic upstream. Unset selects one from the account's live catalog ([details](../../docs/use-cases/chatgpt-in-claude-code.md)) |
| `--bridge-model-policy` / `BRIDGE_MODEL_POLICY` | `first-advertised` | No | How to pick that model from the catalog: `first-advertised` or `last-advertised`. When no compatible model exists the request fails with `model_selection_required` rather than falling back to a built-in name |
| `--audit-log` / `AUDIT_LOG` | (disabled) | No | Append one JSON line per authorised request (token id, label, provider, surface, path, model) to this file ([details](../../docs/use-cases/audit-and-monitoring.md)) |
| `--request-log` / `REQUEST_LOG` | `$DATA_DIR/requests` | No | Root directory for redacted per-token JSONL exchange logs, tied together by `correlation_id` |
| `--request-log-max-bytes` / `REQUEST_LOG_MAX_BYTES` | `104857600` (100 MiB) | No | Per-token request-log size bound; each token independently discards its oldest complete records first. The store's total is this bound times the number of tokens with recorded traffic — cap that with the row below |
| `--request-log-max-total-bytes` / `REQUEST_LOG_MAX_TOTAL_BYTES` | `4294967296` (4 GiB) | No | Bound across the whole request store; the least recently written token directories are removed first. `0` disables the total cap |
| `WEBSOCKET_RECORD` | off | No | Opt in to durable audit recordings of relayed Responses WebSocket, Codex Remote Control and native WebSocket sessions (`1`/`true`/`yes`/`on`). Nothing is written while it is unset |
| `WEBSOCKET_RECORD_DIR` | `$DATA_DIR/websocket-records` | No | Directory for WebSocket session recordings; a relative path is resolved under `$DATA_DIR`. Point it (or `DATA_DIR`) at the persistent volume |
| `WEBSOCKET_RECORD_MAX_MESSAGE_BYTES` | `1048576` (1 MiB) | No | Largest stored frame content; longer frames are truncated after redaction and marked `truncated` |
| `WEBSOCKET_RECORD_MAX_SESSION_BYTES` | `33554432` (32 MiB) | No | Bound per recorded session; later frames are counted in `omitted_messages` instead of stored |
| `WEBSOCKET_RECORD_MAX_TOTAL_BYTES` | `1073741824` (1 GiB) | No | Bound across all recordings, including those left by earlier runs; new sessions are not recorded once it is reached |
| `--max-proxy-request-bytes` / `MAX_PROXY_REQUEST_BYTES` | `67108864` (64 MiB) | No | Deliberate proxy request-body ceiling; independent of request-log capture and returns HTTP 413 when exceeded. Native Anthropic Files and Skills multipart uploads are bounded and spooled to temporary disk before relay; set this to `524288000` to permit Claude's full 500 MiB upload maximum, with matching free disk space |
| `CONVERSATION_RECORD` | (disabled) | No | Record complete client exchanges to this file as links notation — ordered streamed events, thinking blocks, signatures, tool calls and results — with credentials redacted at record time, so a recording is safe to commit next to the tests that use it |
| `CONVERSATION_REPLAY` | (disabled) | No | Answer from a recording instead of a provider. Turns are served in order and a request that does not match the recorded one for that turn fails the replay, naming the turn and the difference. Needs no credential and makes no upstream call; an unreadable recording aborts startup rather than reaching a provider |
| `--verbose` / `VERBOSE` | `false` | No | Mirror operational diagnostics to stderr and enable debug tracing |

### GitHub API credential proxy

The opt-in GitHub proxy lets an agent authenticate with its router-issued task
token while the real GitHub credential remains inside the router. The ordinary
HTTP/TLS listener serves REST, GraphQL, and git under the canonical
`/api/services/github/api/*`, `/api/services/github/api/graphql`, and
`/api/services/github/git/*` routes. GitHub CLI's fixed `/api/v3/*` and
`/api/graphql` paths, plus root `/git/*`, are aliases on the dedicated Unix
adapter only — see **GitHub CLI** below.

```env
GITHUB_PROXY_TOKEN_FILE=/run/secrets/github-token
# Or: GITHUB_PROXY_TOKEN=github_pat_...
# Optional enterprise/test upstream:
# GITHUB_PROXY_BASE_URL=https://github.example/api/v3
# Optional ordered JSON policy:
GITHUB_PROXY_POLICY=/etc/link-assistant/github-policy.json
```

No GitHub routes are mounted until a real upstream credential is configured.
Client `Authorization` is never forwarded; the router validates it as an
`la_sk_…` token and injects the operator credential upstream. Rate-limit and
request-id headers return to the client, while cookies and credentials do not.

Deletion, forced REST ref updates, GraphQL mutations whose operation deletes an
object, and forced GraphQL ref updates are denied by default. So are
destructive operations that do not spell their intent in the HTTP method:
`PUT` to branch protection or a repository ruleset, `POST` to repository
transfer, and a `PATCH` on a repository carrying `archived`, `private`,
`visibility` or `default_branch`. The principle is the effect, not the verb —
`PUT .../branches/{branch}/protection` replaces the whole protection object and
reaches the same end state as the `DELETE` beside it, and branch protection is
the control the rest of this policy leans on. An ordered policy
file can override a narrow operation without weakening the remaining defaults:

```json
{
  "rules": [
    {"effect":"allow", "method":"DELETE", "path":"/repos/acme/demo/issues/*"},
    {"effect":"deny", "method":"POST", "path":"/repos/acme/production/**"}
  ]
}
```

The first matching configured rule wins, then the built-in destructive policy
applies. `*` matches one path segment and `/**` matches the remainder. A blocked
call returns `403` with a GitHub-shaped `message` and
`x-link-assistant-policy: blocked`. This protects ref deletion and forced ref
updates over both the API and the git transport.

#### Git transport

Point a client at the router and its pushes answer to the same policy:

```bash
git config --global url."https://router.example.internal/api/services/github/git/".insteadOf "https://github.com/"
```

Ref deletions and forced updates to existing branches are **refused by
default**; creates and fast-forwards pass through, and a refusal is recorded in
the per-token `requests.lino` alongside the API calls. The caller never holds a
GitHub credential — the router presents its own upstream. To permit one ref
deliberately, add an allow rule naming it, which is a change only an operator
with access to the router can make:

```json
{"rules": [{"effect": "allow", "path": "/api/services/github/git/acme/demo/refs/heads/scratch"}]}
```

#### Scoping a token to repositories

A token may be restricted to named repositories, evaluated ahead of the rules
above:

```bash
router tokens issue --label agent-task --github-repo acme/demo
```

Omit `--github-repo` for unrestricted access, which is the default: the proxy
already keeps the operator credential out of the caller's hands, and narrowing
further is an opt-in. Rotation preserves the scope.

#### GitHub CLI

`gh` builds a custom host's REST base as `https://<host>/api/v3/` and will not
use Router's canonical `/api/services/github/...` prefix. Its compatibility
routes therefore live on the dedicated GitHub adapter socket, not on the
ordinary HTTP/TLS listener. Configure the socket and point `gh` at it:

```env
LISTEN_UNIX_SOCKET=/run/router/router.sock
```

```bash
gh config set http_unix_socket /run/router/router.sock
export GH_HOST=router.example.internal
export GH_ENTERPRISE_TOKEN="$LINK_ASSISTANT_TOKEN"
gh api rate_limit
gh issue list -R acme/demo
```

The host is only a routing label when `http_unix_socket` is set; traffic is
plain HTTP over the owner-only local socket. An ordinary Router TLS port does
not expose root `/api/v3`, `/api/graphql`, or `/git/*` aliases. Remote clients
should reach the adapter socket through a local sidecar or an explicitly
configured reverse proxy that maps those exact adapter routes.

The credential the proxy presents upstream can be taken from an existing `gh`
login instead of a separately minted token:

```bash
router auth gh --from-gh-config ~/.config/gh   # or --token-stdin
router auth gh --status
```

Every provider can be adopted the same way, which is how a headless deployment
is provisioned without a browser round-trip — run on the deployment itself,
where a login already exists or has been mounted:

```bash
router auth import claude        # from ~/.claude; a Keychain-only login is refused safely
router auth import codex         # from ~/.codex
router auth import gh            # from $GH_CONFIG_DIR, else ~/.config/gh
router auth import claude /path  # or name the source, read exactly as given
router auth import --all         # every login this machine has, in one step
router auth import codex --if-absent # install only while the destination is empty
router auth import codex --safe-refresh-chain-import-v1 # assert the safe contract
router auth import codex --json  # stable machine-readable recovery outcome
router auth import --resume <transaction-id> --json --local # retry retained state
```

Importing is a different operation from authorizing, not a variation of it:
authorizing goes and gets a new credential interactively, importing adopts one
that already exists. The per-provider flags (`--from-claude-home`,
`--from-codex-home`, `--from-gh-config`) keep working.

Import installs into the credential home of the machine running it, and no
router accepts a credential over HTTP, so it cannot provision a *different*
deployment. With another router selected it refuses and names that router and
the directory it reads from, rather than quietly acting here (issue #291). To
authorize a remote deployment from this machine, use `router auth claude` or
`router auth codex`, which do follow the selection.

The human report says what Router adopted — where it came from, when it expires,
and whether it carries a refresh token. `--json` instead emits one versioned
envelope whose `results` have stable `provider`, `outcome`, `phase`,
`previous_credential_safe`, and `transaction_id` fields. Outcomes are
`not_attempted`, `exchange_rejected`, `successor_retained`, `promoted`, and
`already_present`; phases are `preflight`, `exchange`, `persistence`, `catalog`,
and `promotion`. The JSON never includes diagnostic prose, credential documents,
access tokens, refresh tokens, or secret file contents. Operational failures
still use a non-zero process status.

Before anything reaches the destination, a fresh import proves the current
access token at the vendor's non-inference model catalog without calling the
OAuth token endpoint. It then installs an atomic reference to the one writable
vendor credential file, so Router and the vendor client advance the same
refresh chain. Expired or near-expiry, Keychain-only, read-only, rejected,
malformed, timed-out, or unreachable candidates fail without spending a refresh
token or changing the destination. Conditional provisioning that finds a
destination returns `already_present` before reading the candidate. A retained
`--resume` transaction is already Router-owned and keeps the isolated
refresh-chain recovery behavior and opaque transaction result described above.

Router includes Gemini CLI's public installed-app OAuth client configuration,
so an imported standard login needs no copied secret. A custom client remains
available by setting both `GEMINI_OAUTH_CLIENT_ID` and
`GEMINI_OAUTH_CLIENT_SECRET`; a partial override fails before a rotating refresh
token is spent.

Subscription imports use the same durable provider/account lock as refresh and
native login. Ordinary import is an explicit replacement operation.
`--if-absent` is the provisioning-safe form for Claude, Codex, Gemini, and Qwen:
it rechecks the destination and recovery sidecar while holding that lock and
never replaces a login that already exists or appeared while it waited. A
candidate must pass the same positive refresh-chain and catalog checks in both
modes; there is no force bypass. Deployment tooling can pass
`--safe-refresh-chain-import-v1` as a stable capability assertion: older Router
versions reject the flag, while versions that accept it guarantee
non-destructive access-token validation plus a locked atomic reference to one
writable authoritative source.

On macOS an unqualified Claude import still consults both the conventional file
and login Keychain. If the Keychain wins, import refuses before any provider
request because Router cannot durably update that store; let Claude Code renew
and expose a current writable file first. Naming a source directory means
*this* credential from *there*, so the machine-wide store is left out and the
named directory is read exactly as given. Without that distinction a pool of
per-account directories collapses onto whichever account happens to be logged
in interactively. Retained Router-owned transactions can be resumed with
`router auth import --resume <transaction-id> --local`; callers do not discover
or construct an internal path. To withdraw an installed credential:

```bash
router auth claude --clear     # or codex / gh
router auth clear z.ai         # any provider added through `providers add`
router auth status --clear-all # every identity, for decommissioning
```

Whatever authorizes upstream traffic is a credential `auth` reports and
withdraws, however it was obtained. `auth status` lists the API-key providers
alongside the OAuth-style ones, and `auth clear --all` removes their stored keys
too — it does not report a clean deployment while an enabled key remains. An
API key supplied through `--api-key-env` lives in the router process's own
environment rather than the store, so withdrawal names it instead of claiming to
have removed it. Withdrawal still acts only on the machine it runs on and is
never performed over HTTP.

### TLS

The router serves plain HTTP by default. Set a certificate pair to serve HTTPS
instead:

```env
TLS_CERT_FILE=/data/router/tls/cert.pem
TLS_KEY_FILE=/data/router/tls/key.pem
```

For a private deployment with no public hostname — an internal-only sidecar —
the router can generate its own certificate, including the network alias
clients actually reach it by:

```env
TLS_SELF_SIGNED=1
TLS_SELF_SIGNED_DNS=hive-mind-router
```

`router tls ca` prints the certificate so clients can trust it, and
`router tls generate --dns <names>` creates the pair without starting the
server. The generated pair is reused across restarts, so clients that trust it
keep working.

#### Private management and public inference from one process

Repeat `--listener` to retain the complete route set on a private HTTP socket
while publishing only health, catalogs, and inference over TLS. All sockets
share the same tokens, providers, sessions, usage accounting, and redacted
request log:

```bash
export DATA_DIR=/var/lib/router
export TLS_SELF_SIGNED=1
export TLS_SELF_SIGNED_DNS=192.0.2.10

router \
  --listener '127.0.0.1:8080=combined,http' \
  --listener '0.0.0.0:8443=inference-only,tls' \
  serve
```

Use the address clients actually reach in `TLS_SELF_SIGNED_DNS`; an IP value is
placed in the certificate's IP SAN. A `tls` listener fails startup unless the
certificate can be generated or loaded, and every configured socket is bound
before any starts serving. Thus a bad certificate or address collision cannot
leave only part of the requested deployment online.

Export the generated CA on the server and copy that PEM to the client. Install
it as described below, then save the public inference origin separately from
the private management origin (which may be reached through an existing SSH
tunnel):

```bash
# On the server, then copy /tmp/router-ca.pem to the client:
router tls ca > /tmp/router-ca.pem

printf '%s\n' "$ROUTER_ADMIN_TOKEN" | router server use \
  https://192.0.2.10:8443 \
  --ca-cert /tmp/router-ca.pem \
  --management-server http://127.0.0.1:8080 \
  --token-stdin
router with claude
```

The Router CLI copies the PEM into its owner-only state, trusts it only for the
selected inference origin, and passes that same trust to the launched Claude
Code process. The source PEM may then be moved or removed. If the management
origin also uses a private CA, add
`--management-ca-cert /path/to/management-ca.pem`. A missing, unrelated,
expired, or wrong-SAN certificate fails closed; Router never disables TLS
verification.

Only `https://192.0.2.10:8443` is written to the client configuration. Even an
admin credential receives `404 Not Found` for management, GitHub/Git,
ActivityPub, and admin UI paths on that inference-only socket.

### Trusting the certificate

How a client is told to trust a self-signed certificate differs per client, and
for `gh` it differs per platform as well.

**`curl`** takes the certificate directly:

```bash
router tls ca > /tmp/router-ca.pem
curl --cacert /tmp/router-ca.pem https://router.internal:8080/api/health
```

**`git`** takes it through its own configuration:

```bash
git config --global http.https://router.internal.sslCAInfo /tmp/router-ca.pem
```

**`gh` depends on the platform,** because it is a Go program and Go resolves
roots differently per OS. On Linux (and the BSDs and Solaris) `crypto/x509`
reads `SSL_CERT_FILE` in `root_unix.go`, so the variable is all `gh` needs. On
macOS `root_darwin.go` goes to the Security framework instead and ignores it,
and `gh` has no `--cacert` flag, so the PEM cannot be handed to it at all:

```bash
router tls ca > /tmp/router-ca.pem
export SSL_CERT_FILE=/tmp/router-ca.pem   # Linux/BSD; ignored on macOS
gh api user
```

Every client that must trust the certificate, and the setting that does it:

| Client | Setting | Platform |
| --- | --- | --- |
| `curl` | `--cacert /tmp/router-ca.pem` | all |
| `git` | `http.<url>.sslCAInfo`, or `GIT_SSL_CAINFO` | all |
| `gh`, `codex` | `SSL_CERT_FILE` | Linux/BSD only |
| Claude Code and other Node clients | `NODE_EXTRA_CA_CERTS` | all |

On macOS, or wherever you would rather not distribute a CA at all, two routes
work, in order of how little they ask:

1. **A unix socket** — `gh` honours `http_unix_socket`, and over a socket it
   speaks plain HTTP, so no certificate is involved at all. This is the
   recommended path for a local or sidecar deployment, and the only one that
   works for `gh` on macOS:

   ```env
   LISTEN_UNIX_SOCKET=/run/router/router.sock
   ```

   ```bash
   gh config set http_unix_socket /run/router/router.sock
   export GH_HOST=router.internal          # any name; the socket decides the route
   export GH_ENTERPRISE_TOKEN="$LINK_ASSISTANT_TOKEN"
   gh api user
   ```

   The socket is owner-only by default, so it bounds access at least as tightly
   as the loopback port it replaces. When the client runs as another uid — a
   router sidecar serving task containers — widen it deliberately rather than
   with `chmod 0666`:

   ```env
   LISTEN_UNIX_SOCKET=/run/router/router.sock
   LISTEN_UNIX_SOCKET_MODE=0660
   LISTEN_UNIX_SOCKET_GROUP=1000          # name or numeric gid
   ```

   Access is then bounded by that one gid rather than by every account on the
   host. Modes wider than `0666` are refused. The router keeps serving its TCP
   port as well.

2. **A real certificate** via `TLS_CERT_FILE`/`TLS_KEY_FILE`, which is the right
   answer for a shared or multi-user host: nothing has to be trusted specially,
   because the certificate already chains to a public root.

Installing the generated certificate into the OS trust store also works, but it
is a machine-wide change that an operator may not be permitted to make on a
shared host — so it is a last resort rather than the documented path.

### Gonka provider

Gonka support is optional. Configure an OpenAI-compatible Gonka broker with an
API key, then set `UPSTREAM_PROVIDER=gonka` to pin the deployment to it. With
`UPSTREAM_PROVIDER=auto`, compatible clients can also route exact IDs from its
live catalog alongside other healthy providers.

```env
TOKEN_SECRET=your-router-token-secret

UPSTREAM_PROVIDER=gonka
GONKA_API_KEY=your_gonka_broker_api_key
GONKA_SOURCE_URL=https://your-gonka-broker.example
# Optional exact default/narrowing rule:
GONKA_MODEL=your-current-gonka-model
```

| Flag / env | Default | Required | Description |
|---|---|---|---|
| `--gonka-api-key` / `GONKA_API_KEY` | — | Yes, for Gonka | Bearer key for the configured Gonka-compatible broker |
| `--gonka-private-key` / `GONKA_PRIVATE_KEY` | — | Unsupported | Direct-wallet mode is rejected before startup; Router does not implement the official endpoint-resolution and secp256k1 signing protocol |
| `--gonka-source-url` / `GONKA_SOURCE_URL` | — | Yes, with `GONKA_API_KEY` | Explicit Gonka-compatible broker URL; official direct-wallet nodes are not assumed to accept broker API keys |
| `--gonka-model` / `GONKA_MODEL` | — | No | Default model when omitted and exact narrowing of the live catalog; never a synthetic catalog entry |

Direct-wallet credentials must be used through an implementation of Gonka's
official protocol, such as a compatible broker. Router will not substitute its
own signature format, and deliberately has no official-node URL default in
broker mode.

### Crater ForgeFed provider

Crater support is optional. It keeps router-issued `la_sk_...` tokens at the
edge, then uses ForgeFed to submit work to a remote ticket tracker or exchange.

```env
TOKEN_SECRET=your-router-token-secret

UPSTREAM_PROVIDER=crater
CRATER_FORGEFED_INBOX=https://tracker.example/inbox
CRATER_FORGEFED_TARGET=https://tracker.example/projects/demo
# Optional; defaults to ACTIVITYPUB_ACTOR_BASE_URL/api/services/activitypub/actor/code
CRATER_FORGEFED_ACTOR=https://router.example/api/services/activitypub/actor/code
```

| Flag / env | Default | Required | Description |
|---|---|---|---|
| `--crater-forgefed-inbox` / `CRATER_FORGEFED_INBOX` | — | Yes, for Crater | Remote ForgeFed inbox that receives `Offer{Ticket}` activities |
| `--crater-forgefed-actor` / `CRATER_FORGEFED_ACTOR` | `${ACTIVITYPUB_ACTOR_BASE_URL}/api/services/activitypub/actor/code` | No | Local actor URI used in outbound activities |
| `--crater-forgefed-target` / `CRATER_FORGEFED_TARGET` | inbox URI | No | Ticket tracker or project URI used as `Offer.target` |
| `--crater-poll-interval-ms` / `CRATER_POLL_INTERVAL_MS` | `1000` | No | Delay between task URI polls |
| `--crater-poll-timeout-secs` / `CRATER_POLL_TIMEOUT_SECS` | `120` | No | Maximum wait for `isResolved:true` |

### OpenAI-compatible / LiteLLM provider

Generic OpenAI-compatible providers are used when
`UPSTREAM_PROVIDER=openai-compatible`. The boot-time config can come from
`.lenv`, env vars, or CLI flags:

```text
UPSTREAM_PROVIDER: openai-compatible
OPENAI_COMPATIBLE_PROVIDER_NAME: litellm
OPENAI_COMPATIBLE_BASE_URL: http://litellm:4000/v1
OPENAI_COMPATIBLE_API_KEY_ENV: LITELLM_MASTER_KEY
OPENAI_COMPATIBLE_MODEL: claude-sonnet
OPENAI_COMPATIBLE_MODELS: claude-sonnet,gpt-4o
OPENAI_COMPATIBLE_SUPPORTED_CLIENTS: opencode
```

| Flag / env | Default | Required | Description |
|---|---|---|---|
| `--openai-compatible-provider-name` / `OPENAI_COMPATIBLE_PROVIDER_NAME` | `litellm` | No | Stored provider name to resolve |
| `--openai-compatible-base-url` / `OPENAI_COMPATIBLE_BASE_URL` | `http://localhost:4000/v1` | No | Upstream OpenAI-compatible `/v1` API base |
| `--openai-compatible-api-key` / `OPENAI_COMPATIBLE_API_KEY` | — | No | Inline upstream key; prefer persisted provider storage for long-lived secrets |
| `--openai-compatible-api-key-env` / `OPENAI_COMPATIBLE_API_KEY_ENV` | — | No | Environment variable containing the upstream key |
| `--openai-compatible-model` / `OPENAI_COMPATIBLE_MODEL` | — | No | Default model injected when requests omit `model` |
| `--openai-compatible-models` / `OPENAI_COMPATIBLE_MODELS` | — | No | Comma-separated models exposed from the authenticated service catalog |
| `--openai-compatible-supported-clients` / `OPENAI_COMPATIBLE_SUPPORTED_CLIENTS` | — | Yes for client access | Canonical clients whose reviewed adapter may use this ordinary provider; missing compatibility exposes no models and dispatch fails closed |

An ordinary provider is healthy only after its authenticated, non-inference
`GET /v1/models` succeeds. Router preserves those exact IDs and vendor metadata;
configured `models` can narrow that live result but cannot invent availability.
Catalog listing and dispatch therefore use the same intersection of live
provider health, live models, configured restrictions, signed client binding,
and `supported_clients`. Missing evidence fails locally before inference.

Persistent provider records live in `<DATA_DIR>/providers.lenv`. Inline
provider API keys are encrypted with AES-GCM using a key derived from
`TOKEN_SECRET`; API responses and CLI output only show whether a stored key is
present. `providers add` replaces the same name by default; `--if-absent`
atomically keeps an existing record instead. Policy-gated providers are staged,
validated with their non-inference catalogue, and promoted only after positive
acceptance, so a rejected candidate cannot displace a working credential.

The personal z.ai Coding Plan is deliberately **not** a generic provider. It is
experimental, disabled by default, single-subscriber, and requires separate
provider/client policy acknowledgements. See
[zai-coding-plan.md](../../docs/use-cases/zai-coding-plan.md) for the exact setup,
live catalog, exact model IDs, endpoints, and account-ban warning.

Lefine is a dedicated encrypted API-key kind for native OpenAI Chat
Completions clients. It validates new keys through the live non-inference
catalog, preserves native JSON/SSE behavior, and falls back only to exact
operator-configured IDs after a later catalog outage. See
[lefine.md](../../docs/use-cases/lefine.md).

A server application that speaks plain OpenAI Chat Completions has no CLI
adapter. List `openai-chat` in the provider's `supported_clients` and issue
the application a client token bound to `openai-chat`, optionally with
`budget_usd`. That token is honored only for Chat Completions (and the model
list) on `/api/services/openai/v1`. See
[openai-chat-server-applications.md](../../docs/use-cases/openai-chat-server-applications.md).

```bash
router providers add \
  --name litellm \
  --base-url http://litellm:4000/v1 \
  --model claude-sonnet \
  --models claude-sonnet,gpt-4o \
  --supported-client opencode \
  --api-key "$LITELLM_MASTER_KEY"

router providers list
router providers show litellm
router providers remove litellm
```

Provider records can also be imported from JSON, provider-store `.lenv`, or an
indented Links-style config:

```text
litellm
  kind "openai-compatible"
  base-url "http://litellm:4000/v1"
  model "claude-sonnet"
  models "claude-sonnet,gpt-4o"
  supported-clients "opencode"
  api-key-env "LITELLM_MASTER_KEY"
```

The HTTP API accepts the same shape at `POST /api/management/providers`:

```json
{
  "name": "litellm",
  "kind": "openai-compatible",
  "base_url": "http://litellm:4000/v1",
  "default_model": "claude-sonnet",
  "models": ["claude-sonnet", "gpt-4o"],
  "supported_clients": ["opencode"],
  "api_key_env": "LITELLM_MASTER_KEY"
}
```

### Routing & storage

| Flag / env | Default | Description |
|---|---|---|
| `--routing-mode` / `ROUTING_MODE` | `direct` | `direct` (OAuth substitution), `cli` (Claude CLI subprocess), or `hybrid` |
| `--storage-policy` / `STORAGE_POLICY` | `both` | Persistent token store: `memory`, `text` (Lino), `binary`, or `both` |
| `--data-dir` / `DATA_DIR` | platform-specific | Where `tokens.lino` / `tokens.bin` live |
| `--claude-cli-bin` / `CLAUDE_CLI_BIN` | (unset) | Local Claude CLI binary used by the `cli` backend, and by the last rung of credential recovery. Unset leaves that rung inert, so the router never spends the subscription on its own behalf |
| `--codex-cli-bin` / `CODEX_CLI_BIN` | (unset) | Local Codex CLI binary used by the last rung of credential recovery |
| `--disabled-subscriptions` / `DISABLED_SUBSCRIPTIONS` | (empty) | Comma-separated vendors (`codex`, `claude`, ..., or `all`) whose subscription credentials are never discovered, read, refreshed, tracked or reselected; persisted state for them stays inert. See [shared auth](../../docs/shared-auth.md) |
| `--vendor-refreshed-subscriptions` / `VENDOR_REFRESHED_SUBSCRIPTIONS` | (empty) | Comma-separated vendors whose own client is the only refresher of a shared credential file; the router follows its rotations and never spends the refresh token. See [shared auth](../../docs/shared-auth.md) |
| `ROUTER_VENDOR_REFRESH_ARGS` | per provider | Override the recovery probe for every provider, whitespace separated |
| `ROUTER_VENDOR_REFRESH_ARGS_CLAUDE` / `_CODEX` | per provider | Override the recovery probe for one provider; wins over the global form |
| `--additional-account-dirs` / `ADDITIONAL_ACCOUNT_DIRS` | (empty) | Comma-separated extra credential homes for the active subscription provider |
| `ACCOUNT_FORCE_MODEL_PREFIX` | `false` | Unprefixed requests exclude accounts with a configured model prefix |
| `--account-routing-strategy` / `ACCOUNT_ROUTING_STRATEGY` | `round-robin` | New-session policy: `round-robin`, `weighted-round-robin`, `priority`/`fill-first`, or `least-used`/`quota-first` |
| `--account-cooldown-secs` / `ACCOUNT_COOLDOWN_SECS` | `60` | Minimum cooldown after a quota response; a longer upstream `Retry-After` wins, capped at 24 hours |
| `--account-max-cooldown-secs` / `ACCOUNT_MAX_COOLDOWN_SECS` | `691200` | Maximum observed cooldown, including vendor resets; bounded to eight days |
| `--session-affinity-ttl-secs` / `SESSION_AFFINITY_TTL_SECS` | `3600` | Inactive seconds before a conversation can be assigned again; `0` disables affinity |
| `--session-affinity-subagents` / `SESSION_AFFINITY_SUBAGENTS` | `true` | Bind a new child session to its parent's account when the parent has an active binding |
| `--account-request-limits` / `ACCOUNT_REQUEST_LIMITS` | (unknown) | Comma-separated request caps, primary first then extras; must match pool size, and `0` means unknown/unlimited |
| `--pool-failover` / `POOL_FAILOVER` | `off` | `pre-first-byte` retries a pooled Claude request on the next eligible account after a 429, 529, retryable 5xx, transport error, or 401 — only before the first response byte reaches the client. `off` relays the failure as before |
| `--pool-failover-max-attempts` / `POOL_FAILOVER_MAX_ATTEMPTS` | `3` | Upstream attempts per round under pool failover, the first included (1-16) |
| `--pool-failover-budget-secs` / `POOL_FAILOVER_BUDGET_SECS` | `30` | Wall-clock seconds after which pool failover stops trying further accounts |
| `--pool-retry-rounds` / `POOL_RETRY_ROUNDS` | `0` | Additional pre-first-byte retry rounds (0-16); zero preserves the existing single round |
| `--pool-max-retry-credentials` / `POOL_MAX_RETRY_CREDENTIALS` | `0` | Maximum distinct credentials per round; zero adds no cap beyond the failover attempt bound |
| `--pool-max-retry-interval-secs` / `POOL_MAX_RETRY_INTERVAL_SECS` | `30` | Longest cooldown wait accepted between rounds |
| `--account-pause-at-percent` / `ACCOUNT_PAUSE_AT_PERCENT` | (unset) | Pause a pooled account once a vendor rate-limit window reports this utilization percentage (1-100); it resumes when the window resets. Unset never pauses |
| `--intercept-warmup` / `INTERCEPT_WARMUP` | `false` | Answer Claude Code's `Warmup` probe locally (JSON or SSE) instead of spending subscription quota on it |
| `--account-pool-idle-timeout-secs` / `ACCOUNT_POOL_IDLE_TIMEOUT_SECS` | `90` | Seconds an idle upstream connection of a pooled account stays open; `0` keeps idle connections |
| `--account-connection-max-age-secs` / `ACCOUNT_CONNECTION_MAX_AGE_SECS` | `300` | Seconds after which a pooled account's upstream client is replaced, so no connection outlives it; `0` never replaces it |
| `--account-egress-proxy` / `ACCOUNT_EGRESS_PROXY` | (none) | Per-account egress proxies, `ACCOUNT=SPEC,...`; see [Per-account connections and egress](#per-account-connections-and-egress) |

#### Pool failover and vendor rate limits

Ordinary quota errors cool the requested model on its account, preserving
sibling models. Terminal quota and authentication failures cool the whole
account. Admins can switch the strategy for new sessions and reset all,
account or model cooldowns through authenticated, audited management routes.
See [Account routing controls](../../docs/account-routing.md) for request examples,
retry bounds and parent-session identifiers.

With `POOL_FAILOVER=pre-first-byte`, a pooled request that fails before any
byte reaches the client is retried on the next eligible account, under one
correlation id; each switch is logged as a `pool_failover` request-log record
and counted in `link_assistant_pool_failovers_total`. The client sees one
response and is billed once. A conversation bound to a cooling account detours
for as long as the cooldown lasts and then returns to its account; concurrent
failovers rotate across the pool; tokens pinned to an account never fall back;
and a client that disconnects stops the retries. When a retry moves to a
different account, Claude `thinking`/`redacted_thinking` blocks (signed by the
first account) are dropped from the history. The Codex subscription path
(`/api/services/codex/v1/responses` and the routes bridged onto it) follows the
same policy; there a switch drops `reasoning` input items that carry
`encrypted_content`, which only the issuing account can decrypt. A retry on the
same account, or the first attempt, forwards the body unchanged.

Every Claude response — `count_tokens` included — is read for the
`anthropic-ratelimit-unified-*` headers (names are case-insensitive). A rejected
window cools the account until its reset, the longest window winning; a
rejection that only concerns one model family (for example `7d_opus`) cools
that family on the account instead of the whole credential. With
`ACCOUNT_PAUSE_AT_PERCENT`, an account whose window reaches the threshold is
paused until the reset. Operators can pause and resume accounts from the CLI,
which calls the admin API of the selected router (`--server`, or the
configured one) and edits this machine's data directory with `--local`:

```bash
router accounts pause account-1 --reason maintenance --until 6h
router accounts pause account-1 --until 2026-12-01T00:00:00Z
router accounts resume account-1
```

`--until` takes Unix seconds, an RFC 3339 time or a delay (`90m`, `6h`, `2d`);
without it the pause lasts until `resume`. The same over HTTP:

```bash
curl -X POST -H "Authorization: Bearer $ADMIN_KEY" \
  -d '{"reason":"maintenance","until_unix":1767225600}' \
  http://localhost:8080/api/management/accounts/account-1/pause
curl -X POST -H "Authorization: Bearer $ADMIN_KEY" \
  http://localhost:8080/api/management/accounts/account-1/resume
```

The state is persisted under the data directory and shown by
`GET /api/management/accounts` (`cooldown_reason`, `cooldown_until_unix`,
`model_cooldowns`, `paused`, `windows`), `accounts list --json`, `usage`
(`rate limits:` line and the `cooling_down_accounts`, `paused_accounts`,
`model_cooldowns` JSON fields), `doctor`, `deploy --status`, and the aggregate
gauges `link_assistant_pool_accounts_cooling_down`,
`link_assistant_pool_accounts_paused` and `link_assistant_pool_model_cooldowns`
plus `link_assistant_warmup_intercepted_total` on `/metrics`.

#### Per-account connections and egress

Every pooled account (`primary`, `account-1`, ...) sends with its own HTTP
client, on the Anthropic pass-through and on the Codex subscription path alike
(#678). Accounts therefore never share a TCP connection, and on canonical Codex
each account keeps its own Cloudflare cookie store, so a vendor cannot link two
accounts through a reused connection or cookie. Token refreshes of an account
go through the same client. Without a pool, or without any of the settings
below, requests behave as before apart from this separation.

- Idle connections close after `ACCOUNT_POOL_IDLE_TIMEOUT_SECS` (default 90).
- After `ACCOUNT_CONNECTION_MAX_AGE_SECS` (default 300) the account's client is
  replaced on its next request. New requests open fresh connections; requests
  already in flight hold a reference to the old client and finish on their
  connection, which closes when the last of them ends. The cookie store is
  carried over. A connection can therefore outlive the maximum age only by the
  length of the request it is serving.

Optional per-account `routing-policy.json` files configure weights, model prefixes,
cooldown/retry behavior, error rules, safe header copies, aliases and exclusions.
Use `router accounts policy primary --file policy.json` locally or add `--server`
to update a running router. See [per-account routing policies](../../docs/use-cases/account-routing-policy.md)
for the schema, management endpoints and examples.

`ACCOUNT_EGRESS_PROXY` routes chosen accounts through a proxy
(`http://`, `https://`, `socks5://` or `socks5h://`, the last resolving host
names at the proxy). Credentials never appear on the command line or in the
variable itself; each entry is `ACCOUNT=SPEC` where `SPEC` is one of:

- `env:VAR` — the whole proxy URL, credentials included, is read from `VAR`;
- `file:PATH` — the same, read from a file (for example a mounted secret);
- a URL without a password, optionally followed by `;password-env=VAR` or
  `;password-file=PATH` naming where the password is read.

```bash
export ACCOUNT_EGRESS_PROXY='account-1=socks5h://alice@10.0.0.5:1080;password-file=/run/secrets/proxy-1,account-2=env:ACCOUNT_2_PROXY_URL'
```

A URL that carries a password is rejected at startup. Secrets are read when the
account's client is built, so a rotated secret file takes effect within one
maximum connection age. If an account's proxy cannot be resolved (variable
unset, file missing), its requests fail — they never fall back to a direct
connection — and pool failover, when enabled, moves on to the next account.
`doctor` shows the settings without credentials: a proxy URL is reduced to
scheme, host and port, and secrets appear only as their `env:`/`file:`
reference.

Limitations: only pooled requests are separated. A single-account router, the
Codex WebSocket transport, and background calls such as model catalogs and
subscription usage keep using the shared client.

#### Storage formats and ownership

Router-owned token state uses the associative stack. `tokens.lino` is a
portable Links Notation projection produced by `lino-objects-codec`, with each
record represented as `Type → SubType → Value`. `tokens.bin` is the same
semantic links network in a native `doublets` store backed by file-mapped
`platform-mem`. The `text`, `binary`, and default `both` policies select those
two projections; `memory` remains non-persistent. Hand-built `tokens.lino`
files and `LARTOK01` JSON containers from earlier releases are loaded and
atomically converted on first open.

Other files keep the format of the boundary they serve:

- Provider/client credentials and client settings such as
  `.credentials.json`, `auth.json`, `settings.json`, and `config.toml` are
  vendor-owned interoperability files. The router continues to read or update
  the vendor's expected shape.
- Per-token `requests/<token-hash>/requests.lino` files are router-owned and
  are written in Links Notation, one record per line: `((:"phase"
  "client_request") (:"model" "claude-opus-5") …)`. The one-record-per-line
  framing is unchanged, so log collectors and `grep` work exactly as before,
  and strings are written as themselves rather than base64 — a model name is
  still findable with `grep`. Records an earlier release wrote as JSON are read
  unchanged, so no conversion step is required.
- The file was called `requests.jsonl` through v0.123.1, when it already held
  Links Notation. It is now named for what it holds. An existing log is renamed
  on its token's next write; a token that has not been written since keeps its
  history under the old name and is still read. Nothing is rewritten and
  nothing is discarded — if a collector tails these files by name, point it at
  `requests.lino`.
- The optional audit JSONL stays JSON Lines. It is an interoperability
  boundary, not router-owned state: it exists to be consumed by log collectors
  and `jq`, and the documented recipes in
  [audit-and-monitoring.md](../../docs/use-cases/audit-and-monitoring.md) pipe it
  straight into `jq`.
- `providers.lenv` is the router's existing portable provider configuration
  interchange. Moving additional router-owned state onto doublets can be done
  independently of the token migration.

### Feature toggles

| Flag / env | Default | Description |
|---|---|---|
| `--disable-openai-api` / `DISABLE_OPENAI_API` | off | Hide OpenAI-compatible `/api/services/*` routes |
| `--disable-anthropic-api` / `DISABLE_ANTHROPIC_API` | off | Hide Anthropic and Bedrock service routes |
| `--disable-metrics` / `DISABLE_METRICS` | off | Hide management metrics, usage, and account routes |
| `--disable-login-api` / `DISABLE_LOGIN_API` | off | Hide `/api/management/login*` |
| `--login-cli-command` / `LOGIN_CLI_COMMAND` | `claude` | Compatibility backend driven on a PTY. The default value spawns nothing: both login modes run in-process |
| `--login-cli-args` / `LOGIN_CLI_ARGS` | (none; full scopes) | Comma-separated arguments for that program; set `setup-token` to make the narrow `user:inference` mode the deployment default |
| `--login-session-ttl-secs` / `LOGIN_SESSION_TTL_SECS` | `900` | How long a pending login waits for its code before expiring |
| `--login-max-sessions` / `LOGIN_MAX_SESSIONS` | `4` | Maximum simultaneously pending logins; beyond it, `429` |
| `--experimental-compatibility` / `EXPERIMENTAL_COMPATIBILITY` | off | XML history, model spoofing and other community-proxy behaviours |
| `--admin-key` / `TOKEN_ADMIN_KEY` | — | Flat bootstrap Bearer key accepted by `/api/management/*` alongside admin-scoped tokens |
| `--allow-anonymous-admin` / `ALLOW_ANONYMOUS_ADMIN` | off | Opt back into unauthenticated management access (**not recommended**) |
| `--admin-port` / `ADMIN_PORT` | — (disabled) | Port for the admin UI listener; no port, no admin surface |
| `--admin-host` / `ADMIN_HOST` | `127.0.0.1` | Address the admin UI listener binds, independent of the proxy |
| `--admin-claim-ttl-secs` / `ADMIN_CLAIM_TTL_SECS` | `120` | Lifetime of an unconfirmed admin bootstrap candidate |
| `--mpp-enable` / `MPP_ENABLE` | off | Return MPP `402 Payment Required` challenges on OpenAI endpoints |
| `--mpp-amount` / `MPP_AMOUNT` | `0.00` | Per-request MPP charge amount |
| `--mpp-currency` / `MPP_CURRENCY` | `USD` | Currency or asset for MPP charges |
| `--mpp-recipient` / `MPP_RECIPIENT` | — | Recipient wallet, merchant account, or payment address |
| `--mpp-method` / `MPP_METHOD` | — | Optional MPP payment method identifier |

### CLI subcommands

The command is `router`. Installing also puts `link-assistant-router` on `PATH`,
the name used before v0.92.0, so existing scripts and deployment units keep
working; the two are the same program and either may be used.

```bash
# Default: starts the HTTP server (same as `serve`).
router

# Issue / list / revoke / show tokens. These act on the router this machine is
# pointed at: local by default, or a selected deployment over its admin API.
# `--local` acts here, `--server <URL>` names one.
router tokens issue --ttl-hours 168 --label alice
# ...optionally cap how many upstream requests the token may make:
router tokens issue --ttl-hours 168 --label alice --max-requests 500
# ...cap actual input + output tokens and bursts as well:
router tokens issue --label alice --max-tokens 100000 --rate-limit-per-minute 10
router tokens list
router tokens list --json
router tokens revoke <id>
router tokens expire <id>
router tokens rotate <id> --ttl-hours 168
router tokens show <id>
# After a rollback or data-root switch, bring back records this store lacks
# (additive; --dry-run, --id, --replace). See docs/token-recovery.md:
router tokens import --local --from /srv/previous-router

# Inspect configured accounts:
router accounts list
# Take one out of rotation, and put it back (issue #677):
router accounts pause account-1 --reason maintenance --until 6h
router accounts resume account-1

# Manage OpenAI-compatible upstream providers:
router providers add --name litellm --base-url http://litellm:4000/v1 --model claude-sonnet
# ...the vendor key never has to travel through argv:
pass show litellm/key | router providers add --name litellm --base-url http://litellm:4000/v1 --api-key-stdin
router providers import providers.lenv
router providers list

# Point a local agentic CLI at this router permanently:
router configure claude
router configure --all
router configure --undo claude

# Inspect and manage what is configured (read-only commands need no secret):
router clients list
router clients show codex
router clients doctor codex
router clients remove codex

# Keep a verified local copy before repairs; restore merges sessions by default:
router clients backup create claude --profile both
router clients backup restore BACKUP_ID --dry-run
router clients reset claude --profile router --dry-run
router clients update claude --dry-run

# Show subscription limits visible to one signed client token. The environment
# token takes precedence over a saved server token.
LINK_ASSISTANT_TOKEN=<client-token> router usage
LINK_ASSISTANT_TOKEN=<client-token> router usage anthropic
LINK_ASSISTANT_TOKEN=<client-token> router usage openai --json
LINK_ASSISTANT_TOKEN=<client-token> router usage z-ai
LINK_ASSISTANT_TOKEN=<client-token> router usage lefine --json
LINK_ASSISTANT_TOKEN=<client-token> router usage gemini --json
LINK_ASSISTANT_TOKEN=<client-token> router usage qwen --json

# A selected server may retain its administrative credential. No extra token
# is needed: the Router returns its redacted all-configured/pool view.
router server use https://router.example --token-stdin
router usage --json
router usage anthropic

# Print resolved configuration + credential / store probes. Reports on the
# machine it runs on, so with another router selected it says so and names it.
router doctor --local
```

See [local client profile lifecycle](../../docs/client-lifecycle.md) for backup
locations, recovery steps, profile coverage, and maintenance limitations.

### Logging

Router opens a persistent operational log before server discovery, credential
refresh or client preflight. The location is `<data-dir>/logs/operational.log`:
`--data-dir` takes precedence over `DATA_DIR`; the default data directory is
`$HOME/.link-assistant-router`. `with-router` uses the same location and accepts
`--data-dir` too. Startup/version, selected endpoints, launcher/model decisions,
request statuses, safe upstream error classes, signals, child termination and
process exit remain available after the terminal closes or the process exits.

The active file is capped at 2 MiB and rotates into `operational.log.1` through
`operational.log.4` (newest first), keeping at most 10 MiB of operational records.
Processes sharing a data directory serialize appends and rotation. Writes are
synchronous, with no background queue to lose the last exit record. Unix log
directories use `0700`; logs and the rotation lock use `0600`. Known credentials
and URL credentials/query values are redacted before writing. HTTP failures
record status and a stable class rather than raw upstream error bodies.

```bash
# Inspect the default log; use your --data-dir / DATA_DIR override if set.
tail -n 100 "$HOME/.link-assistant-router/logs/operational.log"
tail -f "$HOME/.link-assistant-router/logs/operational.log"

# Explicitly mirror Router diagnostics to stderr while retaining file logs.
router --verbose serve
router --verbose with claude
with-router --verbose claude

# Increase file tracing without adding terminal output.
RUST_LOG=trace router serve
```

Console tracing and server/launcher diagnostics are quiet by default. Client
stdin/stdout/stderr remain inherited, including the interactive TUI. Requested
command results, help/version and explicit `--json` output retain their output
contracts. Errors from explicit configuration and management commands also
persist in the log while retaining their requested console/result channels.
Host `state/host.log`, service journals and Docker output still
capture command output, while operational records use this shared file sink;
normal diagnostics are not duplicated into those external captures. If Router
cannot open its operational log, it fails before discovery/preflight. Ordinary
Claude launches record that failure in the launcher log and stay silent;
`--verbose` and other explicit commands display the logging failure on stderr.

`RUST_LOG` controls tracing levels, overriding the default `info` level or the
`debug` fallback from `--verbose`. Process lifecycle and launcher diagnostics
are recorded independently of this filter. A supervising launcher records its
child's exit status or Unix signal, including a forced kill after the five-second
shutdown grace period. A process killed with SIGKILL cannot record its own exit;
its supervisor records termination when it remains running to observe it.

Every HTTP request also writes a structured exchange to
`$DATA_DIR/requests/<token-hash>/requests.lino` by default. Client and upstream
phases share an `x-request-id`/`correlation_id` and carry the token hash, id,
and label. Missing or invalid credentials use the explicit `unauthenticated`
directory. Credentials longer than the safety threshold retain three leading
and trailing characters with a fixed `*` mask; shorter values are replaced
with `[REDACTED]`. The same helper handles headers, URI query parameters, and
JSON bodies, and no complete credential is logged. Request bodies larger than
10 MiB continue to the handler but are omitted from the log. Directories and
files use owner-only permissions on Unix. `REQUEST_LOG_MAX_BYTES` applies to
each token independently, so one caller cannot evict another's history — which
also means the store's total is that bound times the number of tokens that have
recorded traffic. `REQUEST_LOG_MAX_TOTAL_BYTES` bounds the store as a whole,
removing the least recently written token directories first, so a deployment
that has issued many short-lived tokens cannot grow past what the operator
budgeted for the partition.

WebSocket traffic is not part of those request files. To audit remote Codex
sessions, set `WEBSOCKET_RECORD=true`: every relayed Responses WebSocket,
Codex Remote Control (`/wham/remote/control/...`) and native WebSocket session
is then written to its own `<WEBSOCKET_RECORD_DIR>/<timestamp>-<id>.lino` file
with owner-only permissions. A `session` line holds the surface, redacted path
and headers, and the active limits. Each relayed frame becomes a `message`
line with its direction (`client_to_upstream` or `upstream_to_client`), kind,
size, event type and content. Text content goes through the same redaction as
request logs, including `la_rc_` Remote Control continuation tokens, before it
is truncated to `WEBSOCKET_RECORD_MAX_MESSAGE_BYTES`. Ping and pong payloads
and close reasons are never stored; only their kind, size and close code are.
A final `end` line states `outcome: complete` when the session closed with no
response pending, or `outcome: incomplete` with the `reason` (for example
`upstream_disconnected` or `client_disconnected`) and the number of
`pending_responses` when a disconnect came before the final frame. Recording
never blocks or fails a relay: when the session or total budget is spent,
frames are counted as omitted or the session is not recorded.

Consumed local error responses are recorded as `client_response_body` too,
including authentication, permission, and automatic-routing denials. Such
exchanges have client phases only; upstream phases appear when an upstream is
contacted. Body records follow consumption, so an abandoned response may have
only headers or a partial body. The same credential, metadata, and safety
identifier redaction applies to local responses. These diagnostic bodies stay
in the request files.

Automatic routing returns HTTP 503 / `account_unavailable` when a known
subscription model has no usable provider credential. A rejected credential
requires the operator to re-authenticate the provider account; replacing the
credential clears old rejection evidence under the existing refresh rules. The
requested model stays unchanged, and a healthy account in an allowed pool can
serve it only if that account's live catalog contains the same model. Unknown
models retain HTTP 404 / `not_found_error`, and invalid Router client tokens
retain HTTP 401 / `authentication_error`.
