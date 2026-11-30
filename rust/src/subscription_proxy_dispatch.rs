//! Account selection and the upstream send for subscription (Codex, Qwen)
//! requests, with opt-in pre-first-byte failover across the account pool
//! (issue #676).
//!
//! Codex model capacity rejections are retried on the selected account.
//! Other failures retain the established single replay after a `401` refresh. With
//! `POOL_FAILOVER=pre-first-byte` a `429`, `529`, retryable `5xx`, `401` or
//! transport error is answered by sending the same request on the next
//! eligible account, before any byte reaches the client. The loop honours the
//! same bounds as the Anthropic path: `POOL_FAILOVER_MAX_ATTEMPTS`,
//! `POOL_FAILOVER_BUDGET_SECS`, no other eligible account, a token-pinned
//! account, and a client that went away (axum drops the handler).

use std::time::Instant;

use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::Response;
use bytes::Bytes;
use serde_json::Value;

use super::{CodexResponsesMode, join_subscription_url, subscription_headers};
use crate::account_http::CookieMode;
use crate::accounts::{RoutingContext, UpstreamObservation};
use crate::metrics::Surface;
use crate::pool_failover::{RetryReason, classify_status};
use crate::proxy::{AppState, error_response, log_stop, note_failover, retry_after_duration};
use crate::subscription::{SubscriptionProvider, SubscriptionToken};
use crate::upstream_client::UpstreamSendError;

/// Everything one dispatch needs from the handler.
pub(super) struct CodexDispatch<'a> {
    pub state: &'a AppState,
    pub provider: SubscriptionProvider,
    pub headers: &'a HeaderMap,
    pub path: &'a str,
    pub surface: Surface,
    /// The normalized request body.
    pub body: &'a Value,
    /// The client's native bytes, when the request is forwarded natively.
    pub native_body: Option<crate::encoded_request_body::NativeBody>,
    pub native_protocol: bool,
    pub from_thinking_suffix: bool,
    pub responses_mode: CodexResponsesMode,
    pub emulated_output_limit: Option<u64>,
    pub validated: Option<&'a crate::model_routing::ValidatedSubscription>,
    pub context: RoutingContext,
    pub correlation_id: &'a str,
}

/// The upstream response the client will receive.
pub(super) struct Dispatched {
    pub response: crate::pool_response::PoolResponse,
    /// The account that produced it.
    pub account: String,
    pub base_url: String,
    pub bytes_sent: u64,
    pub emulated_output_limit: Option<u64>,
}

/// A selection failure: the response for a first attempt, the reason for a
/// later one.
struct SelectError {
    status: StatusCode,
    code: &'static str,
    message: String,
}

impl SelectError {
    fn new(status: StatusCode, code: &'static str, message: impl Into<String>) -> Self {
        Self {
            status,
            code,
            message: message.into(),
        }
    }
}

