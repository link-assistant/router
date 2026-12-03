---
bump: patch
---

### Fixed

- Let tagged releases proceed after Docker Hub and GHCR accept uploads for the release image when those registries use different cleanup permissions or upload paths.
- Replace the yanked `pin-project-lite` 0.2.18 pin with 0.2.19 in all affected Rust lockfiles so a new release can pass the dependency audit.
