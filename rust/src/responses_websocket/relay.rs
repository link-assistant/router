use std::collections::HashSet;

use axum::extract::ws::{CloseFrame, Message, WebSocket};
use axum::http::{HeaderMap, StatusCode};
use futures_util::{SinkExt, StreamExt};
use serde_json::Value;
use tokio_tungstenite::tungstenite;

use super::{
    AppState, MAX_CONNECTION_AGE, MAX_NAMED_STREAMS, Surface, UpstreamTarget,
    capacity::SocketCapacity, downstream_to_upstream, fail_and_close, reserve_turn,
    session::payload_rule_error, target_state, thinking_controls, tracking::TurnTracking,
    upstream_to_downstream, validate_stream_id, websocket_error,
};
use crate::output_limit::ResponsesFrame;

#[allow(clippy::too_many_arguments)]
pub(super) async fn relay<S>(
    state: &AppState,
    headers: &HeaderMap,
    initial_claims: &crate::token::TokenClaims,
    correlation: &str,
    path: &str,
    target: &UpstreamTarget,
    named_streams: &mut HashSet<String>,
    tracking: &mut TurnTracking,
    mut downstream: WebSocket,
    mut upstream: tokio_tungstenite::WebSocketStream<S>,
    mut privacy: Option<crate::sensitive_data::WebSocketPrivacy>,
    mut capacity: Option<SocketCapacity>,
    mut record: Option<crate::websocket_record::SessionRecord>,
) where
    S: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin,
{
    let connection_limit = tokio::time::sleep(MAX_CONNECTION_AGE);
    tokio::pin!(connection_limit);
    loop {
        let wake = capacity.as_ref().and_then(SocketCapacity::wake);
        tokio::select! {
            biased;
            () = &mut connection_limit => {
                let error = websocket_error(
                    StatusCode::BAD_REQUEST,
                    "invalid_request_error",
                    "websocket_connection_limit_reached",
                    "Responses websocket connection limit reached (60 minutes). Create a new websocket connection to continue.",
                    None,
                    None,
                );
                let _ = downstream.send(Message::Text(error.to_string().into())).await;
                let _ = downstream.send(Message::Close(Some(CloseFrame { code: 1000, reason: "connection lifetime reached".into() }))).await;
                if let Some(record) = &mut record {
                    record.end("connection_lifetime_reached");
                }
                let _ = upstream.close(None).await;
                break;
            }
            () = wait_for_capacity(wake) => {
                if let Some(capacity) = &mut capacity {
                    if let Some(request) = capacity.replay() {
                        let request = tungstenite::Message::Text(request);
                        if let Some(record) = &mut record {
                            record.client(&request);
                        }
                        if upstream.send(request).await.is_err() {
                            break;
                        }
                    } else if !forward_buffered(&mut downstream, tracking, &mut privacy, capacity.release()).await {
                        break;
                    }
                }
            }
            client_message = downstream.next() => {
                let Some(Ok(mut message)) = client_message else {
                    if let Some(record) = &mut record {
                        record.end("client_disconnected");
                    }
                    let _ = upstream.close(None).await;
                    break;
                };
                if privacy.is_some() {
                    let Some(filtered) = crate::sensitive_data::private_control(&mut downstream, message).await else {
                        continue;
                    };
                    if matches!(filtered, Message::Binary(_)) {
                        let _ = downstream.send(Message::Close(Some(CloseFrame {
                            code: 1003,
                            reason: "sensitive data protection requires JSON events".into(),
                        }))).await;
                        let _ = upstream.close(None).await;
                        break;
                    }
                    message = filtered;
                }
                if matches!(message, Message::Binary(_))
                    && state.request_log.runtime_config().is_some_and(|config| !config.rules().is_empty())
                {
                    let error = payload_rule_error("runtime payload rules require JSON events", None);
                    fail_and_close(&mut downstream, error, 1003).await;
                    let _ = upstream.close(None).await;
                    break;
                }
                let mut create = None;
                if let Message::Text(text) = &message {
                    let bytes = text.as_bytes();
                    let mut value = match serde_json::from_slice::<Value>(bytes) {
                        Ok(value) if value.is_object() => value,
                        _ => {
                            let error = websocket_error(
                                StatusCode::BAD_REQUEST,
                                "invalid_request_error",
                                "invalid_websocket_event",
                                "WebSocket messages must be JSON objects",
                                None,
                                None,
                            );
                            let _ = downstream.send(Message::Text(error.to_string().into())).await;
                            continue;
                        }
                    };
                    if crate::geolocation::sanitize(
                        &mut value,
                        crate::geolocation::shares_geolocation(headers),
                    ) {
                        message = Message::Text(value.to_string().into());
                    }
                    if let Some(policy) = &mut privacy {
                        let Ok(protected) = policy.scan_event(value).await else {
                            let _ = downstream.send(Message::Close(Some(CloseFrame {
                                code: 1008,
                                reason: "sensitive data scan rejected".into(),
                            }))).await;
                            let _ = upstream.close(None).await;
                            break;
                        };
                        value = protected;
                        message = Message::Text(value.to_string().into());
                    }
                    if value.get("type").and_then(Value::as_str) == Some("response.create") {
                        match crate::thinking::normalize_request(&mut value, crate::thinking::ThinkingProtocol::OpenAIResponses) {
                            Ok(true) => message = Message::Text(value.to_string().into()),
                            Ok(false) => {},
                            Err(reason) => {
                                let error = websocket_error(StatusCode::BAD_REQUEST, "invalid_request_error", "invalid_thinking_config", &reason, Some("model"), None);
                                let _ = downstream.send(Message::Text(error.to_string().into())).await;
                                continue;
                            }
                        }

                        let lane = match validate_stream_id(&value) {
                            Ok(lane) => lane,
                            Err(error) => {
                                let _ = downstream.send(Message::Text(error.to_string().into())).await;
                                continue;
                            }
                        };
                        if let Some(lane_name) = lane.as_ref()
                            && !named_streams.contains(lane_name)
                            && named_streams.len() >= MAX_NAMED_STREAMS
                        {
                            let error = websocket_error(
                                StatusCode::BAD_REQUEST,
                                "invalid_request_error",
                                "websocket_stream_limit_reached",
                                "This WebSocket connection has reached its maximum number of distinct stream IDs (32). Reuse an existing stream_id or open a new WebSocket connection.",
                                Some("stream_id"),
                                Some(lane_name),
                            );
                            let _ = downstream.send(Message::Text(error.to_string().into())).await;
                            continue;
                        }
                        let claims = match crate::proxy::authenticate_client_error(state, headers) {
                            Ok(claims) if claims.sub == initial_claims.sub => claims,
                            Ok(_) => {
                                let error = websocket_error(
                                    StatusCode::FORBIDDEN,
                                    "authentication_error",
                                    "connection_identity_changed",
                                    "the Router client identity changed during the WebSocket connection",
                                    None,
                                    lane.as_deref(),
                                );
                                fail_and_close(&mut downstream, error, 1008).await;
                                let _ = upstream.close(None).await;
                                break;
                            }
                            Err(error) => {
                                let event = websocket_error(
                                    error.status,
                                    "authentication_error",
                                    "authentication_failed",
                                    &error.message,
                                    None,
                                    lane.as_deref(),
                                );
                                fail_and_close(&mut downstream, event, 1008).await;
                                let _ = upstream.close(None).await;
                                break;
                            }
                        };
                        let model = value.get("model").and_then(Value::as_str).unwrap_or_default();
                        let Ok(policy) = crate::proxy::model_policy_for_claims(state, &claims)
                        else {
                            let denied =
                                crate::model_contract::ModelAccessError::policy_unavailable(model);
                            let error = websocket_error(
                                StatusCode::SERVICE_UNAVAILABLE,
                                "api_error",
                                &denied.code,
                                &denied.to_string(),
                                Some("model"),
                                lane.as_deref(),
                            );
                            let _ = downstream.send(Message::Text(error.to_string().into())).await;
                            continue;
                        };
                        if model.is_empty() && !policy.allowed_models.is_empty() {
                            let error = websocket_error(
                                StatusCode::BAD_REQUEST,
                                "invalid_request_error",
                                "model_required",
                                "a pinned credential requires an explicit model",
                                Some("model"),
                                lane.as_deref(),
                            );
                            let _ = downstream.send(Message::Text(error.to_string().into())).await;
                            continue;
                        }
                        if !policy.permits(model) {
                            let denied =
                                crate::model_contract::ModelAccessError::new(model, &policy);
                            let error = websocket_error(
                                StatusCode::FORBIDDEN,
                                "permission_error",
                                &denied.code,
                                &denied.to_string(),
                                Some("model"),
                                lane.as_deref(),
                            );
                            let _ = downstream.send(Message::Text(error.to_string().into())).await;
                            continue;
                        }
                        if model.is_empty() || !target.allowed_models.iter().any(|candidate| candidate == model) {
                            let error = websocket_error(
                                StatusCode::BAD_REQUEST,
                                "invalid_request_error",
                                "websocket_model_mismatch",
                                "the requested model is not available from this connection's bound provider account",
                                Some("model"),
                                lane.as_deref(),
                            );
                            let _ = downstream.send(Message::Text(error.to_string().into())).await;
                            continue;
                        }
                        let model = model.to_string();
                        match thinking_controls::apply_for_target(state, target, &mut value) {
                            Ok(true) => message = Message::Text(value.to_string().into()),
                            Ok(false) => {},
                            Err(error) => {
                                let _ = downstream.send(Message::Text(error.to_string().into())).await;
                                continue;
                            }
                        }
                        let output_limit = match crate::runtime_config::egress::websocket(
                            state, correlation, headers, &claims, target.provider, &target.url, &mut value,
                        ) {
                            Ok((changed, limit)) => {
                                if changed {
                                    message = Message::Text(value.to_string().into());
                                }
                                limit
                            }
                            Err(reason) => {
                                let error = payload_rule_error(reason, lane.as_deref());
                                let _ = downstream.send(Message::Text(error.to_string().into())).await;
                                continue;
                            }
                        };
                        let tracker = match reserve_turn(state, &claims, &value, target) {
                            Ok(tracker) => tracker,
                            Err(error) => {
                                let _ = downstream.send(Message::Text(error.to_string().into())).await;
                                continue;
                            }
                        };
                        crate::audit::record_authorised_request_with_resolved_model(
                            &target_state(state, target),
                            &claims,
                            Surface::OpenAIResponses,
                            path,
                            Some(&value),
                            Some(&model),
                        );
                        if let Some(lane_name) = lane.as_ref() {
                            named_streams.insert(lane_name.clone());
                        }
                        create = Some(lane.clone());
                        tracking.push(lane, tracker, target, &value, output_limit);
                    }
                }
                let closes = matches!(message, Message::Close(_));
                let upstream_message = downstream_to_upstream(message);
                if let Some(capacity) = &mut capacity {
                    let frames = match (&upstream_message, create) {
                        (tungstenite::Message::Text(text), Some(lane)) => capacity.start(lane, text.clone()),
                        (tungstenite::Message::Text(_) | tungstenite::Message::Binary(_), _) => capacity.release(),
                        _ => Vec::new(),
                    };
                    if !forward_buffered(&mut downstream, tracking, &mut privacy, frames).await {
                        break;
                    }
                }
                if let Some(record) = &mut record {
                    record.client(&upstream_message);
                }
                if upstream.send(upstream_message).await.is_err() || closes {
                    break;
                }
            }
            upstream_message = upstream.next() => {
                if !matches!(&upstream_message, Some(Ok(tungstenite::Message::Text(_) | tungstenite::Message::Ping(_) | tungstenite::Message::Pong(_))))
                    && let Some(capacity) = &mut capacity
                    && !forward_buffered(&mut downstream, tracking, &mut privacy, capacity.release()).await
                {
                    break;
                }
                let Some(upstream_message) = upstream_message else {
                    if let Some(record) = &mut record {
                        record.end("upstream_disconnected");
                    }
                    let _ = downstream.send(Message::Close(Some(CloseFrame { code: 1011, reason: "upstream disconnected".into() }))).await;
                    break;
                };
                let message = match upstream_message {
                    Ok(message) => message,
                    Err(error) => {
                        if let Some(record) = &mut record {
                            record.end("upstream_error");
                        }
                        let event = websocket_error(
                            StatusCode::BAD_GATEWAY,
                            "api_error",
                            "websocket_upstream_error",
                            &format!("upstream WebSocket failed: {error}"),
                            None,
                            None,
                        );
                        let _ = downstream.send(Message::Text(event.to_string().into())).await;
                        let _ = downstream.send(Message::Close(Some(CloseFrame { code: 1011, reason: "upstream WebSocket failed".into() }))).await;
                        break;
                    }
                };
                if let Some(record) = &mut record {
                    record.upstream(&message);
                }
                if let Some(capacity) = &mut capacity
                    && let tungstenite::Message::Text(text) = message
                {
                    if !forward_buffered(&mut downstream, tracking, &mut privacy, capacity.observe(text)).await {
                        break;
                    }
                } else if !forward_message(&mut downstream, tracking, &mut privacy, message).await {
                    break;
                }
            }
        }
    }
}

