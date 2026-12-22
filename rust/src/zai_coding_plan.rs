//! Policy and exact model registry for the experimental z.ai GLM Coding Plan.
//!
//! Coding Plan is deliberately not treated as a generic OpenAI-compatible
//! credential. Its personal subscription is bound to one subscriber and to
//! named end-user tools; use through Router remains disabled until the
//! operator acknowledges the intermediary-proxy risk (issue #390).

use crate::client_policy::ClientProtocol;
use crate::clients::ClientKind;
use crate::providers::{CachedProviderCatalog, LiveProviderModel};
use crate::providers::{ProviderKind, ResolvedProvider};
use sha2::{Digest as _, Sha256};
use std::collections::HashSet;
use std::time::{Duration, Instant};

/// Documented base path for native Anthropic Messages traffic.
pub const ANTHROPIC_BASE_PATH: &crate::translation_core::Str = "/api/anthropic";
/// Documented base path for `OpenAI Chat Completions` traffic.
pub const CHAT_BASE_PATH: &crate::translation_core::Str = "/api/coding/paas/v4";
/// Documented base path for `OpenAI Responses` traffic.
pub const RESPONSES_BASE_PATH: &crate::translation_core::Str = "/api/v1";
/// Documented, non-inference quota operation used for health checks.
pub const HEALTH_PATH: &crate::translation_core::Str = "/api/monitor/usage/quota/limit";
/// Authenticated non-inference catalog used as the model source of truth.
pub const CATALOG_PATH: &crate::translation_core::Str = "/api/anthropic/v1/models";

const CATALOG_TTL: Duration = Duration::from_mins(5);
const FAILED_REFRESH_RETRY: Duration = Duration::from_secs(15);
const MAX_CATALOG_BODY: usize = 1024 * 1024;

/// Stable disposition of a non-inference z.ai credential probe.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ZaiProbeFailureKind {
    CredentialRejected,
    RateLimited,
    Unverified,
}

/// Secret-free failure from the shared z.ai acceptance rule.
#[derive(Debug)]
pub struct ZaiProbeFailure {
    kind: ZaiProbeFailureKind,
    message: &'static str,
}

impl ZaiProbeFailure {
    const fn new(
        kind: ZaiProbeFailureKind,
        message: &'static crate::translation_core::Str,
    ) -> Self {
        Self { kind, message }
    }

    #[must_use]
    pub const fn kind(&self) -> ZaiProbeFailureKind {
        self.kind
    }
}

impl std::fmt::Display for ZaiProbeFailure {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(self.message)
    }
}

impl std::error::Error for ZaiProbeFailure {}

/// One exact client-visible model mapping.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RegistryEntry {
    pub exposed_id: String,
    pub canonical_id: String,
    pub owner: &'static str,
    pub display_name: Option<String>,
    pub protocol: ClientProtocol,
}

/// Runtime policy for one personal Coding Plan credential.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ZaiCodingPlanPolicy {
    subscriber_id: String,
    intermediary_risk_acknowledged: bool,
    unsupported_clients: Vec<ClientKind>,
}

impl ZaiCodingPlanPolicy {
    /// Build a fail-closed policy from persisted operator acknowledgements.
    pub fn new(
        subscriber_id: &crate::translation_core::Str,
        intermediary_risk_acknowledged: bool,
        unsupported_clients: &[String],
    ) -> crate::translation_core::Outcome<Self, String> {
        let subscriber_id = subscriber_id.trim();
        if subscriber_id.is_empty() {
            return Err("z.ai Coding Plan requires one subscriber_id".into());
        }
        let mut parsed = Vec::new();
        for value in unsupported_clients {
            let client = ClientKind::from_str_opt(value).ok_or_else(|| {
                format!("unknown z.ai unsupported-client acknowledgement: {value}")
            })?;
            if !matches!(
                client,
                ClientKind::GeminiCli | ClientKind::GrokCli | ClientKind::QwenCode
            ) {
                return Err(format!(
                    "{} cannot be enabled for z.ai Coding Plan; only gemini, grok, or qwen may be individually risk-accepted",
                    client.canonical_name()
                ));
            }
            if value != client.canonical_name() {
                return Err(format!(
                    "z.ai unsupported-client acknowledgement must use canonical name '{}'",
                    client.canonical_name()
                ));
            }
            if !parsed.contains(&client) {
                parsed.push(client);
            }
        }
        if parsed.len() > 1 {
            return Err(
                "z.ai Coding Plan permits at most one risk-accepted unsupported client".into(),
            );
        }
        Ok(Self {
            subscriber_id: subscriber_id.to_string(),
            intermediary_risk_acknowledged,
            unsupported_clients: parsed,
        })
    }

