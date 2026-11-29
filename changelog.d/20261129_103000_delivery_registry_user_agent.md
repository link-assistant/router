---
bump: patch
---

### Fixed

- Identify the hourly delivery probe to every registry: crates.io answers `403` to `curl` without a User-Agent, so every complete release was reported as `partial-publication` and the delivery alarm could never go green (issue #823).
- Report the failing command's own stderr and exit code in the delivery log instead of "inspect saved delivery logs".
