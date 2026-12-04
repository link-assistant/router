# Use case: a server application on an OpenAI-compatible provider

> **Goal** — let a server application that speaks plain OpenAI Chat
> Completions reach an ordinary OpenAI-compatible provider through the router
> with its own budgeted token. This is
> [issue #840](https://github.com/link-assistant/router/issues/840).

A CLI such as Codex or OpenCode identifies itself through its request
fingerprint, so the router can check that a token bound to it is used by that
client. A server application (a Python `openai` or `httpx` client, a backend
job, a scoring service) has no such fingerprint. The `openai-chat` client kind
names that kind of caller:

- a provider can list it in `supported_clients`;
- a client token can be bound to it, with `budget_usd` and `budget_reset`;
- its only evidence is the protocol and the mount: a Bearer-authenticated
  Chat Completions request on `/api/services/openai/v1`.

`openai-chat` has no launch mechanics. `router with`, `clients setup`,
`clients doctor` and the other client commands do not offer it.

## 1. Register the provider

List `openai-chat` as the provider's supported client. Pass the key through
standard input so it never appears in shell history or `ps`:

```bash
pass show neuraldeep/api-key | router providers add \
  --name neuraldeep \
  --kind openai-compatible \
  --base-url https://llm.example.com/v1 \
  --models gpt-oss-120b \
  --supported-client openai-chat \
  --api-key-stdin
```

The same record through the management API:

```bash
curl -s -X POST http://localhost:8080/api/management/providers \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"neuraldeep","kind":"openai-compatible","base_url":"https://llm.example.com/v1",
       "models":["gpt-oss-120b"],"supported_clients":["openai-chat"],"api_key":"..."}'
```

A provider may list `openai-chat` next to CLI adapters, for example
`--supported-client openai-chat,opencode`.

A router with one fixed upstream (`UPSTREAM_PROVIDER=openai-compatible`) uses
`OPENAI_COMPATIBLE_SUPPORTED_CLIENTS=openai-chat` instead.

## 2. Price its models

A budgeted token only reaches a model with a known price, so a request for an
unpriced model is refused with 403 `budget_price_unknown`. Gateways rarely
publish prices, so add them yourself. See
[dollar-budgets.md](dollar-budgets.md#2-price-the-models):

```toml
# <data-dir>/runtime.toml
[[pricing.model]]
name = "gpt-oss-120b"
input-per-mtok = 0.1
output-per-mtok = 0.5
```

## 3. Issue the application its token

Client tokens are issued through the management API with the administrator
credential:

```bash
curl -s -X POST http://localhost:8080/api/management/tokens/client \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"client_kind":"openai-chat","label":"resume-scoring","ttl_hours":720,
       "budget_usd":5,"budget_reset":"daily"}' | jq .
```

The response includes the token's `id`, `client_kind`, `budget_usd` and
`budget_reset`, along with its `budget_basis`. Pass the ID when rotating or
revoking the token. The default basis is `"list"`. Set `"budget_basis":"actual"`
in the issuance request to enforce the provider-adjusted amount.
See [dollar budgets](dollar-budgets.md).
`allowed_models` pins the token to exact model ids, as for any client token.
`POST /api/management/tokens/rotate-client` replaces the token and carries the
current period's spend over.

The CLI can also issue the credential and prints the token to standard output.

```bash
router tokens issue --client openai-chat --label resume-scoring --ttl-hours 720 \
  --budget-usd 5 --budget-reset daily
```

## 4. Point the application at the router

Use the `OpenAI` service mount as the client's base URL:

```python
from openai import OpenAI

client = OpenAI(base_url="http://localhost:8080/api/services/openai/v1",
                api_key=ROUTER_TOKEN)
reply = client.chat.completions.create(
    model="gpt-oss-120b",
    messages=[{"role": "user", "content": "Score this resume."}],
)
```

Once the token's budget is spent, requests are refused with HTTP 429
`budget_exceeded`. A daily budget also sends a `Retry-After` header that
points at the next reset.
`GET /api/management/usage` shows what the token has spent.

## What an `openai-chat` token cannot do

The token is honored for Chat Completions on `/api/services/openai/v1` and
nowhere else. These requests are refused with 403 before anything reaches the
provider:

- Chat Completions on another mount (`/api/services/codex/v1`,
  `/api/services/qwen/v1`);
- the Responses API, Anthropic Messages, Gemini, images, audio, realtime and
  the other native `OpenAI` resources;
- any consumer subscription (Claude, Codex, Gemini, Qwen).
  `SUBSCRIPTION_ENTITLEMENTS` cannot grant one, because `openai-chat` cannot
  be overridden.

The token may list the models it can reach with
`GET /api/services/openai/v1/models`.

The `lefine` and `z.ai-coding-plan` provider kinds keep their own fixed client
lists and do not accept `openai-chat`.
