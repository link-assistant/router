# Install and test Router on Windows

[All systems](README.md) · [Key storage](secrets.md)

## Prepare the build tools

Install Visual Studio Build Tools with **Desktop development with C++** and the Windows SDK. Install the MSVC toolchain from [rustup](https://rustup.rs/) and reopen PowerShell.

Check `rustc --version` against the [minimum Rust version](../../rust/Cargo.toml) (1.100 or newer for this source tree).

## Install and start in terminal 1

```powershell
cargo install link-assistant-router
$env:Path = "$HOME\.cargo\bin;$env:Path"
router --version
router serve
```

Add `%USERPROFILE%\.cargo\bin` to your user Path if needed. Keep the server running and save the first admin token privately. For loopback only use `router serve --host 127.0.0.1`.

## Test in terminal 2

```powershell
Invoke-RestMethod http://127.0.0.1:8080/api/health
```

Expect HTTP 200 and the text `ok`. Stop the server with Ctrl+C, restart with `router serve` in the same directory and repeat the check. If the port is busy, choose `router serve --port 8081` and change the test URL accordingly. For that port, set `$env:ROUTER_PORT = "8081"` in terminal 2 before launching the client.

## Launch Claude Code

Install Claude Code 2.1.255 or newer and sign in with `claude` before starting Router. Then run

```powershell
router with claude
```

Expect a Router-managed Claude session. Check `router server status` for an earlier server selection or see [Claude troubleshooting](../use-cases/cli-claude-code.md).
