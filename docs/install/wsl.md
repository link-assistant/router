# Install and test Router on Ubuntu on WSL

[All systems](README.md) · [Key storage](secrets.md)

## Prepare the build tools

Run `wsl --install -d Ubuntu` in an elevated PowerShell session if needed. Open Ubuntu and run both terminals inside the same distribution.

```sh
sudo apt update
sudo apt install build-essential pkg-config libssl-dev curl
```

Install [stable Rust with rustup](https://rustup.rs/) if needed. With rustup, run `rustup update stable`.

Check `rustc --version` against the [minimum Rust version](../../rust/Cargo.toml) (1.100 or newer for this source tree).

## Install and start in terminal 1

```sh
cargo install link-assistant-router
export PATH="$HOME/.cargo/bin:$PATH"
router --version
router serve
```

If the command is missing in new terminals, add `export PATH="$HOME/.cargo/bin:$PATH"` to your shell startup file (`~/.bashrc` for Bash). Keep the server running and save the first admin token privately. For loopback only use `router serve --host 127.0.0.1`.

## Test in terminal 2

```sh
curl -fsS http://127.0.0.1:8080/api/health
```

Expect HTTP 200 and the text `ok`. Stop the server with Ctrl+C, restart with `router serve` in the same directory and repeat the check. If the port is busy, choose `router serve --port 8081` and change the test URL accordingly. For that port, set `export ROUTER_PORT=8081` in terminal 2 before launching the client.

## Launch Claude Code

Install Claude Code 2.1.255 or newer and sign in with `claude` before starting Router. Then run

```sh
router with claude
```

Expect a Router-managed Claude session. Check `router server status` for an earlier server selection or see [Claude troubleshooting](../use-cases/cli-claude-code.md).
