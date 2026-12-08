---
bump: patch
---

### Fixed

- Verify release assets against the versioned GHCR image so the stable release can publish to npm, PyPI, crates.io, and GitHub before Docker Hub mirrors it.
- Mark interrupted prereleases as superseded after a newer stable release passes the core publication checks, without replaying the old tagged workflows.
