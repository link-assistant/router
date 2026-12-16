# Project Structure

```
.
├── js/
│   ├── src/                  # Native JavaScript Router implementation
│   ├── generated/            # Checked Rust translation drafts and runtimes
│   ├── test/                 # Node and Bun behavior fixtures
│   └── package.json          # Native API and compatible binary wrapper exports
├── ts/
│   ├── src/                  # Generated native TypeScript syntax projections
│   └── generated/            # Checked Rust-to-TypeScript translation drafts
├── rust/
│   ├── src/                  # Rust library, CLI and server implementation
│   ├── tests/                # Rust unit and integration oracle sources
│   ├── examples/             # Rust API examples
│   ├── fuzz/                 # Fuzz targets
│   └── Cargo.toml            # Rust package configuration and dependencies
├── tools/translation/        # Ordered language/repository rules and CST/meta
├── parity/                   # Feature evidence and translation inventories
├── .github/workflows/        # JavaScript gates before same-commit Rust jobs
├── scripts/                  # Generation, verification and release tooling
├── docs/                     # Guides, case studies and architecture decisions
├── changelog.d/              # Changelog fragments
├── experiments/              # Acceptance and end-to-end harnesses
├── Cargo.toml                # Rust workspace configuration
├── Cargo.lock                # Shared Rust dependency lock
├── Dockerfile                # Multi-stage Docker build
└── CONTRIBUTING.md           # Development and verification requirements
```

The three language source directories are physical directories. Translation
and reverse synchronization remain incomplete; the parity manifest retains
each unsupported behavior and generated draft limitation.
