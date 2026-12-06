### Fixed
- Allow releases without remote macOS QA secrets. Every release still checks the shipped arm64 binaries and runs the client lifecycle against a local fixture. If all five QA secrets are set, the remote lifecycle must also pass.