/// Select an account, send, and — with failover on — retry on another account
/// until a response can be relayed.
pub(super) async fn dispatch(request: CodexDispatch<'_>) -> Result<Dispatched, Response> {
    let state = request.state;
    let policy = crate::pool_failover::current();
    let router = state.account_router.as_ref();
    // A token-pinned account never falls back.
    let failover = router.is_some_and(crate::accounts::AccountRouter::failover_enabled)
        && request.context.pinned_account.is_none();
    let mut budget = crate::pool_retry::RetryBudget::new(router, failover, policy.max_attempts);
    let mut capacity_budget = crate::codex_capacity::RetryWindow::default();
    let max_attempts = budget.max_attempts;
    let deadline = policy.deadline(Instant::now());
    let encode = |value: &Value| {
        request.native_body.as_ref().map_or_else(
            || {
                serde_json::to_vec(value)
                    .map_err(|error| format!("failed to serialize request JSON: {error}"))
            },
            |native| native.encode(value),
        )
    };
    let payload = match encode(request.body) {
        Ok(bytes) => Bytes::from(bytes),
        Err(error) => {
            return Err(error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                "api_error",
                &error,
            ));
        }
    };
    // Reasoning items carry `encrypted_content` only the producing account
    // can read; a request moved to another account must leave them out.
    let mut stripped: Option<Bytes> = None;
    // The account whose encrypted reasoning the conversation history carries.
    let mut origin = router.and_then(|router| router.session_account(&request.context));
    let mut context = request.context.clone();
    let mut last: Option<Result<Dispatched, (String, String)>> = None;
    let mut attempt = 0;
    while attempt < max_attempts {
        if budget.round_full(&context) && !budget.next_round(router, &mut context, deadline).await {
            break;
        }
        if attempt > 0 && Instant::now() >= deadline {
            log_stop(state, request.correlation_id, attempt, "budget exhausted");
            break;
        }
        let (mut account, token) =
            match select_account(state, request.provider, request.validated, &context).await {
                Ok(selected) => selected,
                Err(error) => {
                    if budget.next_round(router, &mut context, deadline).await {
                        continue;
                    }
                    if attempt > 0 {
                        log_stop(state, request.correlation_id, attempt, &error.message);
                        break;
                    }
                    return Err(error_response(error.status, error.code, &error.message));
                }
            };
        attempt += 1;
        origin.get_or_insert_with(|| account.clone());
        // An already-bound account cannot move; do not send twice.
        if attempt > 1 && context.exclude.contains(&account) {
            log_stop(state, request.correlation_id, attempt, "no other account");
            break;
        }
        let history_account = origin.clone().or_else(|| context.exclude.first().cloned());
        let body = if failover
            && history_account
                .as_ref()
                .is_some_and(|origin| origin != &account)
        {
            if stripped.is_none() {
                let mut value = request.body.clone();
                let changed = crate::pool_failover::strip_codex_encrypted_reasoning(&mut value);
                stripped = Some(if changed {
                    encode(&value).map_or_else(|_| payload.clone(), Bytes::from)
                } else {
                    payload.clone()
                });
            }
            stripped.clone().unwrap_or_else(|| payload.clone())
        } else {
            payload.clone()
        };
        let base_url = state
            .subscription_base_url
            .clone()
            .unwrap_or_else(|| token.base_url(request.provider));
        let mut attempt_body = request.body.clone();
        if failover
            && history_account
                .as_ref()
                .is_some_and(|origin| origin != &account)
        {
            crate::pool_failover::strip_codex_encrypted_reasoning(&mut attempt_body);
        }
        let model = attempt_body
            .get("model")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        let protocol = if request.provider == SubscriptionProvider::Codex {
            crate::thinking::ThinkingProtocol::Codex
        } else if request.path.ends_with("/chat/completions") {
            crate::thinking::ThinkingProtocol::Qwen
        } else {
            crate::thinking::ThinkingProtocol::OpenAIResponses
        };
        let origin =
            if request.native_protocol && protocol == crate::thinking::ThinkingProtocol::Qwen {
                protocol
            } else {
                match request.surface {
                    Surface::Anthropic => crate::thinking::ThinkingProtocol::Anthropic,
                    Surface::OpenAIChat => crate::thinking::ThinkingProtocol::OpenAIChat,
                    Surface::OpenAIResponses => crate::thinking::ThinkingProtocol::OpenAIResponses,
                }
            };
        let changed = crate::thinking::apply_for_account(
            state,
            &mut attempt_body,
            &model,
            request.provider,
            &account,
            &base_url,
            protocol,
            origin,
            request.from_thinking_suffix,
        )
        .map_err(|reason| {
            error_response(StatusCode::BAD_REQUEST, "invalid_request_error", &reason)
        })?;
        let body = if changed {
            Bytes::from(encode(&attempt_body).map_err(|reason| {
                error_response(StatusCode::INTERNAL_SERVER_ERROR, "api_error", &reason)
            })?)
        } else {
            body
        };
        let bytes_sent = body.len() as u64;
        let codex = request.provider == SubscriptionProvider::Codex
            && request.path.ends_with("/responses")
            && !crate::account_policy_scope::active();
        let send = |token| async {
            let (response, token) = crate::runtime_config::egress::destination(
                request.provider.as_str(),
                request.emulated_output_limit,
                send_attempt(&request, &account, token, &base_url, body.clone()),
            )
            .await?;
            let emulated_output_limit = response
                .extensions()
                .get::<crate::runtime_config::egress::CodexOutputLimit>()
                .map_or(request.emulated_output_limit, |limit| limit.0);
            let probe = failover
                && response.status().is_success()
                && (request.provider == SubscriptionProvider::Codex
                    || response
                        .headers()
                        .get("content-type")
                        .and_then(|value| value.to_str().ok())
                        .is_some_and(|value| value.contains("text/event-stream")));
            let prepared = if codex {
                crate::pool_response::PoolResponse::prepare_codex(response, probe, true).await
            } else {
                crate::pool_response::PoolResponse::prepare(response, probe).await
            };
            let (response, prefix) = prepared.map_err(UpstreamSendError::Egress)?;
            Ok::<_, UpstreamSendError>((response, (prefix, emulated_output_limit), token))
        };
        let attempt_outcome = async {
            if codex {
                crate::codex_capacity::retry_http(&mut capacity_budget, token, send).await
            } else {
                send(token)
                    .await
                    .map(|(response, metadata, _)| (response, metadata))
            }
        };
        let outcome = if failover && attempt > 1 {
            let bounded =
                tokio::time::timeout_at(tokio::time::Instant::from_std(deadline), attempt_outcome)
                    .await;
            let Ok(outcome) = bounded else {
                log_stop(state, request.correlation_id, attempt, "budget exhausted");
                break;
            };
            outcome
        } else {
            attempt_outcome.await
        };
        let (mut response, (peeked, emulated_output_limit)) = match outcome {
            Ok(response) => response,
            Err(UpstreamSendError::PayloadRule(reason)) => {
                return Err(transport_error(&request, Some(&account), reason));
            }
            Err(error) => {
                let error = error.to_string();
                if failover && attempt < max_attempts {
                    note_failover(
                        state,
                        request.correlation_id,
                        attempt,
                        Some(&account),
                        RetryReason::Transport,
                    );
                    context.exclude.push(account.clone());
                    // A vendor reply (with its Retry-After) beats a later
                    // connection failure as the answer to relay.
                    if !matches!(last, Some(Ok(_))) {
                        last = Some(Err((account, error)));
                    }
                    continue;
                }
                if let Some(Ok(dispatched)) = last {
                    return Ok(dispatched);
                }
                return Err(transport_error(&request, Some(&account), &error));
            }
        };
        if let Some(actual) = crate::account_policy_scope::account() {
            account = actual;
        }
        let status = response.status().as_u16();
        if !crate::account_policy_scope::active()
            && let Some(router) = router
        {
            router.observe_upstream(&UpstreamObservation {
                account: &account,
                model: context.model.as_deref(),
                status,
                headers: response.headers(),
                body: &peeked,
                retry_after: retry_after_duration(response.headers()),
            });
        }
        if let Some(router) = router {
            response = response.observe(crate::pool_stream_limits::StreamLimits::new(
                router.clone(),
                account.clone(),
                context.model.clone(),
            ));
        }
        let dispatched = Dispatched {
            response,
            account,
            base_url,
            bytes_sent,
            emulated_output_limit,
        };
        match classify_status(status) {
            Some(reason) if failover && attempt < max_attempts => {
                note_failover(
                    state,
                    request.correlation_id,
                    attempt,
                    Some(&dispatched.account),
                    reason,
                );
                context.exclude.push(dispatched.account.clone());
                // Dropping an earlier failure closes its connection.
                last = Some(Ok(dispatched));
            }
            _ => return Ok(dispatched),
        }
    }
    match last {
        Some(Ok(dispatched)) => Ok(dispatched),
        Some(Err((account, error))) => Err(transport_error(&request, Some(&account), &error)),
        None => Err(error_response(
            StatusCode::SERVICE_UNAVAILABLE,
            "account_unavailable",
            "no subscription account could serve the request",
        )),
    }
}

