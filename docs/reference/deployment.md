## Docker Deployment

On the current machine, `router deploy` creates a stable loopback relay in front
of versioned backends. Updates verify a candidate, atomically switch new
connections, and drain established streams from the old backend. It inventories
live wrapper leases, stale pinned credentials, and unsafe pre-policy records
before mutation; interruption requires the explicit local-only
`--force-update` flag. The backend is isolated from the host's Claude Code
login unless `--claude-credentials share` mounts it in place. For a login kept
in the macOS Keychain, `--mode host` moves the deployment to this Router on the
host with the same data, secret, and endpoint; see the
[local deployment guide](../../docs/use-cases/local-deploy.md) for status output,
rollback recovery, durable state, and legacy migration.

For a server already running Docker, `router deploy --server user@host`
performs a candidate-first, connection-draining remote deployment over strict
OpenSSH. It copies credentials only from that target, verifies client catalogs,
token scope and configured-provider inference before and after the atomic
cutover, and records signed rollback/provenance state. See the
[remote deployment guide](../../docs/use-cases/remote-deploy.md) for prerequisites,
public inference-only TLS, status/down behavior, and distinct transport/lease
exit codes.

Both accept a declarative `--config router-deploy.toml` (flags override its
keys). It sets the instance name, runtime variables passed by name
(`--env NAME[=env:VAR|file:PATH]`, fingerprinted so a changed value
reconciles), SSH port, identity, pinned `known_hosts`, keepalive and an overall
`--deadline` (exit status `12`), and limits for the deploy-issued token. On a
remote target, `--provider-key NAME=SOURCE` validates a key in the candidate
before cutover. With `--provider-key-mode keep|if-absent|replace` it can also
install the key. `--verification-profile` sets the clients, providers and exact
models the candidate must prove first. `--json` reports fingerprints, validation
results, and per-step and per-subprocess timings. It never reports values.

