---
bump: patch
---

### Fixed

- Publish the stable GitHub release and prioritize crates.io and npm. Attach verified binaries and publish container images as those jobs finish, while keeping their failures visible in CI.
- Supersede older prereleases after core publication succeeds, including when an older release note is already at GitHub's size limit.
- Pass verified GHCR digests directly between release jobs and compare the versioned and latest image indexes when updating the latest channel.
