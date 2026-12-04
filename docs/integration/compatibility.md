# Integration compatibility

Rust, JavaScript/TypeScript (Node 20+ and Bun), and Python 3.10+ expose the canonical operation catalog. PHP, Go and Java HTTP clients are generated, compiled and exercised in CI from OpenAPI 3.1. Their HTTP surface includes every management and model route; use an official operations package for process orchestration.

Responses use versioned JSON Schema identifiers. An additive field requires a minor release. Removing or renaming a field, narrowing accepted values, or removing a route requires a new contract version. Keep the previous schema files for at least one minor release. `scripts/check-contract-compatibility.py` compares each PR with its base and rejects incompatible edits to existing versions. Bindings reject undocumented Router-owned fields. Native vendor payloads explicitly allow extensions.

`cargo-semver-checks` compares every PR with its base. This initial library expansion explicitly permits adding the `Version`, `Contracts` and `Verify` variants to the existing public CLI parser enum. Exhaustive downstream matches must add these cases; this exception is reviewed with the initial minor integration release. The `enum_variant_added` exception in Cargo.toml is limited to that lint.

The management-hardening release for issue #722 adds a `management` field to the public `Cli` and `Config` structs. This is a source-breaking change for exhaustive struct literals, accepted as a separate exception for this minor security release. Add `management: ManagementArgs::default()` to a `Cli` literal or `management: ManagementConfig::default()` to a `Config` literal. Existing parser and configuration constructors supply the defaults automatically. `ConfigArgs` construction remains compatible. Exhaustive `ConfigError` matches must also handle the new `InvalidManagementSecurity(String)` variant; this addition uses the existing enum-variant exception.

Issue #724 adds retry, cooldown-bound and subagent settings to `AccountRouterOptions`, `PoolPolicy` and the CLI's `PoolArgs`, and a parent-session identifier to `RoutingContext`. Existing constructors and defaults preserve their behavior, but downstream complete struct literals must supply the new fields or use `..Default::default()`. These additions are an explicit Rust source-compatibility exception for this minor feature release. The `constructible_struct_adds_field` lint remains enabled with a minor-release requirement; restore its default major-release requirement after these expansions have reached the comparison baseline. All other API changes retain their existing checks. This exception does not permit removing fields or changing their types. Future removals and signature changes require a major release or a separately documented exception.

The model catalog release for issue #727 adds `model_catalog_sources` to the public `Cli` and `Config` structs. Exhaustive literals must add `ModelCatalogArgs::default()` or `CatalogSourcesConfig::default()` respectively; parser and configuration constructors supply the defaults. This addition uses the same documented minor-release exception for constructible structs. Exhaustive `ConfigError` matches must handle `InvalidModelCatalogSources(String)` under the existing enum-variant exception.

The dollar-budget release for issue #835 adds `budget` to the public `TokenRecord` and `IssueRequest` structs, `budget_limit_microusd` and `budget_reset` to `RotateOverrides`, `budget_usd` and `budget_reset` to the `IssueTokenRequest` and `RotateClientTokenRequest` bodies, and an optional `token_budgets` map to `UsageSnapshot` (not listed in `required`, so the v1 contract stays backward compatible). Exhaustive literals must add `budget: None` (or the new rotation fields as `None`), or use `..Default::default()` where the struct implements `Default`. Stored records and request bodies without these fields keep deserializing unchanged. This addition uses the same documented minor-release exception for constructible structs. Exhaustive `TokenError` matches must handle `BudgetExceeded(DollarBudgetFacts)` and `BudgetPriceUnknown(String)` under the existing enum-variant exception.

The public `IssueClientTokenRequest` struct supports optional
`budget_usd` and `budget_reset` fields. Exhaustive Rust literals supply
`None` for both fields for unlimited spend. Issue #843 extends `TokenOp::Issue`
with optional `client`, `budget_usd`, and `budget_reset` fields. The
`enum_struct_variant_field_added` lint remains enabled with a minor-release
requirement for this CLI parser expansion. Restore the default major-release
requirement after these fields reach the comparison baseline. The v1 managed
issuance response adds an optional string `id` and keeps the existing schemas
for `budget_usd`, `budget_reset`, and `budget_basis`.

Issue #841 adds `budget_basis` to `IssueTokenRequest`,
`IssueClientTokenRequest`, `RotateClientTokenRequest` and Rust's
`RotateOverrides`. `ProviderRecord`, `RedactedProviderRecord`,
`ProviderUpsert` and `ResolvedProvider` expose `cost_multiplier`. Rust code
using complete literals for those types can supply `None` for the optional
fields. `TokenBudget::new` initializes both ledgers and defaults to list
enforcement. Complete `TokenBudget` literals can supply
`basis: BudgetBasis::List` and `spent_actual_microusd: None` to use the list
balance as the initial actual balance. `TokenBudgetUsage` now has
`budget_basis`, `spent_list_usd` and `spent_actual_usd`. These fields are
optional in the v1 usage schema for older JSON producers. Router usage
responses include all three for every budgeted token.

A custom JavaScript token manager can keep using the numeric list quote
callback to charge list prices. The native manager uses the additional route
quote callback and atomically reprices the reservation on failover. Custom
managers supporting both ledgers can implement `replaceSpending` and return
the selected reservation amount as `reserved_microusd`.

Official package versions must equal Cargo.toml, the catalog and the release tag. Release preparation regenerates metadata before committing and tagging; packaging runs with the tag as the Actions source ref. Published archives, contracts and packages are attested and verified against the exact tag and commit before stable promotion. npm and PyPI trusted publishers must be configured for this repository's `release.yml`; missing registry authorization fails the gate instead of marking a partially published release delivered.
