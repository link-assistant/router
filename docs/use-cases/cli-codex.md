# CLI: Codex CLI through the router

**Dialect:** OpenAI **Responses** only. **Router endpoint:**
`/api/services/codex/v1/responses`.

The [Codex config reference](https://learn.chatgpt.com/docs/config-file/config-reference)
states that `responses` is the only supported value of `wire_api` and the
default when omitted. Chat Completions is therefore not an integration option
for this CLI.

## One-line temporary launch

```bash
router with codex "hi"
```

This keeps the real `HOME`, `CODEX_HOME`, configuration, sessions, MCP servers,
personality and reasoning effort. The wrapper prepends process-local `-c`
overrides that select a `link-assistant` provider at the router URL, then passes
the run token through `LINK_ASSISTANT_TOKEN`. The same principal-bound `at-`
alias is supplied as `CODEX_ACCESS_TOKEN` and `CODEX_CONNECTORS_TOKEN`, while
`chatgpt_base_url` and `CODEX_AUTHAPI_BASE_URL` point to Router's native Codex
control plane. Apps, hosted MCP, remote plugins, workspace shares, files,
account services, analytics, history/notes, and remote control therefore use
the Router-selected ChatGPT account without exposing its OAuth credential.
Signed bundle downloads and uploads remain direct between Codex and the
provider-issued storage URL. The wrapper neither edits nor replaces the user's
config. Pass `--isolated-config` to deliberately use a disposable Codex home
instead. See [with-router.md](with-router.md) for remote servers and token input.

Wrapper flags may appear before or after `codex`; an explicit `--` forwards
every later token verbatim. See
[with-router.md](with-router.md#arguments-interaction-and-models).

Current Codex clients discover this provider through a top-level `models`
array containing Codex model metadata. That shape is specific to
`/api/services/codex/v1/models`; documented OpenAI-compatible model routes keep
their ordinary `object`/`data` response. In a mixed Codex + z.ai catalog the
exact selected model owner also selects transport capability: native Codex
models keep Responses WebSockets, while a z.ai model sets
`supports_websockets = false` so Codex uses its supported HTTP/SSE path.

A catalog row without reasoning metadata, as z.ai's GLM rows are today, is
still listed. Router declares no supported efforts for it and makes your
configured `model_reasoning_effort` its default, so Codex sends that effort
unchanged rather than resetting it; nothing is claimed about the model's
capability (issue #628).

## Manual or permanent configuration

Automatic setup (merges this provider and backs up an existing config):

```bash
router configure codex
# Run the `source …/codex.env` command printed above.
```

`configure` acts on the router this machine is pointed at and stores the
credential it minted there. `clients setup codex` configures the deployment
this CLI itself runs, and refuses when another router is selected.

See [configure-clients.md](configure-clients.md) for show, remove, and doctor.
For a machine without the router binary, use the following client-only
configuration with the remote router URL and task token.

`~/.codex/config.toml`:

```toml
model_provider = "link-assistant"
model = "gpt-5"

[model_providers.link-assistant]
name = "Link.Assistant.Router"
base_url = "http://127.0.0.1:8080/api/services/codex/v1"
env_key = "LINK_ASSISTANT_TOKEN"
wire_api = "responses"
```

```bash
export LINK_ASSISTANT_TOKEN=la_sk_...
codex "explain this repository"
```

- Built-in provider ids (`openai`, `ollama`, `lmstudio`) cannot be overridden;
  pick a new id.
- `env_key` names an environment variable, so a per-task token needs no config
  edit — just a different export.
- `http_headers` and `query_params` are available if you front the router with
  something that needs them.

## Which subscription answers

| `UPSTREAM_PROVIDER` | Behaviour |
| --- | --- |
| `auto` (default) | `gpt-5` and other advertised Codex models route to the healthy ChatGPT subscription |
| `anthropic` | denied by default; requires exact `codex:claude` risk acceptance — see [claude-max-in-codex.md](claude-max-in-codex.md) |
| `codex` | native: forwarded to the ChatGPT backend Responses API with the `~/.codex/auth.json` OAuth token |
| `qwen`, `gemini` | consumer subscription denied pending recorded terms |
| `openai-compatible`, `gonka`, `crater` | ordinary provider credential/transport rules apply |
| `z.ai-coding-plan` | experimental exact-ID live-catalog Responses route — see [zai-coding-plan.md](zai-coding-plan.md) |

## Model capacity retries

When Codex reports “Selected model is at capacity. Please try a different
model,” Router retries on the selected account with the same model and request.
The three retries wait 250 ms, 500 ms, and 1 second by default. Router honors
longer upstream `Retry-After` advice when the retry fits within 10 seconds of
the first capacity rejection. This works independently of account failover.
Explicit request-scoped account error rules still take precedence when they
match an upstream response.

Router handles capacity rejections from Responses HTTP requests, early SSE
events, native compaction requests, and uncommitted turns on a live Responses
WebSocket. Router relays the upstream result once it sees output, cannot
unambiguously replay a WebSocket turn, or exhausts the retry budget.

## Trusted proxy compatibility

By default a Codex-bound token must also carry the native Codex request
fingerprint. A deployment with a trusted fixed proxy can opt into the narrower
proxy contract:

```bash
router serve --allow-proxied-client codex
# equivalent: PROXIED_CLIENT_OVERRIDES=codex
```

The proxied request must use `Authorization: Bearer ...` with a Router-issued
token whose signed `client_kind` is `codex`, and must include:

```http
X-Link-Assistant-Proxied-Client: codex
```

Canonical catalog discovery already accepts a Codex-bound token plus the
ordinary `X-Link-Assistant-Client: codex` classifier without this option:

```text
GET  /api/services/codex/v1/models
```

The option adds only this exact inference operation:

```text
POST /api/services/codex/v1/responses
```

The dedicated proxy marker takes precedence over native fingerprint headers, so
a proxy caller cannot obtain native passthrough merely by copying Codex's
User-Agent or internal turn headers. The option does not accept legacy or
unbound tokens, `X-Api-Key`, `/v1`
aliases, response lifecycle endpoints, conversations, Realtime, or Codex
control-plane routes. It also cannot combine with a subscription bridge to
reach a provider other than Codex. Router strips the marker before dispatch,
uses its own upstream Codex identity, emits a startup warning, and writes
`"proxied_client_override":"codex"` on authorised inference audit records.

### Tools that do not cross to another vendor

Codex CLI sends a tool set richer than the `function` and server-side tools
other dialects define — `namespace`, `custom` and `tool_search` appear in
ordinary use. Anthropic has no equivalent for these.

Rather than refuse the whole turn, the router **drops the untranslatable
entries and forwards the rest**: a model is never obliged to call a tool, so a
request carrying its remaining usable tools is far more useful than an error
naming the one that did not fit. Anything dropped is named in the local request
log, so an agent that quietly never uses sub-agents is diagnosable without
adding Router-private metadata to the public vendor protocol.

## Smoke test

```bash
curl -s http://127.0.0.1:8080/api/services/codex/v1/responses \
  -H "Authorization: Bearer $LINK_ASSISTANT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"model":"gpt-5","input":"say hello in five words"}' | jq .
```

Streaming should produce `response.created`, `response.output_text.delta`, and
`response.completed` events:

```bash
curl -sN http://127.0.0.1:8080/api/services/codex/v1/responses \
  -H "Authorization: Bearer $LINK_ASSISTANT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"model":"gpt-5","input":"count to three","stream":true}'
```

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| Codex reports an unsupported wire API | `wire_api` must be `responses`; remove any `chat` value |
| `401` from Codex immediately | `env_key` variable is unset in the shell Codex runs in |
| The provider is ignored | the id collides with a built-in (`openai`, `ollama`, `lmstudio`) |
| Model answers as a Claude model | expected on `UPSTREAM_PROVIDER=anthropic`; see the model-mapping table in [claude-max-in-codex.md](claude-max-in-codex.md) |
