---
bump: patch
---

### Added

- Scheduled delivery, release verification and fuzz checks now track failures and recovery in GitHub issues.
- Added maintained documentation link checks, CodeQL, dependency review, a weekly Cargo audit and Rust dependency license and source policies.
- Added a dedicated workflow policy check and private security reporting guidance.

### Fixed

- Delivery logs now identify each failed registry lookup and retain the curl diagnostic.
- Main verification runs retain a result for each push, even when several pushes arrive close together.
