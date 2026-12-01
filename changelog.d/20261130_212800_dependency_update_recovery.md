### Fixed

- Run the current TypeScript compiler for public declaration and persistent-client checks while retaining the compiler API required by the deadline auditor and source translator.
- Explain when to retry a tagged release and when its dependency audit requires a new release.
- Distinguish Git identifiers from Sourcegraph tokens in generated session files during the history scan.

### Security

- Resolve the sensitive-data scanner's transitive `cross-spawn` advisory with the patched 7.1.2 release.
- Run the pull request dependency audit when an audited experiment's manifest or lockfile changes.

### Changed

- Update the workflow lint action to zizmor-action 0.9.2 and zizmor 1.33.1.
- Refresh the admin UI build lock, privacy scanner, Python audit dependencies, generated-client build tools, and Nix inputs.