async fn wait_for_capacity(ready: Option<tokio::time::Instant>) {
    if let Some(ready) = ready {
        tokio::time::sleep_until(ready).await;
    } else {
        std::future::pending::<()>().await;
    }
}

async fn forward_buffered(
    downstream: &mut WebSocket,
    tracking: &mut TurnTracking,
    privacy: &mut Option<crate::sensitive_data::WebSocketPrivacy>,
    frames: Vec<tungstenite::Utf8Bytes>,
) -> bool {
    for frame in frames {
        if !forward_message(
            downstream,
            tracking,
            privacy,
            tungstenite::Message::Text(frame),
        )
        .await
        {
            return false;
        }
    }
    true
}

async fn forward_message(
    downstream: &mut WebSocket,
    tracking: &mut TurnTracking,
    privacy: &mut Option<crate::sensitive_data::WebSocketPrivacy>,
    mut message: tungstenite::Message,
) -> bool {
    let mut terminal = None;
    if let tungstenite::Message::Text(text) = &message
        && let Ok(mut value) = serde_json::from_slice::<Value>(text.as_bytes())
    {
        match tracking.observe(&mut value, text.as_bytes()) {
            ResponsesFrame::Forward => {}
            ResponsesFrame::Omit => return true,
            ResponsesFrame::Rewrite => {
                message = tungstenite::Message::Text(value.to_string().into());
            }
            ResponsesFrame::Exhausted { delta, incomplete } => {
                if delta {
                    message = tungstenite::Message::Text(value.to_string().into());
                    terminal = Some(incomplete);
                } else {
                    message = tungstenite::Message::Text(incomplete.to_string().into());
                }
            }
        }
    }
    let closes = matches!(message, tungstenite::Message::Close(_));
    let message = match (message, privacy.as_mut()) {
        (tungstenite::Message::Text(text), Some(policy)) => {
            Message::Text(policy.restore_event(text.as_str()).into())
        }
        (message, _) => upstream_to_downstream(message),
    };
    if downstream.send(message).await.is_err() || closes {
        return false;
    }
    if let Some(terminal) = terminal {
        let mut text = terminal.to_string();
        if let Some(policy) = privacy {
            text = policy.restore_event(&text);
        }
        return downstream.send(Message::Text(text.into())).await.is_ok();
    }
    true
}