    /// Authorize exactly one signed client/principal pair.
    pub fn authorize(
        &self,
        client: ClientKind,
        principal_id: &crate::translation_core::Str,
    ) -> crate::translation_core::Outcome<(), String> {
        if !self.intermediary_risk_acknowledged {
            return Err("z.ai Coding Plan intermediary-proxy risk is not acknowledged".into());
        }
        if principal_id != self.subscriber_id {
            return Err(
                "Router token principal does not match the z.ai Coding Plan subscriber".into(),
            );
        }
        if matches!(
            client,
            ClientKind::ClaudeCode | ClientKind::Codex | ClientKind::Opencode
        ) || self.unsupported_clients.contains(&client)
        {
            return Ok(());
        }
        Err(format!(
            "{} is not permitted to use z.ai Coding Plan",
            client.canonical_name()
        ))
    }

    #[must_use]
    pub fn is_unsupported_override(&self, client: ClientKind) -> bool {
        self.unsupported_clients.contains(&client)
    }
}

/// Construct an exact-id registry for a recognized adapter.
pub fn registry_for_client(
    client: ClientKind,
    configured_models: &[impl AsRef<str>],
) -> Result<Vec<RegistryEntry>, String> {
    let protocol = match client {
        ClientKind::ClaudeCode => ClientProtocol::AnthropicMessages,
        ClientKind::Codex => ClientProtocol::OpenAIResponses,
        ClientKind::Opencode | ClientKind::GrokCli | ClientKind::QwenCode => {
            ClientProtocol::OpenAIChat
        }
        ClientKind::GeminiCli => ClientProtocol::GeminiNative,
        ClientKind::Cursor
        | ClientKind::Agent
        | ClientKind::Antigravity
        | ClientKind::Pi
        | ClientKind::OpenAiChat => {
            return Err(crate::translation_core::format!(
                "{} has no z.ai Coding Plan adapter",
                client.canonical_name()
            ));
        }
    };
    let mut registry = Vec::new();
    for configured in configured_models {
        let canonical = configured.as_ref().trim();
        if canonical.is_empty() {
            return Err("z.ai Coding Plan model identifiers cannot be empty".into());
        }
        registry.push(RegistryEntry {
            exposed_id: canonical.to_string(),
            canonical_id: canonical.to_string(),
            owner: "z.ai",
            display_name: Some(crate::translation_core::format!(
                "z.ai Coding Plan — {canonical}"
            )),
            protocol,
        });
    }
    Ok(registry)
}

/// Find one mapping by exact exposed identity. No prefix is interpreted.
#[must_use]
pub fn mapping_for_client(
    client: ClientKind,
    models: &[String],
    exposed_id: &crate::translation_core::Str,
    protocol: ClientProtocol,
) -> crate::translation_core::Maybe<RegistryEntry> {
    registry_for_client(client, models)
        .ok()?
        .into_iter()
        .find(|entry| entry.exposed_id == exposed_id && entry.protocol == protocol)
}

/// Whether any supported adapter registry contains this exact exposed id.
#[must_use]
pub fn canonical_for_any_client(
    models: &[String],
    exposed_id: &crate::translation_core::Str,
) -> crate::translation_core::Maybe<String> {
    [
        ClientKind::ClaudeCode,
        ClientKind::Codex,
        ClientKind::Opencode,
        ClientKind::GeminiCli,
        ClientKind::GrokCli,
        ClientKind::QwenCode,
    ]
    .into_iter()
    .filter_map(|client| registry_for_client(client, models).ok())
    .flatten()
    .find(|entry| entry.exposed_id == exposed_id)
    .map(|entry| entry.canonical_id)
}

