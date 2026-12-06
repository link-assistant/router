---
bump: patch
---

### Fixed
- Make releases fail when tagged publication is incomplete and require the exact stable GitHub release and public crates.io version before reporting success.
- Fix pinned Cargo tool installation with macOS system Bash so both macOS release archives can include their SBOMs.
