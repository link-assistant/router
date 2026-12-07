---
bump: patch
---

### Fixed
- Verify newly staged and promoted GitHub releases by exact tag so a delayed release listing cannot abort a valid release.
- Keep newer release tags in consumer channel selection during publication and stop automatic release decisions when registry state is unknown.
- Check both public container registries and exact public package identities during scheduled release verification.
- Cancel superseded checks by pull request number and keep them separate from queued main and release runs.

### Security
- Update `serde_json` to 1.0.157 for RUSTSEC-2026-0649 and RUSTSEC-2026-0650.