fn catalog_fingerprint(provider: &ResolvedProvider) -> String {
    let mut digest = Sha256::new();
    digest.update(provider.name.as_bytes());
    digest.update([0]);
    digest.update(provider.base_url.as_bytes());
    digest.update([0]);
    digest.update(provider.api_key.as_deref().unwrap_or_default().as_bytes());
    hex::encode(digest.finalize())
}

fn cache_failure(
    state: &crate::app_state::AppState,
    provider: &ResolvedProvider,
    fingerprint: String,
    detail: &crate::translation_core::Str,
) -> crate::translation_core::Outcome<Vec<LiveProviderModel>, String> {
    tracing::warn!(provider = %provider.name, "z.ai catalog refresh failed: {detail}");
    let previous = state
        .provider_store
        .cached_provider_catalog(&provider.name)
        .ok()
        .flatten()
        .filter(|entry| entry.fingerprint == fingerprint);
    let _ = state.provider_store.cache_provider_catalog(
        &provider.name,
        CachedProviderCatalog {
            fingerprint,
            models: previous
                .as_ref()
                .map_or_else(Vec::new, |entry| entry.models.clone()),
            last_success: previous.and_then(|entry| entry.last_success),
            last_attempt: Instant::now(),
            error: Some("z.ai catalog refresh failed".into()),
        },
    );
    Err("z.ai catalog refresh failed".into())
}

/// Fetch the exact current z.ai catalog without calling an inference endpoint.
pub(crate) async fn live_catalog(
    state: &crate::app_state::AppState,
    provider: &ResolvedProvider,
) -> crate::translation_core::Outcome<Vec<LiveProviderModel>, String> {
    let fingerprint = catalog_fingerprint(provider);
    if let Some(cached) = state
        .provider_store
        .cached_provider_catalog(&provider.name)
        .map_err(|error| error.to_string())?
        .filter(|entry| entry.fingerprint == fingerprint)
    {
        if cached.error.is_none()
            && cached
                .last_success
                .is_some_and(|at| at.elapsed() < CATALOG_TTL)
        {
            return Ok(cached.models);
        }
        if cached.error.is_some() && cached.last_attempt.elapsed() < FAILED_REFRESH_RETRY {
            return Err("z.ai catalog refresh failed".into());
        }
    }

    let models = match fetch_catalog(&state.client, provider).await {
        Ok(models) => models,
        Err(error) => {
            return cache_failure(state, provider, fingerprint, &error.to_string());
        }
    };
    let now = Instant::now();
    state
        .provider_store
        .cache_provider_catalog(
            &provider.name,
            CachedProviderCatalog {
                fingerprint,
                models: models.clone(),
                last_success: Some(now),
                last_attempt: now,
                error: None,
            },
        )
        .map_err(|error| error.to_string())?;
    Ok(models)
}

