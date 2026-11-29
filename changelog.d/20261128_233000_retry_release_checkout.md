---
bump: patch
---

### Fixed

- Finalize a registry retry from the release commit it is finishing: the crates.io job checked out `main` and published the current workspace version, so retrying v1.26.0 published v1.26.1 and then waited for a crate that was never uploaded.
