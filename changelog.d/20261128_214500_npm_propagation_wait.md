---
bump: patch
---

### Fixed

- Retry npm exact-version verification for up to a minute after a successful `npm publish`, so the registry's propagation delay is no longer reported as a missing package and the v1.26.0 release can finalize its crates.io step ([#818](https://github.com/link-assistant/router/pull/818)).