/// Validate a z.ai Coding Plan key through the live non-inference catalog.
pub(crate) async fn fetch_catalog(
    client: &reqwest::Client,
    provider: &ResolvedProvider,
) -> crate::translation_core::Outcome<Vec<LiveProviderModel>, ZaiProbeFailure> {
    let key = provider
        .api_key
        .as_deref()
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            ZaiProbeFailure::new(
                ZaiProbeFailureKind::CredentialRejected,
                "z.ai Coding Plan API key is unavailable",
            )
        })?;
    let response = client
        .get(format!(
            "{}{}",
            provider.base_url.trim_end_matches('/'),
            CATALOG_PATH
        ))
        .bearer_auth(key)
        .send()
        .await
        .map_err(|_| {
            ZaiProbeFailure::new(
                ZaiProbeFailureKind::Unverified,
                "z.ai Coding Plan catalog could not be verified",
            )
        })?;
    let status = response.status();
    if matches!(
        status,
        reqwest::StatusCode::UNAUTHORIZED | reqwest::StatusCode::FORBIDDEN
    ) {
        return Err(ZaiProbeFailure::new(
            ZaiProbeFailureKind::CredentialRejected,
            "z.ai Coding Plan credential was rejected",
        ));
    }
    if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Err(ZaiProbeFailure::new(
            ZaiProbeFailureKind::RateLimited,
            "z.ai Coding Plan acceptance was rate limited",
        ));
    }
    if !status.is_success() {
        return Err(ZaiProbeFailure::new(
            ZaiProbeFailureKind::Unverified,
            "z.ai Coding Plan catalog could not be verified",
        ));
    }
    let bytes = response.bytes().await.map_err(|_| {
        ZaiProbeFailure::new(
            ZaiProbeFailureKind::Unverified,
            "z.ai Coding Plan catalog could not be read",
        )
    })?;
    if bytes.len() > MAX_CATALOG_BODY {
        return Err(ZaiProbeFailure::new(
            ZaiProbeFailureKind::Unverified,
            "z.ai Coding Plan catalog exceeded the response limit",
        ));
    }
    let payload = serde_json::from_slice(&bytes).map_err(|_| {
        ZaiProbeFailure::new(
            ZaiProbeFailureKind::Unverified,
            "z.ai Coding Plan catalog response was malformed",
        )
    })?;
    let payload = accepted_non_inference_payload(payload)?;
    let entries = payload.as_array().ok_or_else(|| {
        ZaiProbeFailure::new(
            ZaiProbeFailureKind::Unverified,
            "z.ai Coding Plan catalog response had no model array",
        )
    })?;
    if entries.is_empty() {
        return Err(ZaiProbeFailure::new(
            ZaiProbeFailureKind::CredentialRejected,
            "z.ai Coding Plan catalog did not prove an active subscription",
        ));
    }
    let source_url = format!(
        "{}{}",
        provider.base_url.trim_end_matches('/'),
        CATALOG_PATH
    );
    let fetched_at = crate::operation_context::now().to_rfc3339();
    let mut seen = HashSet::new();
    let mut models = Vec::with_capacity(entries.len());
    for entry in entries {
        let mut raw = entry.as_object().cloned().ok_or_else(|| {
            ZaiProbeFailure::new(
                ZaiProbeFailureKind::Unverified,
                "z.ai Coding Plan catalog contained an invalid model record",
            )
        })?;
        let id = raw
            .get("id")
            .and_then(serde_json::Value::as_str)
            .map(str::trim)
            .filter(|id| !id.is_empty())
            .ok_or_else(|| {
                ZaiProbeFailure::new(
                    ZaiProbeFailureKind::Unverified,
                    "z.ai Coding Plan catalog contained a model without an exact id",
                )
            })?
            .to_string();
        if !seen.insert(id.clone()) {
            // A provider can repeat an exact record across catalog pages or
            // compatibility families. Preserve the first record so metadata
            // selection is stable while publishing the exact id only once.
            continue;
        }
        raw.insert(
            "router_source_url".into(),
            serde_json::Value::String(source_url.clone()),
        );
        raw.insert(
            "router_endpoint".into(),
            serde_json::Value::String(provider.base_url.clone()),
        );
        raw.insert(
            "router_account".into(),
            serde_json::Value::String(
                provider
                    .subscriber_id
                    .clone()
                    .unwrap_or_else(|| provider.name.clone()),
            ),
        );
        raw.insert(
            "router_fetched_at".into(),
            serde_json::Value::String(fetched_at.clone()),
        );
        raw.insert(
            "router_health_generation".into(),
            serde_json::Value::String(fetched_at.clone()),
        );
        models.push(LiveProviderModel { id, raw });
    }
    Ok(models)
}

/// Apply the body-level success contract shared by catalog, health, and usage.
pub(crate) fn accepted_non_inference_payload(
    value: crate::translation_core::Json,
) -> crate::translation_core::Outcome<crate::translation_core::Json, ZaiProbeFailure> {
    let code = value.get("code").and_then(serde_json::Value::as_i64);
    if value.get("success").and_then(serde_json::Value::as_bool) == Some(false) {
        let kind = if code == Some(429) {
            ZaiProbeFailureKind::RateLimited
        } else {
            ZaiProbeFailureKind::CredentialRejected
        };
        return Err(ZaiProbeFailure::new(
            kind,
            "z.ai Coding Plan non-inference response rejected the credential",
        ));
    }
    if code.is_some_and(|code| !matches!(code, 0 | 200)) {
        let kind = if code == Some(429) {
            ZaiProbeFailureKind::RateLimited
        } else if matches!(code, Some(401 | 1001)) {
            ZaiProbeFailureKind::CredentialRejected
        } else {
            ZaiProbeFailureKind::Unverified
        };
        return Err(ZaiProbeFailure::new(
            kind,
            "z.ai Coding Plan non-inference response was not accepted",
        ));
    }
    Ok(value.get("data").cloned().unwrap_or(value))
}

