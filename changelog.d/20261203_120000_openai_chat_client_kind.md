---
bump: minor
---

### Added

- The `openai-chat` client kind for server applications that speak plain OpenAI Chat Completions (issue #840). An `openai-compatible` provider can list it in `supported_clients` (`--supported-client openai-chat`, `OPENAI_COMPATIBLE_SUPPORTED_CLIENTS=openai-chat`), and a client token can be bound to it. Its only evidence is a Bearer-authenticated Chat Completions request on `/api/services/openai/v1`, plus the model list on the same mount. Every other mount and resource is refused with HTTP 403 before the request reaches the provider. It has no launch mechanics and never reaches a consumer subscription.
- `POST /api/management/tokens/client` accepts `budget_usd` and `budget_reset` and echoes them, so a client token, including an `openai-chat` token, can carry a dollar budget.