`--seed-credential anthropic|codex` (repeatable, or `seed_credentials` in
`[deploy]`) gives a first remote deployment this machine's Claude or Codex
login. The refresh chain is moved, not copied: the local file is marked handed
over (this machine's Router stops refreshing it) before the document travels
over the SSH session's stdin. The target installs it only when it has no login
of its own and records a receipt, so re-running is a no-op and recovers a lost
response. Seeding the same chain to a second server is refused. `--json`
reports each provider's fingerprint, target action and local state.

### Build the image

```bash
docker build -t link-assistant/router .
```

### Run the container

```bash
docker run -d \
  -p 8080:8080 \
  -e TOKEN_SECRET="$(openssl rand -hex 32)" \
  -v /path/to/claude-code-home:/data/claude:ro \
  link-assistant/router
```

The Dockerfile sets `CLAUDE_CODE_HOME=/data/claude` by default, so mount your Claude Code session directory to `/data/claude`.

### Credential lifecycle in a container

The single image intentionally contains no vendor CLI. It performs Claude OAuth and refresh in-process:

| Operation | Needs the Claude CLI in the image? | Mount mode |
| --- | --- | --- |
| Serve requests with a valid access token | No | `:ro` |
| Renew an **expired** access token | No — the router exchanges the `refreshToken` itself | `:ro` when `DATA_DIR` is writable (see below) |
| **First-time login** (no credential file yet) | No — native OAuth | writable |
| `POST /api/management/login` (remote login over HTTP) | No — native OAuth | writable |

The router exchanges the `refreshToken` stored in the mounted credential file against Anthropic's token endpoint and serves from the result, so serving continues across expiry. The same mechanism covers Codex, Gemini, and Qwen.

One case needs a durable writable destination. Vendors **rotate** refresh tokens: the refresh response often carries a replacement and spends the old one. When that happens the router writes the new token back to the credential file — on every refresh path, not only the catalog poll — so a restart does not replay a spent token. On a `:ro` credential mount, the router atomically writes an owner-only recovery sidecar below writable `DATA_DIR` and reconciles it into the vendor file later. If neither destination can accept the rotation, the refresh fails closed and the new access token is not served. Mount the credential directory writable to avoid relying on the recovery sidecar.

Two things still require a real login: a directory with no credential file at all, and a `refreshToken` that has itself been revoked or expired.

#### When a refresh is rejected

Rotation makes the credential file shared mutable state: the vendor CLI, a second router, and this process each hold a link in one chain, and only the newest link is redeemable. Redeeming an older one answers `invalid_grant`, which looks exactly like revocation but is not. Rather than concluding "revoked" from that answer, the router climbs a ladder (issue #239):

1. **Refresh before expiry.** A token within five minutes of expiring is renewed before it is used, so the rejected-token path is entered far less often.
2. **Re-read the credential.** The whole read → refresh → write cycle is held under an advisory lock on a sidecar lock file, and the file is rewritten atomically, so two holders serialise instead of racing and an interrupted write leaves the previous credential intact.
3. **Retry once with a newer link.** If the store has moved forward while the exchange was in flight, the router adopts what is on disk and retries once — the common case stops being a mandatory re-login.
4. **Ask the vendor client.** Only when that provider's binary is configured — `--claude-cli-bin` for Claude, `--codex-cli-bin` for Codex: the vendor's own client is run once, and if it rotates the chain the router adopts the credential it wrote. The invocation, the client's own (self-redacting) debug log, and the exchange the router itself sent — header names with values, body field *names* without them — are journalled, so the undocumented protocol can be reproduced from the log alone. Token values are never logged.

   **This rung bills inference.** The probe is a real request to the vendor — one word to the smallest model (`claude -p ok --model claude-haiku-4-5`, `codex exec ok`) — because that is what forces a refresh. A status command does not: with an expired credential, `claude auth status` can report `loggedIn: true` and leave the credential untouched, while the model probe takes the refresh path (issue #275). Override the command with `ROUTER_VENDOR_REFRESH_ARGS_CLAUDE` / `ROUTER_VENDOR_REFRESH_ARGS_CODEX` if a future client version offers something cheaper that still rotates the chain — and measure it the same way before trusting it. Leaving the binary unset keeps the rung inert and costs nothing.
5. **Report precisely.** Only then is the subscription reported as rejected, and operator logs distinguish a revoked credential from a lost rotation race and give the re-authentication command. Public health, model, and routing responses use fixed provider-only summaries; they never expose credential paths, account identities, or upstream response bodies.

A credential file shared with a stock vendor client follows that client's own commit protocol (issue #874). Codex rotations are committed under Codex's `auth.lock` and `auth.json.lock`. They are written by compare-and-swap, so a rotation another client committed during the exchange is adopted rather than overwritten, and they replace the file a symlinked `auth.json` points at rather than the link itself. File locks cannot stop two clients spending the same link at the same moment. Name the vendor in `VENDOR_REFRESHED_SUBSCRIPTIONS` to make its client the only refresher, or in `DISABLED_SUBSCRIPTIONS` to stop tracking that subscription altogether. See [docs/shared-auth.md](../../docs/shared-auth.md).

### Logging in from inside a container

The regular image can authorize itself without a preinstalled Claude CLI:

```bash
# Log in once into a named volume (interactive, needs a writable mount)
docker run -it --rm \
  -v claude-home:/data/claude \
  ghcr.io/link-assistant/router:latest auth claude

# Then run the router against that volume
docker run -d \
  -p 8080:8080 \
  -e TOKEN_SECRET="$(openssl rand -hex 32)" \
  -v claude-home:/data/claude \
  ghcr.io/link-assistant/router:latest
```

If native OAuth fails, `auth claude` downloads the current Claude Code package
through bun into a temporary cache, completes the compatibility flow, and
removes that cache. Force this path with `auth claude --flow cli`.

The release pipeline verifies that `ghcr.io/link-assistant/router` is publicly
pullable without credentials. On the first package publication, the publishing
job fails closed if GitHub created the package as private. An organization owner
must open the package settings, change its visibility to **Public**, and rerun
the failed job. GitHub does not currently provide a package-visibility API, so
this one-time bootstrap cannot be automated safely.

### Docker Compose example

```yaml
version: "3.8"
services:
  router:
    build: .
    ports:
      - "8080:8080"
    environment:
      TOKEN_SECRET: ${TOKEN_SECRET}
      ROUTER_PORT: "8080"
    volumes:
      # `:ro` is supported while DATA_DIR stays writable for recovery sidecars.
      # Drop `:ro` when authorizing from the container or to reconcile directly.
      - ${HOME}/.claude:/data/claude:ro
    restart: unless-stopped
```

### VPS Deployment

To deploy on a VPS (e.g., Ubuntu):

```bash
# 1. Install Rust
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
source ~/.cargo/env

# 2. Clone and build
git clone https://github.com/link-assistant/router.git
cd router
cargo build --release

# 3. Set up Claude Code credentials on the VPS
# (log in with Claude Code to create session files)
claude

# 4. Create a systemd service (optional, for auto-start)
sudo tee /etc/systemd/system/link-assistant-router.service > /dev/null <<EOF
[Unit]
Description=Link.Assistant.Router
After=network.target

[Service]
Type=simple
User=$USER
Environment=TOKEN_SECRET=$(openssl rand -hex 32)
Environment=ROUTER_PORT=8080
Environment=CLAUDE_CODE_HOME=/home/$USER/.claude
ExecStart=/home/$USER/router/target/release/link-assistant-router
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable link-assistant-router
sudo systemctl start link-assistant-router

# 5. Check status
sudo systemctl status link-assistant-router
journalctl -u link-assistant-router -f
```

### Supervising a host deployment

`router deploy --mode host --install-service` writes a systemd user unit
(`~/.config/systemd/user`) or a launchd agent (`~/Library/LaunchAgents`) that
restarts the same binary on the same data directory and port at login and
after a crash. The signing secret goes to a `0600` file under the deployment's
state directory and reaches Router through `TOKEN_SECRET_FILE`, so it is never
in the unit or in argv. The unit is enabled, not started: the process the
deploy just started keeps serving. `--uninstall-service` removes the unit and
the secret file. A systemd user unit starts at boot only with
`loginctl enable-linger $USER`.

Every local or host deploy records its root in
`~/.link-assistant-router/deployments.json` (paths, modes and ports only), and
`router doctor --local` inspects each registered root, including deployments
started with `--root DIR`.

### Resilient reverse SSH tunnel

The companion [`docker/tunnel/Dockerfile`](../../docker/tunnel/Dockerfile) runs
`autossh` as a non-root user and republishes the router on a far-side host. It
fails fast with a diagnostic naming any missing required variable and uses SSH
keepalives plus `ExitOnForwardFailure`, allowing the container restart policy
and `autossh` to recover a dropped connection.

```bash
docker build -f docker/tunnel/Dockerfile -t link-assistant-router-tunnel .
docker run --restart unless-stopped \
  --network router-network \
  -e TUNNEL_SSH_HOST=far.example \
  -e TUNNEL_SSH_USER=router \
  -e TUNNEL_REMOTE_PORT=18080 \
  -e TUNNEL_SSH_KEY=/run/secrets/ssh-key \
  -e TUNNEL_KNOWN_HOSTS=/run/secrets/known-hosts \
  -v /path/to/tunnel-key:/run/secrets/ssh-key:ro \
  -v /path/to/pinned-known-hosts:/run/secrets/known-hosts:ro \
  link-assistant-router-tunnel
```

The remote bind defaults to loopback. Set `TUNNEL_REMOTE_BIND` only when the
far-side SSH server is deliberately configured to expose remote forwards.
Host verification is strict and fail-closed: `TUNNEL_KNOWN_HOSTS` must point to
a readable, non-empty file containing the pinned far-side host key.
The container refuses to run as root. A bind-mounted key with a group- or
world-readable mode is copied to a private `0600` file first, so the host
file's mode does not need to change. `TUNNEL_MODE=forward` with
`TUNNEL_LOCAL_PORT` (and optional `TUNNEL_TARGET_HOST`/`TUNNEL_TARGET_PORT`)
reverses the direction: a `127.0.0.1`-only `-L` forward to a remote Router.

### Reaching a remote Router through a forward tunnel

`router tunnel up --server user@host --ssh-known-hosts FILE` opens an SSH
local forward bound to `127.0.0.1` only (default port 8080 on both sides),
checks `/api/health` and, with a client token in
`LINK_ASSISTANT_ROUTER_TOKEN`, an authorized `/v1/models` through it.
`router tunnel status` and `router tunnel down` report and stop it. The host
key is pinned (`StrictHostKeyChecking=yes`, never `accept-new`). `--via ssh`
(default) runs `ssh -L` under a reconnecting supervisor; `--via docker`
(requires `--ssh-identity`) runs the tunnel companion below with
`TUNNEL_MODE=forward` on the host network. The token is sent as a header,
never in argv.


### Akash and Kubernetes

Ready-to-edit deployment templates are included for hosted environments:

- [Akash SDL](../../deploy/akash/deploy.yaml)
- [Kubernetes manifests](../../deploy/k8s/router.yaml)

Replace placeholder secrets, set `ACTIVITYPUB_ACTOR_BASE_URL` to the public
router URL, and mount or provision Claude Code credentials at
`CLAUDE_CODE_HOME` before exposing the service.

## ForgeFed Integration

The router exposes ActivityPub/ForgeFed endpoints for service discovery and
problem-source federation. See [docs/forgefed.md](../../docs/forgefed.md) for the
actor document, inbox, follow activity, and deployment verification steps.