pub(crate) fn live_registry_for_client(
    client: ClientKind,
    models: &[LiveProviderModel],
) -> crate::translation_core::Outcome<Vec<RegistryEntry>, String> {
    let mut registry = registry_for_client(
        client,
        &models.iter().map(|model| &model.id).collect::<Vec<_>>(),
    )?;
    for (entry, model) in registry.iter_mut().zip(models) {
        entry.display_name = model
            .raw
            .get("display_name")
            .or_else(|| model.raw.get("name"))
            .and_then(crate::translation_core::Json::as_str)
            .map(str::to_string);
    }
    Ok(registry)
}

/// Resolve one exact current z.ai id for automatic routing.
pub(crate) async fn live_provider_for_model(
    state: &crate::app_state::AppState,
    model: &crate::translation_core::Str,
    client: crate::translation_core::Maybe<ClientKind>,
    authorized: bool,
) -> crate::translation_core::Outcome<
    crate::translation_core::Maybe<ResolvedProvider>,
    crate::model_routing::ModelRouteError,
> {
    if !authorized {
        return Ok(None);
    }
    let provider = resolve(state).map_err(crate::model_routing::ModelRouteError::NotFound)?;
    let Some(provider) = provider else {
        return Ok(None);
    };
    if client.is_some_and(|client| !provider.supports_client(client)) {
        return Ok(None);
    }
    let Ok(models) = live_catalog(state, &provider).await else {
        return Ok(None);
    };
    Ok(models
        .iter()
        .any(|candidate| candidate.id == model)
        .then_some(provider))
}

/// Explain why a model the z.ai catalog lists was not routed to z.ai.
///
/// Automatic routing consults z.ai only for a request carrying its bound
/// client's own evidence, while `/api/models` lists GLM for weaker catalog
/// evidence. Without this the same token saw GLM listed and then "not
/// advertised by any subscription" (issue #657). Local only: it reads the
/// catalog Router already cached and never contacts z.ai.
pub(crate) fn unproven_request_for_listed_model(
    state: &crate::app_state::AppState,
    model: &crate::translation_core::Str,
    client: crate::translation_core::Maybe<ClientKind>,
) -> crate::translation_core::Maybe<String> {
    let provider = resolve(state).ok().flatten()?;
    let client = client?;
    // A client the plan does not permit is never shown its models, so for it
    // the model stays unknown (404), as `/api/models` says.
    let policy = provider_policy(&provider).ok()?;
    policy.authorize(client, &policy.subscriber_id).ok()?;
    let cached = state
        .provider_store
        .cached_provider_catalog(&provider.name)
        .ok()
        .flatten()
        .filter(|cached| cached.fingerprint == catalog_fingerprint(&provider))?;
    if !cached.models.iter().any(|candidate| candidate.id == model) {
        return None;
    }
    let client = client.canonical_name();
    Some(crate::translation_core::format!(
        "model '{model}' is served by the z.ai Coding Plan, which Router uses only for requests \
         whose headers match the token's {client} client binding and subscriber; this request \
         did not, so it was not sent to z.ai. Send it from that client (for example through \
         `router with`)"
    ))
}

/// Decide whether an automatic request may consult the z.ai catalog.
///
/// This is intentionally local-only: subscriber, client, protocol, and real
/// request evidence are checked before catalog discovery can contact z.ai.
pub(crate) fn authorize_automatic_discovery(
    state: &crate::app_state::AppState,
    claims: &crate::token::TokenClaims,
    headers: &axum::http::HeaderMap,
    protocol: ClientProtocol,
    path: &crate::translation_core::Str,
) -> bool {
    resolve(state).ok().flatten().is_some_and(|provider| {
        authorize_client_request(&provider, claims, headers, protocol, path).is_ok()
    })
}

