# Free providers for temporary agent sessions

**Free inference can expose code and prompts to third parties.** Kilo's free
pool may use them for training. Run `ROUTER_FREE_PROVIDERS=0 router with claude`
to disable automatic discovery, or explicitly choose a trusted Router with
`--managed` or `--server`. Put Router options before the client.

`router with pi` and `with-router pi` use temporary profiles. They check for
a usable local Router before starting a listener. A saved URL or stopped
container alone cannot override that default. `--local` allows the same free
fallback. A running server with access to compatible models keeps its own
catalog and access policy. When a disposable Router is needed, the launcher
checks for an installed client, discovers available routes and starts a private
HTTP listener on an OS-assigned IPv4 loopback port. A random run token and a
disposable home connect just that launch to the listener. Closing the TUI ends
the session. No Docker daemon or persistent API server is needed for this path.
Use `router with --verbose pi` for native discovery diagnostics. When every
candidate fails, the launcher reports an error. It never silently buys tokens.

For the temporary Chat route, Router uses Claude Code's
[gateway settings](https://code.claude.com/docs/en/llm-gateway-protocol#disable-pre-release-capabilities)
to omit pre-release features such as server-side context edits and to omit
the thinking parameter. Claude may load more tools up front. These settings
apply only to the disposable child process.

## What qualifies

| Provider | Session ID | Discovery policy |
| --- | --- | --- |
| [Kilo Gateway](https://github.com/cheaper-inference/OmniRoute/blob/e46bd2c57b82f51453ffe31d9a48d13c32a608d1/open-sse/config/providers/registry/kilo-gateway/index.ts) | `kilo-free` | Anonymous. Prefer listed `kilo-auto/free`, then `openrouter/free`, then a listed `:free` route. Reject explicit nonzero prices. |
| [Kilo Code](https://github.com/cheaper-inference/OmniRoute/blob/e46bd2c57b82f51453ffe31d9a48d13c32a608d1/open-sse/config/providers/registry/kilocode/index.ts) | `kilocode-free` | Separate OpenRouter-compatible endpoint with anonymous bearer and editor header. Includes models explicitly marked free with both token prices zero. |
| [Naga](https://github.com/cheaper-inference/OmniRoute/blob/e46bd2c57b82f51453ffe31d9a48d13c32a608d1/open-sse/config/providers/registry/naga-ac/index.ts) | `naga-ac-free` | Listed `:free` models only. Anonymous unless `ROUTER_FREE_NAGAAI_KEY` is set. |
| [OpenRouter](https://openrouter.ai/openrouter/free) | `openrouter-free` | Only with a dedicated `ROUTER_FREE_OPENROUTER_KEY`. Accept the free router or a free suffix, subject to the same price check. |
| [LLM7](https://github.com/mnfst/awesome-free-llm-apis/blob/6e244868c39cc2b2bad6006959caa4f32472a2fc/README.md) | `llm7-free` | Conflicting accounts of anonymous availability. Require the current list to price both input and output explicitly at zero. |
| [AI Horde](https://github.com/tashfeenahmed/freellmapi/blob/13acc91df9319a3911b97bd6b7b0bc68554b21a5/server/src/providers/aihorde.ts) | `aihorde-free` | Anonymous sentinel, queued text only. Offered for Cursor's `ask_router` MCP tool. Volunteers may see the prompt. No agent tool calling. |

For a gateway marked **dedicated key** in the comparison below, set
`ROUTER_FREE_<NAME>_KEY` using its uppercase name, e.g.
`ROUTER_FREE_ANYAPI_KEY` for `anyapi-free`. Use a separate key with billing
disabled. Each goes only to its own fixed origin. Router checks these gateways
automatically when configured and accepts listed `:free` models and the
specific OpenRouter alias above. [OrcaRouter](https://github.com/tashfeenahmed/freellmapi/blob/13acc91df9319a3911b97bd6b7b0bc68554b21a5/server/src/providers/index.ts#L614-L625)
also recognizes `orcarouter/free` and `-free` aliases on its own origin only.
[Mixlayer](https://github.com/tashfeenahmed/freellmapi/blob/13acc91df9319a3911b97bd6b7b0bc68554b21a5/server/src/providers/index.ts#L174-L176)
also recognizes `-free`. [Numes](https://github.com/tashfeenahmed/freellmapi/blob/13acc91df9319a3911b97bd6b7b0bc68554b21a5/server/src/providers/numes.ts)
requires `:free`. [Gonka Broker](https://github.com/tashfeenahmed/freellmapi/blob/13acc91df9319a3911b97bd6b7b0bc68554b21a5/server/src/providers/gonkabroker.ts)
has an account allowance, so Router requires both token prices to be zero.
A nonzero price or negative free flag on any duplicate disqualifies the ID.

All entries are candidates. A provider must return a usable OpenAI-style
`GET /models` list first. No list, no generation. Router checks each distinct eligible ID
sequentially with one user message, `hi`, and one output token (Horde requires
at least 16). It requires a nonempty assistant message or reasoning. A model
refusal can leave siblings usable. A quota error, transport failure or the
roughly two-minute provider deadline ends that pass and keeps earlier successes.
Untried models stay out. A reply cannot guarantee tool support, context size
or future quota. Cold discovery can take several minutes across providers.

The first success retains the session ID above. Additional successes appear
with a readable model name and a short digest so names like `x/y:free` and
`x-y:free` stay distinct. Claude's temporary picker includes all of them.
Use `--model` to choose one and repeat `--allow-model` for additional IDs.
Older single-model cache entries remain valid until their original expiry.

The surveyed adapters distinguish catalog access from successful inference.
No shared zero-cost ping contract emerged. A health endpoint can be up while
inference is denied. A literal `ping` has no portable cache guarantee. Assume
each probe spends quota. Under the user's configuration directory,
`link-assistant-router/free-providers/` holds provider and credential-scoped
results for seven days, including failures. A lock serializes launches and a
negative entry precedes the request so interruption won't repeat it. No
prompts or plaintext API keys go in these records. Keep this directory private.
With `CI` or `GITHUB_ACTIONS` present the automatic route is disabled even for
cache hits. Tests use synthetic catalogs and loopback fixtures only.

## Comparing catalogs

This snapshot compares provider registrations, including historical offers.
It is **not a live availability report**. Names follow upstream. A dash means
there is no automatic session adapter for that entry. A registration can
require an account, funding or an existing local model. Free trial credit can
spill into paid usage. Router does not import normal vendor credentials or
browser sessions for probing. Supply those through a deliberately configured
server if appropriate.

- [freellmapi platform types](https://github.com/tashfeenahmed/freellmapi/blob/13acc91df9319a3911b97bd6b7b0bc68554b21a5/shared/types.ts) and [authentication table](https://github.com/tashfeenahmed/freellmapi/blob/13acc91df9319a3911b97bd6b7b0bc68554b21a5/docs/en/providers/01-supported-platforms.md) include custom, local and non-chat platforms. Kilo, OVH and Horde have optional credentials.
- [OmniRoute model budgets](https://github.com/cheaper-inference/OmniRoute/blob/860e774e9a954d732fac05124ed30257ebf5a9ab/open-sse/config/freeModelCatalog.data.ts) classify individual offers. A discontinued row supplies no entitlement. Their OVH evidence reports one anonymous request per model per year. A probe could consume that entire allowance, so OVH is excluded despite more generous older listings. The [OpenCode Zen adapter notes](https://github.com/tashfeenahmed/freellmapi/blob/13acc91df9319a3911b97bd6b7b0bc68554b21a5/server/src/providers/index.ts) report that the free tier rejects third-party clients. Web-client emulation such as DuckDuckGo and Muse Spark lacks a supported model-list and chat API contract here.
- The [Manifest list](https://github.com/mnfst/awesome-free-llm-apis/blob/6e244868c39cc2b2bad6006959caa4f32472a2fc/README.md), [Open Free LLM API tables](https://github.com/open-free-llm-api/awesome-freellm-apis/blob/d2a83b6be2da4f84dd34f03787a308cd035e8d22/README.md) and [Free LLM API resources](https://github.com/jtig37/free-llm-api-resources/blob/d7f1c86c8d59d04117fdc248a321444dc7f5de44/README.md) provide additional discovery leads. Registration, trial and no-card offers alone do not establish anonymous inference.

The columns cover freellmapi Platform members, OmniRoute provider IDs with
their distinct budget types, Manifest provider headings, Open Free LLM API
permanent and renewable tables, and Free LLM API resources links. Matching
ignores case and punctuation and groups known aliases for Kilo, OVH and LLM7.
Other different names can describe the same service.

| freellmapi | OmniRoute | Manifest | Open Free | Resources | Router session |
| --- | --- | --- | --- | --- | --- |
| 60db | — | — | — | — | — |
| aclide | — | — | — | — | — |
| — | agentrouter (discontinued, one-time-initial) | — | — | — | — |
| agnes | agnes (discontinued) | — | — | — | — |
| — | — | — | Agnes AI (permanent) | — | — |
| — | agnes-cn (discontinued) | — | — | — | — |
| — | agy (discontinued, recurring-uncapped) | — | — | — | — |
| — | ai21 (one-time-initial) | — | — | — | — |
| aihorde | aihorde (discontinued, keyless) | — | — | — | text MCP only |
| — | aihubmix (recurring-uncapped) | — | — | — | — |
| ainative | ainative (discontinued) | — | — | — | — |
| aion | aion (discontinued, recurring-daily) | — | — | — | — |
| — | — | Aion Labs | Aion Labs (permanent) | — | — |
| airforce | — | — | — | — | — |
| aisense | — | — | — | — | — |
| — | alibaba (one-time-initial) | — | — | — | — |
| — | alibaba-cn (one-time-initial) | — | — | — | — |
| anyapi | anyapi (recurring-uncapped) | — | — | — | dedicated key |
| — | api-airforce (discontinued) | — | — | — | — |
| apify | — | — | — | — | — |
| apinex | — | — | — | — | — |
| apiverve | — | — | — | — | — |
| — | arcee-ai (discontinued) | — | — | — | — |
| — | — | AxForge | — | — | — |
| bai | — | — | — | — | — |
| — | baichuan (discontinued) | — | — | — | — |
| — | baidu (discontinued) | — | — | — | — |
| bazaarlink | bazaarlink (discontinued, recurring-daily) | — | — | — | dedicated key |
| beatapi | — | — | — | — | — |
| — | bee-heossi (recurring-monthly) | — | — | — | — |
| — | bigmodel (recurring-uncapped) | — | — | — | — |
| — | blackbox (discontinued) | — | — | — | — |
| blaze | — | — | — | — | — |
| blockrun | — | — | — | — | — |
| — | bluesminds (discontinued) | — | — | — | — |
| brave | — | — | — | — | — |
| — | byteplus (one-time-initial) | — | — | — | — |
| — | bytez (recurring-credit) | — | — | — | — |
| cartesia | — | — | — | — | — |
| cerebras | cerebras (discontinued, one-time-initial) | — | — | — | — |
| cheapllm | — | — | — | — | — |
| — | — | — | Chutes.ai (permanent) | — | — |
| classifierdev | — | — | — | — | — |
| — | — | CLōD | — | — | — |
| — | — | — | Cline (permanent) | — | — |
| clod | — | — | — | — | — |
| cloudflare | — | — | — | — | — |
| — | cloudflare-ai (discontinued, recurring-daily) | — | — | — | — |
| — | — | Cloudflare Workers AI | Cloudflare Workers AI (permanent) | Cloudflare Workers AI | — |
| cloudinary | — | — | — | — | — |
| cohere | cohere (recurring-monthly) | Cohere | Cohere (permanent) | Cohere | — |
| — | crazyrouter (one-time-initial) | — | — | — | — |
| custom | — | — | — | — | — |
| — | dahl (one-time-initial) | — | — | — | — |
| — | deepinfra (discontinued) | — | — | — | — |
| — | deepseek (discontinued) | — | — | — | — |
| — | dgrid (recurring-daily) | — | — | — | — |
| — | doubao (one-time-initial) | — | — | — | — |
| dreamprompting | dreamprompting (recurring-daily) | — | — | — | — |
| — | duckduckgo-web (keyless) | — | — | — | — |
| electronhub | — | — | — | — | — |
| — | empiriolabs (recurring-uncapped) | — | — | — | — |
| exa | — | — | — | — | — |
| experiential | — | — | — | — | — |
| firecrawl | — | — | — | — | — |
| — | fireworks (discontinued) | — | — | — | — |
| freeai | free-ai (recurring-daily) | — | — | — | — |
| freeinference | — | — | — | — | — |
| freemodel | — | — | — | — | — |
| — | freemodel-dev (one-time-initial) | — | — | — | — |
| freetts | — | — | — | — | — |
| — | friendliai (discontinued) | — | — | — | — |
| — | gemini (recurring-uncapped) | — | — | — | — |
| — | gigachat (recurring-monthly) | — | — | — | — |
| — | gitlawb (recurring-daily) | — | — | — | — |
| gizmo | gizmo (recurring-uncapped) | — | — | — | dedicated key |
| — | — | — | Glhf.chat (permanent) | — | — |
| — | — | — | — | glhf.chat (Free Beta) | — |
| — | glm (discontinued) | — | — | — | — |
| — | glm-cn (discontinued) | — | — | — | — |
| gonkabroker | gonka-broker (recurring-monthly) | Gonka Broker | Gonka Broker (permanent) | — | dedicated key, zero prices only |
| — | gonkarouter (one-time-initial) | — | — | — | — |
| google | — | — | — | — | — |
| — | — | — | — | Google AI Studio | — |
| — | — | Google Gemini | Google Gemini (permanent) | — | — |
| — | — | — | Grok (xAI) (permanent) | — | — |
| groq | groq (discontinued, recurring-daily) | Groq | Groq (permanent) | Groq | — |
| halx | — | — | — | — | — |
| — | hanzo (recurring-daily) | — | — | — | — |
| hfspaces | — | — | — | — | — |
| — | huggingchat (discontinued) | — | — | — | — |
| huggingface | huggingface (discontinued) | — | — | — | — |
| — | — | — | — | HuggingFace Serverless Inference | — |
| — | hyperbolic (discontinued) | — | — | — | — |
| — | — | — | — | Hyperbolic (Free Testing Period) | — |
| — | iflytek (discontinued, recurring-uncapped) | — | — | — | — |
| inferbase | inferbase (recurring-daily) | — | — | — | — |
| — | inference-net (discontinued) | — | — | — | — |
| — | infron (recurring-uncapped) | — | — | — | dedicated key |
| — | — | Inpherio | — | — | — |
| iteracompute | — | — | — | — | — |
| jamai | — | — | — | — | — |
| — | jamaibase (recurring-monthly) | — | — | — | — |
| kado | — | — | — | — | — |
| keenable | — | — | — | — | — |
| kenari | kenari (recurring-daily) | — | — | — | dedicated key |
| kilo | kilo-gateway (discontinued, recurring-uncapped), kilocode (recurring-uncapped) | Kilo Code | Kilo Code (permanent) | — | anonymous |
| kiosapi | kiosapi (recurring-daily) | — | — | — | — |
| — | kiro (recurring-monthly) | — | — | — | — |
| — | — | — | — | Lambda Labs (Free Preview) | — |
| linkup | — | — | — | — | — |
| llm7 | llm7 (discontinued) | LLM7.io | LLM7.io (permanent) | — | zero price only |
| llmkiwi | llm-kiwi (recurring-uncapped) | — | — | — | — |
| llmtr | — | — | — | — | — |
| longcat | longcat (discontinued) | — | — | — | — |
| lucidity | lucidity (recurring-daily, recurring-uncapped) | — | — | — | dedicated key |
| meganova | — | — | — | — | — |
| — | meganova-ai (recurring-daily) | — | — | — | — |
| meldport | meldport (recurring-monthly) | — | — | — | dedicated key |
| — | merkium (recurring-uncapped) | — | — | — | — |
| — | miapi (recurring-monthly) | — | — | — | — |
| mistral | mistral (discontinued) | — | — | — | — |
| — | — | — | Mistral AI (permanent) | — | — |
| mixlayer | mixlayer (recurring-uncapped) | — | — | — | dedicated key |
| modelscope | modelscope (recurring-daily) | ModelScope | ModelScope (permanent) | — | — |
| — | monsterapi (one-time-initial) | — | — | — | — |
| moondream | — | — | — | — | — |
| — | morph (recurring-monthly) | — | — | — | — |
| munito | — | — | — | — | — |
| — | muse-spark-web (keyless) | — | — | — | — |
| nabh | — | — | — | — | — |
| — | nabh-cloud (recurring-daily) | — | — | — | — |
| nagaai | naga-ac (recurring-daily) | — | — | — | anonymous or dedicated key |
| nara | nara (discontinued, recurring-daily) | — | — | — | — |
| navy | navy (recurring-daily) | — | — | — | — |
| — | nebius (discontinued) | — | — | — | — |
| — | nlpcloud (recurring-uncapped) | — | — | — | — |
| novai | — | — | — | — | — |
| — | nscale (discontinued) | — | — | — | — |
| numes | — | — | — | — | dedicated key |
| nutrient | — | — | — | — | — |
| nvidia | nvidia (discontinued, recurring-uncapped) | — | — | — | — |
| — | — | NVIDIA NIM | NVIDIA NIM (permanent) | — | — |
| nyckel | — | — | — | — | — |
| ollama | — | — | — | — | — |
| — | — | — | Ollama Cloud (permanent) | — | — |
| onomeo | onomeo (discontinued, recurring-daily) | — | — | — | — |
| opencode | — | — | — | — | — |
| — | — | — | OpenCode Zen (permanent) | — | — |
| openrouter | openrouter (discontinued, recurring-daily) | OpenRouter | OpenRouter (renewable) | OpenRouter | dedicated key |
| — | opper (recurring-uncapped) | — | — | — | — |
| orcarouter | — | — | — | — | dedicated key |
| outcrawl | — | — | — | — | — |
| ovh | ovhcloud (discontinued) | OVHcloud AI Endpoints | OVHcloud AI Endpoints (permanent) | — | — |
| — | — | — | — | OVH AI Endpoints (Free Alpha) | — |
| parallel | — | — | — | — | — |
| — | — | — | Perch AI (permanent) | — | — |
| pinecone | — | — | — | — | — |
| plugsky | plugsky (recurring-daily) | — | — | — | — |
| pollinations | pollinations (discontinued) | — | — | — | — |
| powertokens | — | — | — | — | — |
| — | predibase (discontinued) | — | — | — | — |
| — | publicai (discontinued, one-time-initial) | — | — | — | — |
| puter | — | — | — | — | — |
| qianfan | — | — | — | — | — |
| — | qoder (one-time-initial) | — | — | — | — |
| radeon | — | — | — | — | — |
| — | regolo (one-time-initial) | — | — | — | — |
| reka | reka (discontinued) | — | — | — | — |
| replicavox | — | — | — | — | — |
| requesty | requesty (discontinued, recurring-daily) | — | — | — | — |
| — | rewind (recurring-daily) | — | — | — | — |
| rime | — | — | — | — | — |
| roboflow | — | — | — | — | — |
| router9 | — | — | — | — | — |
| routeway | routeway (discontinued, recurring-daily) | — | — | — | dedicated key |
| — | — | Runcrate | — | — | — |
| sail | — | — | — | — | — |
| sambanova | sambanova (discontinued, recurring-daily) | — | — | — | — |
| — | scaleway (one-time-initial) | — | — | — | — |
| sealion | sealion (recurring-uncapped) | — | — | — | — |
| — | sensenova (one-time-initial) | — | — | — | — |
| septor | septor (recurring-daily) | — | — | — | — |
| serpapi | — | — | — | — | — |
| serpsearch | — | — | — | — | — |
| siliconflow | — | SiliconFlow | SiliconFlow (permanent) | — | — |
| — | siliconflow-cn (one-time-initial, recurring-uncapped) | — | — | — | — |
| silvr | — | — | — | — | — |
| simplellm | — | — | — | — | — |
| — | sparkdesk (recurring-uncapped) | — | — | — | — |
| speechflow | — | — | — | — | — |
| speechify | — | — | — | — | — |
| speka | — | — | — | — | — |
| — | stepfun (discontinued) | — | — | — | — |
| sttai | — | — | — | — | — |
| — | synap (recurring-daily) | — | — | — | — |
| — | t3-web (recurring-daily) | — | — | — | — |
| tanod | — | — | — | — | — |
| tavily | — | — | — | — | — |
| tinyfish | — | — | — | — | — |
| — | tokenharbor (recurring-uncapped) | — | — | — | dedicated key |
| tokenreply | — | — | — | — | — |
| typecast | — | — | — | — | — |
| typhoon | typhoon (recurring-uncapped) | — | — | — | — |
| — | uncloseai (discontinued) | — | — | — | — |
| unorouter | — | — | — | — | dedicated key |
| — | — | Vaaya | — | — | — |
| varosity | — | — | — | — | — |
| — | vertex (discontinued, one-time-initial) | — | — | — | — |
| voidai | — | — | — | — | — |
| volcengine | — | — | — | — | — |
| waterfall | — | — | — | — | — |
| xfyun | — | — | — | — | — |
| xkiro | xkiro (discontinued, recurring-daily) | — | — | — | dedicated key |
| — | zai (recurring-uncapped) | — | — | — | — |
| — | — | Z AI (Zhipu AI) | Z AI (Zhipu AI) (permanent) | — | — |
| zhipu | — | — | — | — | — |
| zro | zro (recurring-uncapped) | — | — | — | — |
| — | zylo-api (recurring-daily) | — | — | — | — |
