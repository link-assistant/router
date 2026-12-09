---
bump: minor
---

### Added
- `DISABLED_SUBSCRIPTIONS` / `--disabled-subscriptions` turns vendor subscription discovery and tracking off (for example `codex` or `all`). A disabled vendor gets no reader and no pool, so catalog, recovery and rejection state persisted by an earlier subscription deployment stays inert (#874).
- `VENDOR_REFRESHED_SUBSCRIPTIONS` / `--vendor-refreshed-subscriptions` makes a vendor's own client the only refresher of a shared credential file. The router follows its rotations, never spends the refresh token, and delegates a needed refresh to `--codex-cli-bin` / `--claude-cli-bin` when one is configured (#874).

### Fixed
- Rotated Codex credentials are committed under stock Codex's `auth.lock` and `auth.json.lock`, by compare-and-swap against the link the exchange started from, and through symlinks to the resolved file. A rotation a stock client commits concurrently is adopted instead of overwritten (#874).