/// Resolve the selected enabled Coding Plan provider from runtime state.
pub fn resolve(
    state: &crate::app_state::AppState,
) -> crate::translation_core::Outcome<crate::translation_core::Maybe<ResolvedProvider>, String> {
    let providers = state
        .provider_store
        .list()
        .map_err(|error| error.to_string())?;
    let mut enabled = providers
        .into_iter()
        .filter(|record| record.enabled && record.kind == ProviderKind::ZaiCodingPlan);
    let Some(record) = enabled.next() else {
        return Ok(None);
    };
    if enabled.next().is_some() {
        return Err("multiple personal z.ai Coding Plan credentials are enabled".into());
    }
    state
        .provider_store
        .resolve(&record.name)
        .map_err(|error| error.to_string())
}

fn client_claims(
    claims: &crate::token::TokenClaims,
) -> crate::translation_core::Outcome<(ClientKind, &crate::translation_core::Str), String> {
    crate::client_policy::bound_client(claims)
}

fn provider_policy(
    provider: &ResolvedProvider,
) -> crate::translation_core::Outcome<ZaiCodingPlanPolicy, String> {
    if provider.kind != ProviderKind::ZaiCodingPlan {
        return Err("selected credential is not z.ai Coding Plan".into());
    }
    ZaiCodingPlanPolicy::new(
        provider
            .subscriber_id
            .as_deref()
            .ok_or("z.ai Coding Plan has no subscriber")?,
        provider.intermediary_risk_acknowledged,
        &provider.unsupported_clients,
    )
}

fn authorize_client_request<'a>(
    provider: &ResolvedProvider,
    claims: &'a crate::token::TokenClaims,
    headers: &axum::http::HeaderMap,
    protocol: ClientProtocol,
    path: &crate::translation_core::Str,
) -> Result<(ClientKind, &'a str, bool), String> {
    let (client, principal) = client_claims(claims)?;
    if !crate::client_policy::request_evidence(client, protocol, path, headers) {
        return Err(crate::translation_core::format!(
            "request evidence does not match the token's {} client binding",
            client.canonical_name()
        ));
    }
    let policy = provider_policy(provider)?;
    policy.authorize(client, principal)?;
    let overridden = policy.is_unsupported_override(client);
    Ok((client, principal, overridden))
}

/// Authorize catalog discovery, returning the caller-specific exact registry.
pub fn authorize_catalog(
    provider: &ResolvedProvider,
    claims: &crate::token::TokenClaims,
    headers: &axum::http::HeaderMap,
    path: &crate::translation_core::Str,
) -> crate::translation_core::Outcome<(ClientKind, bool), String> {
    let (client, _, overridden) =
        authorize_client_request(provider, claims, headers, ClientProtocol::Catalog, path)?;
    Ok((client, overridden))
}

/// Authorize final dispatch and map the exact exposed id to its canonical id.
pub(crate) fn authorize_model(
    provider: &ResolvedProvider,
    live_models: &[LiveProviderModel],
    claims: &crate::token::TokenClaims,
    headers: &axum::http::HeaderMap,
    protocol: ClientProtocol,
    path: &crate::translation_core::Str,
    exposed_id: &crate::translation_core::Str,
) -> crate::translation_core::Outcome<(ClientKind, RegistryEntry, bool), String> {
    let (client, _, overridden) =
        authorize_client_request(provider, claims, headers, protocol, path)?;
    let mapping = live_registry_for_client(client, live_models)?
        .into_iter()
        .find(|entry| entry.exposed_id == exposed_id && entry.protocol == protocol)
        .ok_or_else(|| {
            crate::translation_core::format!("model '{exposed_id}' is not permitted for {client}")
        })?;
    Ok((client, mapping, overridden))
}

/// Check the documented quota endpoint without consuming inference tokens.
pub async fn credential_healthy(
    client: &reqwest::Client,
    provider: &ResolvedProvider,
) -> crate::translation_core::Outcome<(), String> {
    fetch_catalog(client, provider)
        .await
        .map(|_| ())
        .map_err(|error| error.to_string())
}

