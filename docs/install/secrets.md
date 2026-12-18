# Signing keys for a manual installation

Run `router serve` as your normal user. On first start Router generates 32
cryptographically random bytes, writes 64 hexadecimal characters to a private
file, and reuses them across working directories. Local token and provider
commands can read this key. Keep the same data directory to retain token records.

| System | Default key file |
| --- | --- |
| Linux, macOS, WSL | `$HOME/.config/link-assistant-router/secret` |
| Windows without HOME | `%USERPROFILE%\.config\link-assistant-router\secret` |
| Absolute XDG_CONFIG_HOME set | `$XDG_CONFIG_HOME/link-assistant-router/secret` |

On Unix, new directories use mode 700 and the key uses 600. On Windows,
use a private user profile with restricted inherited permissions. Back up
the key securely. Never share it with clients or commit it to source control.
Router refuses damaged default keys, symbolic links at the application
directory or key, and exposed Unix key files. Restore the original key or
correct its ownership and permissions before retrying.

## Generate or rotate

```sh
router secret generate
```

This prepares the default file without starting the server or printing its
contents. Repeating the command keeps the current key.

**Rotation invalidates every token and makes encrypted provider keys unreadable.**
Stop all processes using the key, back up the original key and data, and make
sure you have the original provider credentials. Then run

```sh
router secret regenerate --yes
router serve
```

Re-enter provider keys, [recover administrative access](../reference/tokens.md#admin-access)
and issue new client tokens. If rotation was accidental, stop Router and
restore the matching key and data backup. Deleting the file also causes
the next start to generate a different key.

## Existing deployments and older releases

Keep using the original `TOKEN_SECRET` or `TOKEN_SECRET_FILE` for a deployment
with issued tokens or encrypted providers. A direct value from the CLI or
environment wins over the explicit file, which wins over the default. A missing
or empty explicit file is an error. For a service, configure an absolute file
path once in its environment, for example

```sh
export TOKEN_SECRET_FILE="$HOME/.config/link-assistant-router/secret"
router serve
```

The Artix recipe with `openssl rand -hex 32` and `chmod 600` produces a
compatible file. Do not run that recipe over an existing key. Set different
explicit files for independent deployments running under one account.

## Local launcher credential

On a fresh manual HTTP server, save the first administrator token privately.
Router also keeps it in `local-admin-<port>` next to the key for `router with`.
Treat that file like a password. The launcher checks for a live file lock
held by the local server. On restart Router checks the saved token against
the active store before holding the lock again. Only the discovered loopback
origin with the same management address qualifies. A selected remote server,
explicit credential, split listener, TLS deployment or external admin key
requires its own [client configuration](../use-cases/with-router.md#selecting-a-server-and-token).
The wrapped client receives a separate run token.

To disable reuse, stop Router, remove the local administrator file and revoke
the token. If local discovery fails, inspect `router server status`. Select the
correct server once with `router server use http://127.0.0.1:8080 --token-stdin`
using a secure input stream. Use `router serve --verbose` for startup diagnostics.