/// Send one attempt on `account`, replaying it once with a refreshed token
/// when the vendor rejects an unexpired one, and record the credential
/// evidence for the response.
async fn send_attempt(
    request: &CodexDispatch<'_>,
    account: &str,
    token: SubscriptionToken,
    base_url: &str,
    body: Bytes,
) -> Result<(reqwest::Response, SubscriptionToken), UpstreamSendError> {
    let state = request.state;
    let provider = request.provider;
    crate::account_policy_scope::credential(account, &token);
    let upstream_url = join_subscription_url(provider, base_url, request.path);
    let custom_base_url = state.subscription_base_url.is_some();
    let shared_client =
        crate::upstream_client::subscription_client(&state.client, provider, custom_base_url);
    // A pooled account sends on its own connections, with its own Cloudflare
    // cookies and through its own egress proxy (issue #678).
    let cookies = if provider == SubscriptionProvider::Codex && !custom_base_url {
        CookieMode::CodexCloudflare
    } else {
        CookieMode::None
    };
    let router = state.account_router.as_ref();
    let upstream_client =
        crate::account_http::pooled_client(router, Some(account), shared_client, cookies)
            .map_err(UpstreamSendError::Egress)?;
    let refresh_client =
        crate::account_http::pooled_client(router, Some(account), &state.client, CookieMode::None)
            .map_err(UpstreamSendError::Egress)?;
    let upstream_client = &upstream_client;
    let build_request = |token: &SubscriptionToken| {
        let mut builder = upstream_client.post(upstream_url.clone());
        if request.native_protocol {
            let mut native_headers =
                crate::proxy::native_request_headers(request.headers, &token.access_token);
            if provider == SubscriptionProvider::Codex
                && let Some(account_id) = token.account_id.as_deref()
                && let Ok(value) = HeaderValue::from_str(account_id)
            {
                native_headers.insert("chatgpt-account-id", value);
            }
            builder = builder.headers(native_headers);
        } else {
            builder = builder
                .header("content-type", "application/json")
                .header("authorization", format!("Bearer {}", token.access_token));
            if let Some(request_id) = crate::proxy::translated_request_id(request.headers) {
                builder = builder.header("x-request-id", request_id);
            }
            for (name, value) in subscription_headers(provider, token, request.responses_mode) {
                builder = builder.header(name, value);
            }
        }
        builder.body(body.clone())
    };
    let mut response = state
        .request_log
        .send_upstream(
            request.correlation_id,
            upstream_client,
            build_request(&token),
        )
        .await?;
    // Evidence must name the credential that produced the final upstream
    // response. A successful reactive retry replaces this below.
    let mut evidence_token = Some(token.clone());
    // A validated automatic route owns one account/catalog decision for the
    // whole request. Its 401 is returned unchanged: the ordinary recovery
    // ladder could adopt a different account that appeared after validation.
    // A non-validated pinned route keeps the established reactive refresh.
    // A `401` is the vendor disproving the token's own `exp` claim: it may have
    // invalidated the access token early, and the stored expiry is no evidence
    // to the contrary. Refresh and replay the request exactly once, so a
    // recoverable credential is not reported as dead (issue #205).
    if request.validated.is_none()
        && crate::account_policy_scope::reactive_refresh_allowed(account)
        && response.status() == reqwest::StatusCode::UNAUTHORIZED
        && let Some(refreshed) = state
            .subscription_cache
            .refresh_rejected(
                &refresh_client,
                provider,
                account,
                token.clone(),
                crate::operation_context::now().timestamp_millis(),
            )
            .await
    {
        crate::account_policy_scope::credential(account, &refreshed);
        tracing::info!(
            "{provider} rejected an unexpired access token; retrying once with a refreshed one"
        );
        match state
            .request_log
            .send_upstream(
                request.correlation_id,
                upstream_client,
                build_request(&refreshed),
            )
            .await
        {
            // Only one retry: a second 401 is surfaced rather than looped.
            Ok(retried) => {
                response = retried;
                evidence_token = Some(refreshed);
            }
            Err(error @ UpstreamSendError::PayloadRule(_)) => return Err(error),
            Err(error) => {
                tracing::warn!("{provider} retry after refresh failed: {error}");
                // B produced no HTTP status. The retained A response is still
                // returned to the caller, but its verdict was superseded by
                // the successful rotation and must not be attributed to B.
                evidence_token = None;
            }
        }
    }
    if !crate::account_policy_scope::active()
        && let Some(evidence_token) = evidence_token.as_ref()
    {
        state
            .subscription_cache
            .record_status_for_credential(
                provider,
                account,
                evidence_token,
                response.status().as_u16(),
            )
            .await;
    }
    Ok((response, evidence_token.unwrap_or(token)))
}