/// Live health for the enabled personal Coding Plan credential, when present.
///
/// The same authenticated non-inference live catalog gates catalogs and
/// dispatch, so every health surface reports the routing source of truth.
pub(crate) async fn configured_health(
    state: &crate::app_state::AppState,
) -> crate::translation_core::Maybe<bool> {
    let configured = match state.provider_store.list() {
        Ok(providers) => providers
            .iter()
            .any(|record| record.enabled && record.kind == ProviderKind::ZaiCodingPlan),
        Err(_) => {
            return (state.upstream_provider == crate::config::UpstreamProvider::ZaiCodingPlan)
                .then_some(false);
        }
    };
    if !configured {
        return None;
    }
    let Ok(Some(provider)) = resolve(state) else {
        return Some(false);
    };
    // z.ai keeps listing models for an account it refuses to serve (#657).
    if state.provider_store.exhaustion(&provider.name).is_some() {
        return Some(false);
    }
    Some(live_catalog(state, &provider).await.is_ok())
}

/// The refusal that marks the configured Coding Plan exhausted, recorded from
/// the last inference z.ai refused and cleared by the next one it serves.
pub(crate) fn recorded_exhaustion(
    state: &crate::app_state::AppState,
) -> crate::translation_core::Maybe<crate::zai_upstream_error::ZaiExhaustion> {
    let provider = resolve(state).ok().flatten()?;
    state.provider_store.exhaustion(&provider.name)
}

fn policy_error(
    surface: crate::metrics::Surface,
    message: &crate::translation_core::Str,
) -> axum::response::Response {
    crate::api_error::error_response_for_surface(
        surface,
        axum::http::StatusCode::FORBIDDEN,
        "permission_error",
        message,
    )
}

fn unavailable_error(
    surface: crate::metrics::Surface,
    message: &crate::translation_core::Str,
) -> axum::response::Response {
    crate::api_error::error_response_for_surface(
        surface,
        axum::http::StatusCode::SERVICE_UNAVAILABLE,
        "api_error",
        message,
    )
}

/// Enforce Coding Plan policy immediately before forwarding one request.
pub async fn forward(
    state: &crate::app_state::AppState,
    headers: &axum::http::HeaderMap,
    mut body: crate::translation_core::Json,
    incoming_path: &crate::translation_core::Str,
    protocol: ClientProtocol,
    surface: crate::metrics::Surface,
) -> axum::response::Response {
    let claims = match crate::proxy::authenticate_client(state, headers) {
        Ok(claims) => claims,
        Err(response) => return *response,
    };
    let Some(exposed_id) = body
        .get("model")
        .and_then(serde_json::Value::as_str)
        .map(str::to_string)
    else {
        return crate::api_error::error_response_for_surface(
            surface,
            axum::http::StatusCode::BAD_REQUEST,
            "invalid_request_error",
            "model is required for z.ai Coding Plan",
        );
    };
    if let Err(response) = crate::proxy::authorize_model_for_claims(
        state,
        &claims,
        &exposed_id,
        if protocol == ClientProtocol::AnthropicMessages {
            crate::api_error::ApiDialect::Anthropic
        } else {
            crate::api_error::ApiDialect::OpenAi
        },
    ) {
        return response;
    }
    let provider = match resolve(state) {
        Ok(Some(provider)) => provider,
        Ok(None) => return unavailable_error(surface, "z.ai Coding Plan is not enabled"),
        Err(error) => return unavailable_error(surface, &error),
    };
    if let Err(error) =
        authorize_client_request(&provider, &claims, headers, protocol, incoming_path)
    {
        return policy_error(surface, &error);
    }
    let live_models = match live_catalog(state, &provider).await {
        Ok(models) => models,
        Err(error) => return unavailable_error(surface, &error),
    };
    let (_, mapping, _) = match authorize_model(
        &provider,
        &live_models,
        &claims,
        headers,
        protocol,
        incoming_path,
        &exposed_id,
    ) {
        Ok(decision) => decision,
        Err(error) => return policy_error(surface, &error),
    };
    let routing_body = body.clone();
    let collect_anthropic = protocol == ClientProtocol::AnthropicMessages
        && !body
            .get("stream")
            .and_then(serde_json::Value::as_bool)
            .unwrap_or(false)
        && body
            .pointer("/thinking/type")
            .and_then(serde_json::Value::as_str)
            == Some("enabled");
    if collect_anthropic {
        body["stream"] = serde_json::Value::Bool(true);
    }
    body["model"] = serde_json::Value::String(mapping.canonical_id);
    let upstream_path = match protocol {
        ClientProtocol::AnthropicMessages => {
            format!("{ANTHROPIC_BASE_PATH}/v1/messages")
        }
        ClientProtocol::OpenAIChat | ClientProtocol::GeminiNative => {
            format!("{CHAT_BASE_PATH}/chat/completions")
        }
        ClientProtocol::OpenAIResponses => format!("{RESPONSES_BASE_PATH}/responses"),
        ClientProtocol::Catalog => {
            return policy_error(surface, "z.ai Coding Plan protocol adapter is unavailable");
        }
    };
    let response = crate::provider_proxy::forward_provider_at_routed(
        state,
        headers,
        body,
        &routing_body,
        crate::provider_proxy::ProviderForwardOptions {
            path: incoming_path,
            upstream_path: &upstream_path,
            surface,
            copy_anthropic_headers: protocol == ClientProtocol::AnthropicMessages,
            protocol,
            native_protocol: !matches!(
                protocol,
                ClientProtocol::GeminiNative | ClientProtocol::Catalog
            ),
        },
    )
    .await;
    if collect_anthropic {
        crate::anthropic_nonstream::collect_response(response, surface).await
    } else {
        response
    }
}

