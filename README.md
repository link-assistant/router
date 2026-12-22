# Link.Assistant.Router

## Overview

Route Claude Code, Codex and other clients through one self-hosted gateway.
Keep vendor credentials on the server and give each task a revocable token
with its own expiry, rate limits and budget. [Subscription rules and architecture](docs/reference/overview.md)

## Quick Start

Install [Rust and the build tools for your OS](docs/install/README.md).
For the Claude example, install Claude Code 2.1.255 or newer and sign in with
`claude` first. The health check works without a vendor login.

**Terminal 1** — install once, then start Router.

```sh
cargo install link-assistant-router
router serve
```

**Terminal 2** — check the server, then launch Claude Code.

```sh
curl -fsS http://127.0.0.1:8080/api/health
router with --local claude
```

Keep the server running. Save the first admin token privately. Router creates
a private signing key and reuses it on restart. The default listener binds
all interfaces. Use `router serve --host 127.0.0.1` for access only from this machine.

For a disposable session, run `router with claude`, `router with agy` or
`router with pi` with the corresponding CLI installed. When no selected,
managed or local Router exists, the launcher starts one for the life of the
client. **Free providers may store prompts and code for training.** Set
`ROUTER_FREE_PROVIDERS=0` to opt out. See the [provider comparison and
discovery policy](docs/use-cases/free-providers.md).

**Installation and tests** · [Artix](docs/install/artix.md) · [Arch](docs/install/arch.md) · [Ubuntu](docs/install/ubuntu.md) · [Debian](docs/install/debian.md) · [Fedora](docs/install/fedora.md) · [RHEL](docs/install/rhel.md) · [openSUSE](docs/install/opensuse.md) · [Alpine](docs/install/alpine.md) · [macOS](docs/install/macos.md) · [Windows](docs/install/windows.md) · [WSL](docs/install/wsl.md)

## Configuration

- [Manage or rotate the signing key](docs/install/secrets.md). Existing deployments should keep their original key.
- [Configure providers, storage, ports and TLS](docs/reference/configuration.md) or inspect `router serve --help`.
- [Choose a server and launch a client](docs/use-cases/with-router.md) · [Claude Code](docs/use-cases/cli-claude-code.md) · [All use cases](docs/use-cases/README.md)
- [Issue and limit tokens](docs/reference/tokens.md) · [API endpoints](docs/reference/api.md) · [Management security](docs/security/management-access.md)
- [Release binaries, source builds and Nix](docs/reference/installation.md) · [Docker and services](docs/reference/deployment.md)

The [GitHub proxy](docs/reference/configuration.md#github-api-credential-proxy) serves REST at
`/api/services/github/api/*`, GraphQL at `/api/services/github/api/graphql`
and Git at `/api/services/github/git/*`.

## Development

[Integration packages](docs/integration/downstream.md) · [Testing](docs/reference/testing.md) · [Contributing](CONTRIBUTING.md) · [License](LICENSE)

[![CI/CD Pipeline](https://github.com/link-assistant/router/actions/workflows/release.yml/badge.svg?branch=main)](https://github.com/link-assistant/router/actions/workflows/release.yml?query=branch%3Amain)
[![crates.io](https://img.shields.io/crates/v/link-assistant-router.svg?label=crates.io)](https://crates.io/crates/link-assistant-router)
[![Docker Hub](https://img.shields.io/docker/v/konard/link-assistant-router?label=docker%20hub)](https://hub.docker.com/r/konard/link-assistant-router)
[![docs.rs](https://img.shields.io/docsrs/link-assistant-router?label=docs.rs)](https://docs.rs/link-assistant-router)
[![Rust Version](https://img.shields.io/badge/dynamic/toml?url=https%3A%2F%2Fraw.githubusercontent.com%2Flink-assistant%2Frouter%2Fmain%2Frust%2FCargo.toml&query=%24.package.rust-version&label=rust&prefix=v&suffix=%2B&color=blue)](https://www.rust-lang.org/)
[![License: Unlicense](https://img.shields.io/badge/license-Unlicense-blue.svg)](http://unlicense.org/)