fn transport_error(request: &CodexDispatch<'_>, account: Option<&str>, error: &str) -> Response {
    request
        .state
        .metrics
        .record_request(request.surface, 502, account);
    error_response(
        StatusCode::BAD_GATEWAY,
        "api_error",
        &format!(
            "{} subscription upstream request failed: {error}",
            request.provider
        ),
    )
}

/// Pick the account for one attempt and return it with a token ready to send.
async fn select_account(
    state: &AppState,
    provider: SubscriptionProvider,
    validated: Option<&crate::model_routing::ValidatedSubscription>,
    context: &RoutingContext,
) -> Result<(String, SubscriptionToken), SelectError> {
    let selected = if let Some(validated) = validated {
        let selected = validated
            .for_dispatch_with_context(state, context)
            .await
            .map_err(|error| {
                SelectError::new(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "authentication_error",
                    error,
                )
            })?;
        // Automatic model routing already refreshed and validated this exact
        // token. Refreshing again here could adopt a credential that appeared
        // after catalog validation, recreating the account-crossing race.
        return Ok((selected.name, selected.token));
    } else if let Some(router) = state.account_router.as_ref() {
        router
            .select_subscription_where_authoritative(context, &state.subscription_cache, |_| true)
            .await
            .map_err(|error| {
                SelectError::new(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "account_unavailable",
                    error.to_string(),
                )
            })?
    } else {
        let Some(reader) = state.subscription_reader.as_ref() else {
            return Err(SelectError::new(
                StatusCode::INTERNAL_SERVER_ERROR,
                "api_error",
                "subscription credentials reader is not configured",
            ));
        };
        state
            .subscription_cache
            .register_reader(crate::credential_recovery_store::PRIMARY_ACCOUNT, reader);
        let Ok(Some(disk_token)) = state
            .subscription_cache
            .load_authoritative(provider, crate::credential_recovery_store::PRIMARY_ACCOUNT)
            .await
        else {
            return Err(SelectError::new(
                StatusCode::BAD_GATEWAY,
                "authentication_error",
                format!("failed to read {provider} subscription credentials"),
            ));
        };
        crate::accounts::SelectedSubscriptionAccount {
            name: "primary".to_string(),
            token: disk_token,
        }
    };
    // Pinned routing performs its ordinary serving-path refresh here, through
    // the account's own egress.
    let client = crate::account_http::pooled_client(
        state.account_router.as_ref(),
        Some(&selected.name),
        &state.client,
        CookieMode::None,
    )
    .map_err(|error| {
        SelectError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "account_unavailable",
            error,
        )
    })?;
    let token = state
        .subscription_cache
        .get_fresh_loaded(
            &client,
            provider,
            &selected.name,
            selected.token,
            crate::operation_context::now().timestamp_millis(),
        )
        .await
        .map_err(|error| {
            SelectError::new(
                StatusCode::SERVICE_UNAVAILABLE,
                "authentication_error",
                error,
            )
        })?;
    Ok((selected.name, token))
}