/// Enforce the Messages policy boundary, then fail closed because no exact,
/// non-inference z.ai counter is currently available.
pub fn count_tokens(
    state: &crate::app_state::AppState,
    headers: &axum::http::HeaderMap,
    path: &crate::translation_core::Str,
    body: &crate::translation_core::Json,
) -> axum::response::Response {
    let claims = match crate::proxy::authenticate_client(state, headers) {
        Ok(claims) => claims,
        Err(response) => return *response,
    };
    let Some(model) = body
        .get("model")
        .and_then(crate::translation_core::Json::as_str)
    else {
        return crate::api_error::error_response(
            axum::http::StatusCode::BAD_REQUEST,
            "invalid_request_error",
            "model is required for z.ai Coding Plan",
        );
    };
    if let Err(response) = crate::proxy::authorize_model_for_claims(
        state,
        &claims,
        model,
        crate::api_error::ApiDialect::Anthropic,
    ) {
        return response;
    }
    let provider = match resolve(state) {
        Ok(Some(provider)) => provider,
        Ok(None) => {
            return unavailable_error(
                crate::metrics::Surface::Anthropic,
                "z.ai Coding Plan is not enabled",
            );
        }
        Err(error) => return unavailable_error(crate::metrics::Surface::Anthropic, &error),
    };
    let Some(live_models) = state
        .provider_store
        .cached_provider_catalog(&provider.name)
        .ok()
        .flatten()
        .filter(|cached| {
            cached.fingerprint == catalog_fingerprint(&provider)
                && cached.error.is_none()
                && cached
                    .last_success
                    .is_some_and(|at| at.elapsed() < CATALOG_TTL)
        })
        .map(|cached| cached.models)
    else {
        return unavailable_error(
            crate::metrics::Surface::Anthropic,
            "z.ai model catalog must be refreshed before token counting",
        );
    };
    if let Err(error) = authorize_model(
        &provider,
        &live_models,
        &claims,
        headers,
        ClientProtocol::AnthropicMessages,
        path,
        model,
    ) {
        return policy_error(crate::metrics::Surface::Anthropic, &error);
    }
    crate::audit::record_authorised_request(
        state,
        &claims,
        crate::metrics::Surface::Anthropic,
        path,
        Some(body),
    );
    unavailable_error(
        crate::metrics::Surface::Anthropic,
        "exact token counting is unavailable for the selected route",
    )
}
