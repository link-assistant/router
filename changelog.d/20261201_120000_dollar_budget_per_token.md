---
bump: minor
---

### Added

- Per-token dollar budgets (`budget_usd`, `budget_reset: "daily" | "none"`) spent across every model a token reaches. Each request reserves its worst-case cost before the upstream call and settles the actual cost from the reported usage, so concurrent requests never overshoot. A request that does not fit is refused with HTTP 429 `budget_exceeded`, `remaining_usd`, `reset_at` and a `Retry-After` header.
- Model prices from catalog pricing metadata, overridable per model (input, cached input and output per 1M tokens) through the `[[pricing.model]]` runtime configuration section and `/api/management/config`.
- `GET /api/management/usage` reports `budget_usd`, `spent_usd`, `remaining_usd` and `reset_at` for every budgeted token.
