# Use case: a dollar budget per client token

> **Goal** — give a client token a spending limit in US dollars, such as
> "$5 a day across every model", and refuse its requests with HTTP 429 once
> they no longer fit. This is
> [issue #835](https://github.com/link-assistant/router/issues/835).

`max_tokens` caps a count of tokens, which costs very different amounts on
different models. A dollar budget caps what the token spends, whichever models
it reaches.

## 1. Issue a budgeted token

Budgets are set through the management API. Send `budget_usd` and, optionally,
`budget_reset` with the administrator credential:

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

A daily reset zeroes the period's spend, not the token: the token keeps its
id, its other limits and its history.

`POST /api/management/tokens/rotate-client` accepts the same two fields.
Without them, the replacement token keeps the budget **and the spend so far in
the current period**, so rotating a credential never hands out fresh money.
With them, the replacement gets the new limit or reset kind and keeps the
spend. Requests still in flight when you rotate settle against the token they
were admitted under.

## 2. Price the models

A request can only be charged if its model has a price. The router looks for
one in this order:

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
`PATCH /api/management/config`. A token with a budget that requests a model
with no price is refused with HTTP 403 and `"code": "budget_price_unknown"`,
because its cost cannot be bounded. Tokens without a budget can still use
unpriced models. Priced responses can report their cost even without a budget.

## 3. How a request is charged

1. **Reserve.** Before any upstream call, the router quotes the request's worst
   case: the estimated prompt plus its declared output cap (`max_tokens`,
   `max_output_tokens` and so on), priced at the model's dearest input rate
   and its output rate. The request is admitted only if
   `spent + reserved + quote <= budget`, and the quote is reserved in the same
   locked read-modify-write that admits it. Concurrent requests therefore
   cannot overshoot the budget together.
2. **Settle.** When the response finishes, the reservation is released and the
   actual cost of the reported usage is added to the spend. Uncached input,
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
budget spend and reservations. The route looks up the authenticated token
only, and responses use `Cache-Control: private, no-store`.

A priced non-streaming response with reported usage includes an
`x-router-cost-usd` header. Streaming responses include the same amount as
`cost_usd` in the final usage payload. It appears in `usage` for Chat
Completions and Messages, `response.usage` for Responses, and
`usageMetadata` for Gemini. A known zero is reported as zero. When the model
price or final usage is unavailable, the field or header is omitted.

Administrators can use `GET /api/management/usage` to list live budgeted tokens under
`token_budgets`, keyed by token id:

```json
{
  "token_budgets": {
    "5f0c…": {
      "label": "resume-app",
      "budget_usd": 5.0,
      "budget_reset": "daily",
      "spent_usd": 4.9958,
      "reserved_usd": 0.0,
      "remaining_usd": 0.0042,
      "reset_at": "2026-12-02T00:00:00+00:00"
    }
  }
}
```

A finished daily period is rolled over in the report, so the figures always
describe the current day.

## Limitations

- The prompt size in the quote is an estimate (about four characters per
  token). Actual usage is always recorded in full, so a provider that reports
  more than the quote, for example hidden reasoning tokens, can take the spend
  past the budget by at most one request's surplus. The next request is then
  refused.
- Cache writes are charged at the uncached input rate.
- Byte-transparent native service routes cannot read a model or usage from
  the request, so they refuse budgeted tokens with `budget_price_unknown`.
- Aborting a stream mid-way when it runs over is not implemented. A stream
  always runs to completion and is settled from its final usage.
- Subscription entitlements (`/api/subscription/*`) are not budgets and are
  not affected.
- In the experimental JavaScript router (`js/`), catalogs carry no pricing
  metadata, so only the `pricing` section prices models unless an embedder
  supplies `core.modelPrice(model)`.
