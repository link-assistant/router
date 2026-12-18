# Install Router by hand

Choose the system where Router will run. Each guide includes prerequisites,
Cargo installation, a local test, and a restart check.

| System | Installation and test |
| --- | --- |
| Linux | [Artix](artix.md) · [Arch](arch.md) · [Ubuntu](ubuntu.md) · [Debian](debian.md) |
| Linux | [Fedora](fedora.md) · [RHEL and compatible distributions](rhel.md) · [openSUSE](opensuse.md) · [Alpine](alpine.md) |
| Apple | [macOS](macos.md) |
| Microsoft | [Windows](windows.md) · [Ubuntu on WSL](wsl.md) |

Use Cargo as your own user. It installs the `router`, `link-assistant-router`
and `with-router` commands. Run `cargo install link-assistant-router` again
to upgrade. Keep your existing signing key and data directory across upgrades.
For a release without automatic key creation, follow the
[existing deployment instructions](secrets.md).

[Prebuilt binaries, Nix and source builds](../reference/installation.md) ·
[Docker and system services](../reference/deployment.md) ·
[Configuration](../reference/configuration.md) · [Home](../../README.md)
