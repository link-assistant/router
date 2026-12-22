//! Client-bound authorization for consumer subscription credentials.
//!
//! A compatible wire protocol is not permission to spend a consumer
//! subscription. This module keeps the reviewed client/provider matrix, exact
//! risk-accepted overrides, and real-client request evidence in one place so
//! discovery and dispatch cannot drift apart (issue #389).

use std::collections::HashSet;

use axum::http::HeaderMap;
use axum::http::StatusCode;
use axum::response::Response;

use crate::clients::ClientKind;
use crate::subscription::SubscriptionProvider;

/// Dedicated trusted-proxy evidence header. Unlike the ordinary client marker,
/// its presence forces the opt-in proxy contract and never native passthrough.
pub const PROXIED_CLIENT_EVIDENCE_HEADER: &str = "x-link-assistant-proxied-client";
/// The only reviewed trusted-proxy identity value.
pub const PROXIED_CODEX_EVIDENCE_VALUE: &str = "codex";

/// Client-facing protocol used by one request.
#[derive(
    Clone, Copy, Debug, Eq, Hash, Ord, PartialEq, PartialOrd, serde::Deserialize, serde::Serialize,
)]
#[serde(rename_all = "snake_case")]
pub enum ClientProtocol {
    /// Authenticated model discovery before a client launches.
    Catalog,
    /// `Anthropic Messages` or token-counting surface.
    AnthropicMessages,
    /// `OpenAI Chat Completions` surface.
    OpenAIChat,
    /// `OpenAI Responses` surface.
    OpenAIResponses,
    /// Gemini's native `generateContent` surface.
    GeminiNative,
}

/// Why an entitlement matrix cell is usable.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum EntitlementDecision {
    /// The provider's documented native client.
    Native,
    /// A native client identity accepted through an explicitly trusted proxy.
    Proxied,
    /// One exact client/provider bridge was risk-accepted.
    Override,
    /// No reviewed entitlement exists.
    Denied,
}

/// Exact immutable managed-client identity carried by a Router token.
pub fn bound_client(claims: &crate::token::TokenClaims) -> Result<(ClientKind, &str), String> {
    if claims.is_admin() {
        return Err("administrative credentials do not imply consumer-subscription access".into());
    }
    let client_name = claims
        .client_kind
        .as_deref()
        .ok_or("the token has no managed-client binding")?;
    let client = ClientKind::from_str_opt(client_name)
        .ok_or("the token contains an unknown managed-client binding")?;
    if client_name != client.canonical_name() {
        return Err("the token's managed-client binding is not canonical".into());
    }
    let principal = claims
        .principal_id
        .as_deref()
        .filter(|principal| !principal.trim().is_empty())
        .ok_or("the token has no subscriber principal")?;
    Ok((client, principal))
}

/// Validate the signed binding, reviewed matrix cell, and request fixture
/// evidence as one indivisible authorization decision.
pub fn authorize_subscription(
    policy: &SubscriptionEntitlementPolicy,
    claims: &crate::token::TokenClaims,
    provider: SubscriptionProvider,
    protocol: ClientProtocol,
    path: &str,
    headers: &HeaderMap,
) -> Result<EntitlementDecision, String> {
    let (client, _) = bound_client(claims)?;
    let evidence = policy.request_evidence(client, protocol, path, headers);
    if evidence == RequestEvidence::Denied {
        return Err(format!(
            "request evidence does not match the token's {} client binding",
            client.canonical_name()
        ));
    }
    if evidence == RequestEvidence::Proxied && provider != SubscriptionProvider::Codex {
        return Err(format!(
            "proxied {} request evidence is limited to the Codex consumer subscription",
            client.canonical_name()
        ));
    }
    let entitlement = policy.decide(Some(client), provider, protocol);
    match entitlement {
        EntitlementDecision::Denied => Err(format!(
            "{} is not entitled to use the {provider} consumer subscription",
            client.display_name()
        )),
        EntitlementDecision::Native if evidence == RequestEvidence::Proxied => {
            Ok(EntitlementDecision::Proxied)
        }
        decision => Ok(decision),
    }
}

