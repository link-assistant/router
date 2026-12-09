# Sharing subscription credentials with vendor clients (issue #874)

The router can serve a vendor subscription from the same credential file a
stock vendor client uses, for example a `CODEX_HOME/auth.json` that a local
`codex` also reads. The file holds a **rotating** refresh token. Each refresh
spends the current link and returns the next one. If two parties spend the
same link, the vendor answers `invalid_grant` to the loser. If one party
overwrites the other's rotation, the overwritten party keeps a link that is no
longer on disk.

This document gives the operator two controls and describes the file contract
the router follows with stock clients.

## Turning subscription tracking off: `DISABLED_SUBSCRIPTIONS`

```bash
# API-key-only deployment that must never touch a Codex login on this host
DISABLED_SUBSCRIPTIONS=codex link-assistant-router
# Several vendors, or every vendor
DISABLED_SUBSCRIPTIONS=codex,claude link-assistant-router
link-assistant-router --disabled-subscriptions all
```

Accepted values:

- vendor names and the aliases that `UPSTREAM_PROVIDER` accepts (`claude`,
  `codex`, `gemini`, `qwen`, ...)
- `all`, which selects every vendor
- `none` or an empty value, which keeps the historical default

An unknown name is a startup error, so a typo such as `codx` cannot leave
Codex tracked.

A disabled vendor is never discovered, read, refreshed, tracked or
reselected:

- the vendor gets no credential reader and no account pool
- state persisted by an earlier subscription deployment is no longer reached:
  the catalog, refresh-recovery records, rejection evidence and account
  bindings are only consulted through a registered reader or pool account
- that state is not deleted, so re-enabling the vendor restores the earlier
  behavior

A configuration that pins `UPSTREAM_PROVIDER` to a disabled vendor whose
upstream only accepts subscription credentials is refused at startup. The
Anthropic upstream is the exception: it stays valid with Claude disabled
because it also forwards caller API keys.

## One refresher: `VENDOR_REFRESHED_SUBSCRIPTIONS`

```bash
# The stock codex client refreshes; the router only follows the file
VENDOR_REFRESHED_SUBSCRIPTIONS=codex link-assistant-router
# Optionally let the router ask that client to refresh on its behalf
VENDOR_REFRESHED_SUBSCRIPTIONS=codex CODEX_CLI_BIN=/usr/local/bin/codex link-assistant-router
```

For a listed vendor the router still reads the credential and serves from it,
but it never spends the refresh token and never writes the file:

- With `--codex-cli-bin` or `--claude-cli-bin` configured, a refresh the router
  needs is delegated to that client. The router adopts the credential the
  client commits, and the recovery is reported as "the router does not spend
  this refresh token; the vendor client refreshed the credential and it was
  adopted". This runs the client's recovery probe, which bills a minimal
  request, as described in the README's recovery ladder.
- Without a configured client, the router keeps serving the current access
  token. When the token expires, it reports a retryable refresh error naming
  `VENDOR_REFRESHED_SUBSCRIPTIONS` and picks up the vendor client's next
  rotation from disk.

This is the recommended setting whenever a stock client and the router share
one credential file. It is the only setting that rules out a double spend; see
the limits below.

## The shared-file contract the router follows

Every router write of a rotated credential follows these rules, whatever the
switches above say.

1. **It follows the vendor client's locks.** A Codex credential is committed
   under the same locks stock Codex (0.174) takes, in the same order:
   1. `CODEX_HOME/auth.lock`, held while the commit runs. Codex waits for
      it without a bound. The router gives up after 30 seconds and reports a
      retryable storage failure instead of hanging a request.
   2. `auth.json.lock` beside the resolved credential file, polled every
      10 ms with the same 5 second bound Codex uses.

   The router's own sidecar locks (`auth.json.router-refresh.lock` and
   `auth.json.router-transaction.lock`) still serialise router processes with
   each other. Codex never takes them. The router takes them before the Codex
   locks, so every router acquires all of these locks in the same order.
2. **It writes by compare-and-swap.** A rotation lands only while the file
   still holds the link the exchange started from. Codex's own
   `persist_tokens` uses the same check. If another client committed a
   different link in the meantime, that link is kept and adopted, and the
   router's freshly minted pair is dropped. The recovery is reported as
   "another client committed a newer credential during the exchange; it was
   adopted instead of being overwritten". Retrying a commit that already
   landed is idempotent.
3. **It preserves symlinks.** When `auth.json` is a symlink (several homes
   sharing one login), the file the link resolves to is replaced, and the
   commit lock sits beside it, exactly as Codex resolves it. The link itself
   stays a link.
4. **It preserves unknown fields.** Only the token fields are merged. Fields
   the router does not model, such as `id_token`, `auth_mode` and
   `last_refresh`, are kept as the client wrote them.
5. **It applies the same rules to recovery replays.** A rotation parked in the
   `DATA_DIR` recovery sidecar (read-only credential mounts) is replayed with
   the same compare-and-swap, so a later vendor rotation wins over the
   replay.

## Limits

File locks order commits, not network exchanges. Stock Codex does not hold
its locks while it talks to the token endpoint, so it cannot announce that it
is about to spend a link. If the router and Codex both decide to refresh the
same link at the same moment, both exchanges reach the vendor:

- **The router wins.** The router commits its rotation. Codex's
  compare-and-swap then refuses to overwrite it, and Codex follows the file.
- **Codex wins.** The router's compare-and-swap keeps Codex's rotation and
  adopts it, as described above.
- **The vendor rejects the second exchange of the same link.** The loser gets
  `invalid_grant`. The router re-reads the file and adopts the newer link
  rather than reporting revocation, as in rungs 2 and 3 of the recovery
  ladder. Some vendors revoke the whole token family on reuse, and then a new
  login is required.

The contract therefore guarantees that no committed rotation is lost or
overwritten. It cannot guarantee that two independent refreshers never
double-spend. Set `VENDOR_REFRESHED_SUBSCRIPTIONS` for any vendor whose stock
client shares the file, so that exactly one party refreshes.

## Tests

- `rust/src/subscription_switch_tests.rs` covers API-key-only mode after prior
  subscription use. A data directory and Codex home seeded by an earlier
  subscription deployment stay untouched and unused once Codex is disabled.
- `rust/src/subscription/shared_auth_tests.rs` covers the following, with a
  thread playing stock Codex:
  - the client holds `auth.lock` and the resolved `auth.json.lock` while it
    rotates a symlinked file, and the router waits and keeps that rotation
  - two clients contend on one rotating file, and exactly one rotation lands
  - a vendor-refreshed reader follows the file but never spends the chain
- `rust/src/refresh_shared_auth_tests.rs` covers the recovery ladder against a
  vendor client that commits during the router's exchange, and against a
  vendor-refreshed credential with and without a configured client.
