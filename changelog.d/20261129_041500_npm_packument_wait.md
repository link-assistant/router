---
bump: patch
---

### Fixed

- Verify a published npm version against the packument as well as the exact-version document and wait up to five minutes: npm serves the two from different caches, so v1.26.2 was rejected as "absent" 60 seconds after a successful publish even though `registry.npmjs.org` already listed it.