/// Apply the active deployment policy and render a stable pre-upstream denial.
pub fn enforce_subscription(
    state: &crate::app_state::AppState,
    headers: &HeaderMap,
    provider: SubscriptionProvider,
    protocol: ClientProtocol,
    path: &str,
) -> Result<EntitlementDecision, Response> {
    let claims = crate::proxy::authenticate_client(state, headers).map_err(|response| *response)?;
    enforce_subscription_for_claims(state, &claims, headers, provider, protocol, path)
}

/// Variant for catalog handlers that have already authenticated the caller.
pub fn enforce_subscription_for_claims(
    state: &crate::app_state::AppState,
    claims: &crate::token::TokenClaims,
    headers: &HeaderMap,
    provider: SubscriptionProvider,
    protocol: ClientProtocol,
    path: &str,
) -> Result<EntitlementDecision, Response> {
    let policy = state
        .provider_store
        .subscription_entitlement_policy()
        .map_err(|error| {
            crate::proxy::error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                "api_error",
                &format!("could not read subscription entitlement policy: {error}"),
            )
        })?;
    authorize_subscription(&policy, claims, provider, protocol, path, headers).map_err(|message| {
        crate::proxy::error_response(StatusCode::FORBIDDEN, "permission_error", &message)
    })
}

/// Subscription providers that may participate in model selection for this
/// already-authenticated request.
///
/// The final dispatch check remains mandatory. This earlier projection only
/// keeps a provider hidden from the client's catalog from influencing
/// ambiguity or automatic owner selection.
pub fn entitled_subscription_providers_for_claims(
    state: &crate::app_state::AppState,
    claims: &crate::token::TokenClaims,
    headers: &HeaderMap,
    protocol: ClientProtocol,
    path: &str,
) -> Result<Vec<SubscriptionProvider>, Response> {
    let policy = state
        .provider_store
        .subscription_entitlement_policy()
        .map_err(|error| {
            crate::proxy::error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                "api_error",
                &format!("could not read subscription entitlement policy: {error}"),
            )
        })?;
    Ok(SubscriptionProvider::ALL
        .into_iter()
        .filter(|provider| {
            authorize_subscription(&policy, claims, *provider, protocol, path, headers).is_ok()
        })
        .collect())
}

/// One exact risk-accepted bridge cell.
#[derive(Clone, Copy, Debug, Eq, Hash, PartialEq)]
pub struct SubscriptionOverride {
    pub client: ClientKind,
    pub provider: SubscriptionProvider,
}

impl std::fmt::Display for SubscriptionOverride {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "{}:{}", self.client, self.provider)
    }
}

/// Reviewed consumer-subscription entitlement policy.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct SubscriptionEntitlementPolicy {
    overrides: HashSet<SubscriptionOverride>,
    proxied_clients: HashSet<ClientKind>,
}

impl SubscriptionEntitlementPolicy {
    /// Parse exact `client:provider` overrides.
    ///
    /// Wildcards, unidentified/generic clients, and providers whose native
    /// consumer terms have not yet been recorded are rejected rather than
    /// retained as dormant future authority.
    pub fn parse<I, S>(values: I) -> Result<Self, String>
    where
        I: IntoIterator<Item = S>,
        S: AsRef<str>,
    {
        let mut overrides = HashSet::new();
        for value in values {
            let value = value.as_ref();
            let (client, provider) = value.split_once(':').ok_or_else(|| {
                format!("subscription bridge override must be CLIENT:PROVIDER; got '{value}'")
            })?;
            if client.contains('*') || provider.contains('*') {
                return Err("subscription bridge overrides cannot contain wildcards".to_string());
            }
            let client = ClientKind::from_str_opt(client)
                .ok_or_else(|| format!("unknown Router client in override '{value}'"))?;
            let provider = SubscriptionProvider::from_str_opt(provider)
                .ok_or_else(|| format!("unknown subscription provider in override '{value}'"))?;
            if matches!(
                client,
                ClientKind::Agent
                    | ClientKind::Cursor
                    | ClientKind::Antigravity
                    | ClientKind::Pi
                    | ClientKind::OpenAiChat
            ) {
                return Err(format!(
                    "{client} has no fixture-tested subscription adapter and cannot be overridden"
                ));
            }
            if matches!(
                provider,
                SubscriptionProvider::Gemini | SubscriptionProvider::Qwen
            ) {
                return Err(format!(
                    "{provider} consumer-subscription terms are pending review; no override may enable it"
                ));
            }
            overrides.insert(SubscriptionOverride { client, provider });
        }
        Ok(Self {
            overrides,
            proxied_clients: HashSet::new(),
        })
    }

