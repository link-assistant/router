# Use case: a dollar budget per client token

> **Goal** — give a client token a spending limit in US dollars, such as
> "$5 a day across every model", and refuse its requests with HTTP 429 once
> they no longer fit. This is
> [issue #835](https://github.com/link-assistant/router/issues/835).
> Provider-adjusted spend and the enforcement basis are covered by
> [issue #841](https://github.com/link-assistant/router/issues/841).

`max_tokens` caps a count of tokens, which costs very different amounts on
different models. A dollar budget caps what the token spends, whichever models
it reaches.

## 1. Issue a budgeted token

Use `POST /api/management/tokens/client` to issue a Claude- or Codex-bound
credential. Send `budget_usd` with the administrator credential and optionally
set `budget_reset` and `budget_basis`.

```bash
curl -fsS -X POST http://localhost:8080/api/management/tokens/client \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"client_kind":"claude","label":"resume-app","budget_usd":5,"budget_reset":"daily"}' | jq .
```

Save the one-time `token` for the client and the response's `id` for management
operations such as rotation or revocation. Use `--budget-usd` and
`--budget-reset` in the CLI for local stores and selected remote routers. The
CLI uses list prices and prints the token value to stdout.

```bash
router tokens issue --client claude --label resume-app --budget-usd 5 --budget-reset daily
```

For general inference credentials, use `POST /api/management/tokens` or omit
`--client` from the CLI command. Both routes use the same budget fields.

```bash
curl -s -X POST http://localhost:8080/api/management/tokens \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"label":"resume-app","ttl_hours":720,"budget_usd":5,"budget_reset":"daily"}' | jq .
```

| Field | Meaning |
| --- | --- |
| `budget_usd` | The limit in US dollars. It must be greater than zero; amounts are kept to the micro-dollar ($0.000001). |
| `budget_reset` | `"daily"` sets the spend back to zero at every 00:00 UTC. `"none"` (the default) makes the limit a lifetime total. Needs `budget_usd`. |
| `budget_basis` | `"list"` (the default) enforces list price. `"actual"` enforces the selected provider's cost after applying its multiplier. Needs `budget_usd`. |

`POST /api/management/tokens/client` accepts the same budget fields when
issuing a token bound to a managed client such as `openai-chat`.

A daily reset clears both ledgers for the period. The token keeps its id,
other limits, and history.

`POST /api/management/tokens/rotate-client` accepts the same fields.
Rotation carries both ledgers into the replacement and preserves any setting
you omit. Requests still in flight settle against the token that admitted
them. For records from before dual reporting, the historical list total
initializes both balances.

Older JavaScript releases could write an unreadable budget to `tokens.bin`.
With dual storage, the next mutation repairs the binary projection from the
matching budget in `tokens.lino`. If a binary-only store contains the unreadable
value, restore a backup with the original budget before reopening it.

## 2. Price the models

The router looks for the model list price in this order.

1. An operator override in the runtime configuration's `pricing` section
   (see [runtime-configuration.md](runtime-configuration.md#model-prices)).
   An exact name beats a `prefix*` pattern, and the longest prefix wins.
2. The pricing metadata of the discovered model catalogs. Catalogs that publish
   per-million prices (`input_per_mtok`, `cached_input_per_mtok` or
   `cache_read_per_mtok`, `output_per_mtok`) and gateways that publish
   per-token prices (`prompt`, `completion`, `input_cache_read`) are both read.
   A price in a currency other than USD is ignored rather than converted.

Both lookups try the model exactly as sent and then without a Gemini-style
`models/` prefix.

```toml
# <data-dir>/runtime.toml
[[pricing.model]]
name = "claude-opus-*"
input-per-mtok = 5
cached-input-per-mtok = 0.5
output-per-mtok = 25

[[pricing.model]]
name = "gpt-4o-mini"
input-per-mtok = 0.15
cached-input-per-mtok = 0.075
output-per-mtok = 0.6
```

The same section can be changed at run time with
`PATCH /api/management/config`.

Set `cost_multiplier` in a provider record through
`POST /api/management/providers` or in a provider import. A factor of `0.8`
charges 80% of list price, and `0` represents a flat-rate subscription with
no incremental inference cost. Factors must be finite and non-negative.

Use `[[pricing.provider]]` to override the multiplier for an exact provider
name, including a built-in route.

```toml
[[pricing.provider]]
name = "reseller"
cost-multiplier = 0.8
```

The runtime override takes precedence over the stored multiplier.
Built-in subscription routes and z.ai Coding Plan default to zero. Other
providers default to one. The list price is shared between routes, while each
route applies its own factor to calculate actual cost.

If the enforced ledger requires a list rate and the model has no known price,
the router returns HTTP 403 with `"code": "budget_price_unknown"`. With
`budget_basis: "actual"`, a zero-factor route may run without a known list
price. Its list total skips that request. Tokens without a dollar budget
continue to work with unpriced models.

## 3. How a request is charged

1. **Reserve.** Before any upstream call, the router quotes the request's worst
   case: the estimated prompt plus its declared output cap (`max_tokens`,
   `max_output_tokens` and so on), priced at the model's dearest input rate
   and its output rate. The selected ledger's quote is held in the same
   locked operation that admits the request. Concurrent requests share the
   available balance. If failover selects another provider, the router checks
   that provider's quote before forwarding.
2. **Settle.** When the response finishes, the reservation is released and the
   reported usage is priced into both ledgers. The multiplier is applied to
   the list total and rounded to the closest micro-USD. Uncached input,
   cache reads and output are each charged at their own rate. Tokens reported
   only as part of a total are charged at the dearest rate. A streamed response
   settles from its final usage event. A request that fails, or reports no
   usage, releases its reservation and costs nothing.

## 4. The refusal

A request whose worst case does not fit is refused before it reaches the
upstream:

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 30791
Content-Type: application/json

{
  "type": "error",
  "error": {
    "type": "rate_limit_error",
    "code": "budget_exceeded",
    "remaining_usd": 0.0042,
    "reset_at": "2026-12-02T00:00:00+00:00",
    "message": "Token has reached its dollar budget: $0.004200 remaining, resets at 2026-12-02T00:00:00+00:00. ..."
  }
}
```

`remaining_usd` is what is left after the spend and the open reservations.
`reset_at` and `Retry-After` are present only for a daily budget: a lifetime
budget never frees money on its own, so `reset_at` is `null` and there is no
`Retry-After`. A client can often still fit by lowering its output cap.

The Responses WebSocket reports the same `code`, `remaining_usd` and `reset_at`
fields in its error event.

## 5. Watch the spend

Clients can check their own budget using the same Router token they use for
inference.

```bash
curl -s http://localhost:8080/api/usage/budget \
  -H "Authorization: Bearer $ROUTER_TOKEN"
```

```json
{
  "budget_usd": 5.0,
  "spent_usd": 4.9958,
  "reserved_usd": 0.0,
  "remaining_usd": 0.0042,
  "reset_at": "2026-12-02T00:00:00+00:00"
}
```

A lifetime budget has a null `reset_at`. An issued token without a dollar
budget has null `budget_usd`, `remaining_usd` and `reset_at`, and zero
budget spend and reservations. For capped tokens, `spent_usd` follows the
token’s configured enforcement basis. The route looks up the authenticated token
only, and responses use `Cache-Control: private, no-store`.

A priced non-streaming response with reported usage includes an
`x-router-cost-usd` header. Streaming responses include the same amount as
`cost_usd` in the final usage payload. It appears in `usage` for Chat
Completions and Messages, `response.usage` for Responses, and
`usageMetadata` for Gemini. The amount uses the token’s budget basis: list
price by default, or provider-adjusted cost on an actual-cost budget. A
known zero is reported as zero. When the model price or final usage is
unavailable, the field or header is omitted.

Administrators can use `GET /api/management/usage` to list live budgeted tokens under
`token_budgets`, keyed by token id:

```json
{
  "token_budgets": {
    "5f0c…": {
      "label": "resume-app",
      "budget_usd": 5.0,
      "budget_reset": "daily",
      "budget_basis": "actual",
      "spent_usd": 4.9958,
      "spent_list_usd": 4.9958,
      "spent_actual_usd": 3.99664,
      "reserved_usd": 0.0,
      "remaining_usd": 1.00336,
      "reset_at": "2026-12-02T00:00:00+00:00"
    }
  }
}
```

`spent_usd` remains an alias for `spent_list_usd`. Both `reserved_usd` and
`remaining_usd` use the enforced basis.

A finished daily period is rolled over in the report, so the figures always
describe the current day.

## Limitations

- The prompt size in the quote is an estimate (about four characters per
  token). Actual usage is always recorded in full, so a provider that reports
  more than the quote, for example hidden reasoning tokens, can take the spend
  past the budget by at most one request's surplus. The next request is then
  refused.
- Cache writes are charged at the uncached input rate.
- Native relay operations without a model-based admission and usage path
  refuse budgeted tokens with `budget_price_unknown`.
- Aborting a stream mid-way when it runs over is not implemented. A stream
  always runs to completion and is settled from its final usage.
- Subscription entitlements (`/api/subscription/*`) are not budgets and are
  not affected.
- In the experimental JavaScript router (`js/`), catalogs carry no pricing
  metadata, so only the `pricing` section prices models unless an embedder
  supplies `core.modelPrice(model)`.
