---
bump: patch
---

### Fixed
- Verify newly staged and promoted GitHub releases by exact tag so a delayed release listing cannot abort a valid release.
- Keep newer release tags in consumer channel selection during publication and stop automatic release decisions when registry state is unknown.
- Check both public container registries and exact public package identities during scheduled release verification.
- Cancel superseded pull request checks while retaining queued main and release runs.