    /// Add explicitly trusted proxy identities to this policy.
    ///
    /// Only Codex is supported because its proxy contract is deliberately
    /// narrow: the signed token remains Codex-bound and the override applies
    /// only to the canonical Responses route. Canonical catalog discovery
    /// already has native signed-client evidence and needs no override.
    pub fn with_proxied_clients<I, S>(mut self, values: I) -> Result<Self, String>
    where
        I: IntoIterator<Item = S>,
        S: AsRef<str>,
    {
        for value in values {
            let value = value.as_ref().trim();
            if value.contains('*') {
                return Err("proxied client overrides cannot contain wildcards".to_string());
            }
            let client = ClientKind::from_str_opt(value)
                .ok_or_else(|| format!("unknown Router client in proxied override '{value}'"))?;
            if client != ClientKind::Codex {
                return Err(format!(
                    "{client} has no reviewed proxied-client request contract"
                ));
            }
            self.proxied_clients.insert(client);
        }
        Ok(self)
    }

    /// Decide one client/provider/protocol cell without consulting model names.
    #[must_use]
    pub fn decide(
        &self,
        client: Option<ClientKind>,
        provider: SubscriptionProvider,
        protocol: ClientProtocol,
    ) -> EntitlementDecision {
        let Some(client) = client else {
            return EntitlementDecision::Denied;
        };
        if !protocol_matches_client(client, protocol) {
            return EntitlementDecision::Denied;
        }
        if matches!(
            (client, provider),
            (ClientKind::ClaudeCode, SubscriptionProvider::Claude)
                | (ClientKind::Codex, SubscriptionProvider::Codex)
        ) || (protocol == ClientProtocol::Catalog
            && matches!(
                (client, provider),
                (ClientKind::GeminiCli, SubscriptionProvider::Gemini)
                    | (ClientKind::QwenCode, SubscriptionProvider::Qwen)
            ))
        {
            return EntitlementDecision::Native;
        }
        if self
            .overrides
            .contains(&SubscriptionOverride { client, provider })
        {
            EntitlementDecision::Override
        } else {
            EntitlementDecision::Denied
        }
    }

    /// Sorted exact overrides for warnings and administrative diagnostics.
    #[must_use]
    pub fn overrides(&self) -> Vec<SubscriptionOverride> {
        let mut values = self.overrides.iter().copied().collect::<Vec<_>>();
        values.sort_by_key(ToString::to_string);
        values
    }

    /// Sorted proxy identities enabled by the operator.
    #[must_use]
    pub fn proxied_clients(&self) -> Vec<ClientKind> {
        let mut values = self.proxied_clients.iter().copied().collect::<Vec<_>>();
        values.sort_by_key(|client| client.canonical_name());
        values
    }

    /// Match the exact operator-enabled proxy contract when its dedicated
    /// marker is present; otherwise preserve the native request evidence.
    /// Caller-controlled headers are never authority by themselves;
    /// [`authorize_subscription`] separately validates the signed binding.
    #[must_use]
    pub fn request_evidence(
        &self,
        client: ClientKind,
        protocol: ClientProtocol,
        path: &str,
        headers: &HeaderMap,
    ) -> RequestEvidence {
        if header_present(headers, PROXIED_CLIENT_EVIDENCE_HEADER) {
            return if self.proxied_clients.contains(&client)
                && proxied_request_evidence(client, protocol, path, headers)
            {
                RequestEvidence::Proxied
            } else {
                RequestEvidence::Denied
            };
        }
        if request_evidence(client, protocol, path, headers) {
            RequestEvidence::Native
        } else {
            RequestEvidence::Denied
        }
    }
}

/// How a request matched the client fingerprint policy.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum RequestEvidence {
    /// It matches the real client's recorded request fixture.
    Native,
    /// It matches an operator-enabled trusted proxy contract.
    Proxied,
    /// It matches neither contract.
    Denied,
}

/// Whether a protocol is native to the claimed Router adapter.
#[must_use]
pub const fn protocol_matches_client(client: ClientKind, protocol: ClientProtocol) -> bool {
    match protocol {
        ClientProtocol::Catalog => !matches!(client, ClientKind::Cursor | ClientKind::Agent),
        ClientProtocol::AnthropicMessages => matches!(client, ClientKind::ClaudeCode),
        ClientProtocol::OpenAIResponses => matches!(client, ClientKind::Codex),
        ClientProtocol::OpenAIChat => matches!(
            client,
            ClientKind::Opencode
                | ClientKind::GrokCli
                | ClientKind::QwenCode
                | ClientKind::Pi
                | ClientKind::OpenAiChat
        ),
        ClientProtocol::GeminiNative => {
            matches!(client, ClientKind::GeminiCli | ClientKind::Antigravity)
        }
    }
}

fn header_present(headers: &HeaderMap, name: &str) -> bool {
    headers
        .get(name)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| !value.is_empty())
}

fn header_starts_with(headers: &HeaderMap, name: &str, prefix: &str) -> bool {
    headers
        .get(name)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| value.to_ascii_lowercase().starts_with(prefix))
}

fn header_equals(headers: &HeaderMap, name: &str, expected: &str) -> bool {
    headers
        .get(name)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| value == expected)
}

/// Router-generated doctor requests use one exact internal marker instead of
/// forging any supported client's public fingerprint. The signed token still
/// supplies the client identity; this only proves that Router itself created
/// the deliberately narrow reachability probe. The marker is removed by
/// `native_request_headers` before provider dispatch.
fn doctor_request_evidence(
    client: ClientKind,
    protocol: ClientProtocol,
    path: &str,
    headers: &HeaderMap,
) -> bool {
    if !header_equals(
        headers,
        crate::clients::doctor::DOCTOR_EVIDENCE_HEADER,
        crate::clients::doctor::DOCTOR_EVIDENCE_VALUE,
    ) || !credential_carrier_matches(client, headers)
    {
        return false;
    }
    match client {
        ClientKind::ClaudeCode => {
            protocol == ClientProtocol::AnthropicMessages && path.ends_with("/v1/messages")
        }
        ClientKind::Codex => {
            protocol == ClientProtocol::OpenAIResponses && path.ends_with("/v1/responses")
        }
        ClientKind::QwenCode | ClientKind::Opencode | ClientKind::GrokCli | ClientKind::Agent => {
            protocol == ClientProtocol::OpenAIChat && path.ends_with("/v1/chat/completions")
        }
        ClientKind::Cursor
        | ClientKind::GeminiCli
        | ClientKind::Antigravity
        | ClientKind::Pi
        | ClientKind::OpenAiChat => false,
    }
}

/// Match the stable request evidence recorded in `tests/fixtures/clients`.
///
/// This is defense against accidental/unsupported routing, not cryptographic
/// process attestation. The signed client claim remains the authority; these
/// caller-controlled headers cannot grant anything without it.
#[must_use]
pub fn request_evidence(
    client: ClientKind,
    protocol: ClientProtocol,
    path: &str,
    headers: &HeaderMap,
) -> bool {
    if header_present(headers, crate::clients::doctor::DOCTOR_EVIDENCE_HEADER) {
        return doctor_request_evidence(client, protocol, path, headers);
    }
    if !protocol_matches_client(client, protocol) {
        return false;
    }
    if protocol == ClientProtocol::Catalog {
        let claimed = headers
            .get("x-link-assistant-client")
            .and_then(|value| value.to_str().ok())
            .and_then(ClientKind::from_str_opt);
        return claimed.is_none_or(|claimed| claimed == client)
            && path_belongs_to_client(client, path)
            && credential_carrier_matches(client, headers);
    }
    match client {
        ClientKind::ClaudeCode => {
            (path.ends_with("/v1/messages") || path.ends_with("/v1/messages/count_tokens"))
                && credential_carrier_matches(client, headers)
                && header_present(headers, "anthropic-version")
                && header_starts_with(headers, "user-agent", "claude")
        }
        ClientKind::Codex => {
            (path.contains("/v1/responses") || path.contains("/v1/conversations"))
                && header_present(headers, "authorization")
                && header_starts_with(headers, "user-agent", "codex")
                && (header_present(headers, "x-openai-internal-codex-responses-lite")
                    || header_present(headers, "x-codex-turn-metadata"))
        }
        ClientKind::GeminiCli | ClientKind::Antigravity => {
            path.contains("/api/services/gemini/")
                && header_present(headers, "x-goog-api-key")
                && (header_present(headers, "x-goog-api-client")
                    || header_present(headers, "x-gemini-api-privileged-user-id"))
        }
        ClientKind::QwenCode => {
            path.ends_with("/v1/chat/completions")
                && header_present(headers, "authorization")
                && header_present(headers, "x-stainless-package-version")
        }
        ClientKind::Opencode => {
            header_present(headers, "authorization")
                && header_starts_with(headers, "user-agent", "opencode/")
                && header_present(headers, "x-session-id")
        }
        ClientKind::GrokCli => {
            header_present(headers, "authorization")
                && header_starts_with(headers, "user-agent", "grok")
        }
        // A server application has no CLI fingerprint to record, so its only
        // evidence is the protocol: Bearer-authenticated Chat Completions on
        // the `OpenAI` service (issue #840).
        ClientKind::Pi | ClientKind::OpenAiChat => {
            header_present(headers, "authorization") && is_openai_chat_completions_path(path)
        }
        ClientKind::Cursor | ClientKind::Agent => false,
    }
}

/// Whether `path` is Chat Completions on the `OpenAI` service.
///
/// Accepts the public `/api/services/openai/v1/chat/completions` routes
/// (create, list and the stored-completion resources) and the same suffix as
/// the router passes it once the service prefix is stripped. The Codex and
/// Qwen mounts of Chat Completions belong to their own CLIs and are refused.
#[must_use]
pub fn is_openai_chat_completions_path(path: &str) -> bool {
    let path = path.strip_prefix("/api/services/openai").unwrap_or(path);
    path == "/v1/chat/completions" || path.starts_with("/v1/chat/completions/")
}

fn proxied_request_evidence(
    client: ClientKind,
    protocol: ClientProtocol,
    path: &str,
    headers: &HeaderMap,
) -> bool {
    client == ClientKind::Codex
        && header_present(headers, "authorization")
        && header_equals(
            headers,
            PROXIED_CLIENT_EVIDENCE_HEADER,
            PROXIED_CODEX_EVIDENCE_VALUE,
        )
        && protocol == ClientProtocol::OpenAIResponses
        && path == "/api/services/codex/v1/responses"
}

fn credential_carrier_matches(client: ClientKind, headers: &HeaderMap) -> bool {
    match client {
        // Current Claude Code releases carry their gateway credential as a
        // Bearer token. Keep the older x-api-key spelling compatible, and use
        // this one rule for both discovery and inference (issue #414).
        ClientKind::ClaudeCode => {
            header_present(headers, "authorization") || header_present(headers, "x-api-key")
        }
        ClientKind::GeminiCli | ClientKind::Antigravity => {
            header_present(headers, "x-goog-api-key")
        }
        _ => header_present(headers, "authorization"),
    }
}

fn path_belongs_to_client(client: ClientKind, path: &str) -> bool {
    if path == "/api/models" || path == "/api/usage" || path.starts_with("/api/usage/") {
        return !matches!(client, ClientKind::Cursor | ClientKind::Agent);
    }
    match client {
        ClientKind::Codex => path.starts_with("/api/services/codex/v1/models"),
        ClientKind::GeminiCli | ClientKind::Antigravity => {
            path == "/api/services/gemini/v1beta/models"
                || path.starts_with("/api/services/gemini/v1beta/models/")
        }
        ClientKind::QwenCode => path.starts_with("/api/services/qwen/v1/models"),
        ClientKind::ClaudeCode => path.starts_with("/api/services/anthropic/v1/models"),
        ClientKind::Opencode | ClientKind::GrokCli | ClientKind::Pi | ClientKind::OpenAiChat => {
            path.starts_with("/api/services/openai/v1/models")
        }
        ClientKind::Cursor | ClientKind::Agent => false,
    }
}
