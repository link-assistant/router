//! Loopback inference only. No management routes, arbitrary upstream URLs or
//! forwarding of incoming headers. The session credential never leaves localhost.
use std::sync::Weak;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use axum::body::Body;
use axum::extract::State;
use axum::http::{HeaderMap, Method, StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use axum::{Json, Router};
use futures_util::StreamExt as _;
use serde_json::{Value, json};

use super::{AnyError, WithArgs, providers};
use crate::{anthropic_bridge, bridge_request, gemini_bridge, openai, responses};

pub(super) struct Session {
    token: String,
    client: reqwest::Client,
    routes: Vec<providers::Route>,
    default: String,
    remaining: AtomicU64,
    expires: Option<Instant>,
}

impl Session {
    pub(super) fn new(
        args: &WithArgs,
        client: reqwest::Client,
        token: String,
        routes: Vec<providers::Route>,
        default: String,
    ) -> Result<Self, AnyError> {
        let expires = if args.fixed_run_ttl {
            let seconds = u64::try_from(args.run_ttl_hours)?
                .checked_mul(3600)
                .ok_or("TTL overflow")?;
            Some(
                Instant::now()
                    .checked_add(Duration::from_secs(seconds))
                    .ok_or("TTL overflow")?,
            )
        } else {
            None
        };
        Ok(Self {
            client,
            token,
            routes,
            default,
            expires,
            remaining: AtomicU64::new(args.run_max_requests.unwrap_or(u64::MAX)),
        })
    }

    fn accepts(&self, headers: &HeaderMap) -> bool {
        if self.expires.is_some_and(|end| Instant::now() >= end) {
            return false;
        }
        let bearer = headers
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix("Bearer "));
        bearer == Some(self.token.as_str())
            || ["x-api-key", "x-goog-api-key"].iter().any(|name| {
                headers
                    .get(*name)
                    .is_some_and(|value| value.as_bytes() == self.token.as_bytes())
            })
    }

    fn catalog(&self, path: &str) -> Response {
        let data = self
            .routes
            .iter()
            .map(|route| {
                json!({
                    "object":"model", "type":"model", "id":route.id, "display_name":route.model,
                    "owned_by":route.provider.name, "name":format!("models/{}",route.id),
                    "supportedGenerationMethods":["generateContent","streamGenerateContent"]
                })
            })
            .collect::<Vec<_>>();
        if path.starts_with("/api/services/gemini/") {
            Json(json!({"models":data})).into_response()
        } else {
            Json(json!({"object":"list","data":data,"has_more":false})).into_response()
        }
    }

    fn request(&self, path: &str, body: Value) -> Result<Inference, Response> {
        let dialect = match path {
            "/api/services/openai/v1/chat/completions"
            | "/api/services/qwen/v1/chat/completions" => Dialect::Chat,
            "/api/services/anthropic/v1/messages" => Dialect::Messages,
            "/api/services/codex/v1/responses" | "/api/services/openai/v1/responses" => {
                Dialect::Responses
            }
            "/mcp" => Dialect::Mcp(body["id"].clone()),
            _ if path.starts_with("/api/services/gemini/")
                && (path.ends_with(":generateContent")
                    || path.ends_with(":streamGenerateContent")) =>
            {
                Dialect::Gemini
            }
            _ => return Err(StatusCode::NOT_FOUND.into_response()),
        };
        let id = match &dialect {
            Dialect::Gemini => path
                .rsplit_once("/models/")
                .and_then(|(_, tail)| tail.split_once(':'))
                .map(|(id, _)| id),
            Dialect::Mcp(_) => Some(self.default.as_str()),
            _ => body["model"].as_str(),
        };
        let route = self
            .routes
            .iter()
            .find(|r| Some(r.id.as_str()) == id)
            .ok_or_else(|| error(StatusCode::FORBIDDEN, "model outside this session"))?;
        let stream = body["stream"] == true || path.ends_with(":streamGenerateContent");
        let mut chat = dialect
            .translate(body, &route.model)
            .map_err(|why| error(StatusCode::BAD_REQUEST, &why))?;
        // Never allow an OpenAI extension to override the free route, use a
        // paid fallback or add billable plugin calls.
        let fields = chat
            .as_object_mut()
            .ok_or_else(|| StatusCode::BAD_REQUEST.into_response())?;
        fields.retain(|name, _| {
            matches!(
                name.as_str(),
                "messages"
                    | "temperature"
                    | "top_p"
                    | "tools"
                    | "tool_choice"
                    | "parallel_tool_calls"
                    | "max_tokens"
                    | "max_completion_tokens"
                    | "stop"
                    | "response_format"
                    | "reasoning_effort"
                    | "frequency_penalty"
                    | "presence_penalty"
                    | "seed"
                    | "stream_options"
            )
        });
        chat["model"] = json!(route.model);
        chat["stream"] = json!(stream && !matches!(dialect, Dialect::Gemini | Dialect::Mcp(_)));
        if route.provider.name == "aihorde" {
            if !matches!(dialect, Dialect::Mcp(_)) {
                return Err(error(
                    StatusCode::BAD_REQUEST,
                    "AI Horde serves text MCP calls only",
                ));
            }
            chat.as_object_mut().expect("chat object").remove("stream");
            chat["max_tokens"] = json!(512);
        }
        self.remaining
            .try_update(Ordering::Relaxed, Ordering::Relaxed, |n| n.checked_sub(1))
            .map_err(|_| {
                error(
                    StatusCode::TOO_MANY_REQUESTS,
                    "session request budget exhausted",
                )
            })?;
        Ok(Inference {
            request: route.provider.chat(&self.client, &chat),
            dialect,
            stream,
            id: route.id.clone(),
        })
    }
}

fn error(status: StatusCode, message: &str) -> Response {
    (status, Json(json!({"error":{"message":message}}))).into_response()
}

pub(super) fn router(session: Weak<Session>) -> Router {
    Router::new().fallback(handle).with_state(session)
}

async fn handle(
    State(active): State<Weak<Session>>,
    method: Method,
    uri: Uri,
    headers: HeaderMap,
    encoded: Body,
) -> Response {
    let Some(session) = active.upgrade() else {
        return StatusCode::GONE.into_response();
    };
    if !session.accepts(&headers) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    let path = uri.path();
    if method == Method::GET && path.ends_with("/models") {
        return session.catalog(path);
    }
    if method != Method::POST {
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }
    // Slow uploads must not keep the client session alive.
    drop(session);
    let codex = path == "/api/services/codex/v1/responses";
    let decoded = crate::encoded_request_body::read_native_json(&headers, encoded, 16 << 20, codex);
    let body = match decoded.await {
        Ok(parsed) => parsed.value,
        Err(response) => return response,
    };
    let Some(session) = active.upgrade() else {
        return StatusCode::GONE.into_response();
    };
    if !session.accepts(&headers) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    if path == "/mcp"
        && let Some(reply) = mcp(&body)
    {
        return reply;
    }
    let inference = session.request(path, body);
    drop(session);
    match inference {
        Ok(call) => call.send().await.unwrap_or_else(|_| {
            error(
                StatusCode::BAD_GATEWAY,
                "invalid response from free provider",
            )
        }),
        Err(reply) => reply,
    }
}

enum Dialect {
    Chat,
    Messages,
    Responses,
    Gemini,
    Mcp(Value),
}

impl Dialect {
    fn translate(&self, mut body: Value, model: &str) -> Result<Value, String> {
        match self {
            Self::Chat => Ok(body),
            Self::Messages => {
                // Claude includes a long device/account/session identifier.
                // The disposable gateway excludes it from every upstream
                // request, so do not project it onto the shorter Chat field.
                if let Some(metadata) = body.get_mut("metadata").and_then(Value::as_object_mut)
                    && metadata.get("user_id").is_some_and(Value::is_string)
                {
                    metadata.remove("user_id");
                }
                bridge_request::validate_anthropic_request(
                    &body,
                    bridge_request::BridgeTarget::Chat,
                )?;
                Ok(bridge_request::anthropic_to_chat_request(&body, model))
            }
            Self::Responses => {
                if let Some(reason) = bridge_request::untranslatable_responses_state(&body) {
                    return Err(reason);
                }
                let req: responses::OpenAIResponseRequest = serde_json::from_value(body)
                    .map_err(|_| "invalid Responses input".to_owned())?;
                if let Some(reason) = responses::untranslatable_tool_history(&req.input) {
                    return Err(reason);
                }
                Ok(bridge_request::anthropic_to_chat_request(
                    &responses::response_to_anthropic(&req),
                    model,
                ))
            }
            Self::Gemini => gemini_bridge::gemini_request_to_chat_checked(model, &body),
            Self::Mcp(_) => {
                let text = body["params"]["arguments"]["prompt"]
                    .as_str()
                    .ok_or("missing prompt")?;
                Ok(json!({"messages":[{"role":"user","content":text}]}))
            }
        }
    }
}

struct Inference {
    request: reqwest::RequestBuilder,
    stream: bool,
    id: String,
    dialect: Dialect,
}

impl Inference {
    async fn send(self) -> Result<Response, AnyError> {
        let upstream = self.request.send().await?;
        if !upstream.status().is_success() {
            crate::logging::event(format_args!(
                "temporary_model={} status={}",
                self.id,
                upstream.status()
            ));
            return Ok(error(upstream.status(), "free provider rejected request"));
        }
        if self.stream && !matches!(self.dialect, Dialect::Gemini | Dialect::Mcp(_)) {
            return Ok(stream_response(upstream, &self.id, &self.dialect));
        }
        let mut reply = providers::read_json(upstream, 16 << 20).await?;
        if !reply["choices"][0]["message"].is_object() {
            return Err("missing assistant message".into());
        }
        reply["model"] = json!(self.id);
        let value = match self.dialect {
            Dialect::Chat => reply,
            Dialect::Messages | Dialect::Responses => {
                let message =
                    anthropic_bridge::try_openai_json_to_anthropic_message(&reply, &self.id)?;
                if matches!(self.dialect, Dialect::Responses) {
                    responses::anthropic_to_response(&message, &self.id)
                } else {
                    message
                }
            }
            Dialect::Gemini => {
                let response = gemini_bridge::chat_to_gemini_response(&reply, &self.id);
                if self.stream {
                    return Ok((SSE, format!("data: {response}\n\n")).into_response());
                }
                response
            }
            Dialect::Mcp(id) => {
                let text = reply["choices"][0]["message"]["content"]
                    .as_str()
                    .ok_or("missing text")?;
                rpc(&id, json!({"content":[{"type":"text","text":text}]}))
            }
        };
        Ok(Json(value).into_response())
    }
}

const SSE: [(header::HeaderName, &str); 1] = [(header::CONTENT_TYPE, "text/event-stream")];

fn stream_response(upstream: reqwest::Response, id: &str, dialect: &Dialect) -> Response {
    if matches!(dialect, Dialect::Chat) {
        return (SSE, Body::from_stream(upstream.bytes_stream())).into_response();
    }
    let mut messages = crate::anthropic_stream::AnthropicStreamTranslator::new(id);
    let mut responses = matches!(dialect, Dialect::Responses)
        .then(|| openai::OpenAIStreamTranslator::new(openai::OpenAIStreamShape::Response, id));
    let stream = upstream
        .bytes_stream()
        .map(Some)
        .chain(futures_util::stream::once(async { None }))
        .map(move |chunk| -> Result<String, reqwest::Error> {
            let frames = match chunk {
                Some(part) => messages.push(&part?),
                None => messages.finish(),
            };
            Ok(responses.as_mut().map_or_else(
                || frames.concat(),
                |translator| translator.push(frames.concat().as_bytes()).concat(),
            ))
        });
    (SSE, Body::from_stream(stream)).into_response()
}

fn rpc(id: &Value, result: Value) -> Value {
    let mut reply = json!({"jsonrpc":"2.0","id":id});
    reply["result"] = result;
    reply
}

/// Cursor retains its own account. Only explicit MCP calls reach a free provider.
fn mcp(body: &Value) -> Option<Response> {
    let id = &body["id"];
    let result = match body["method"].as_str() {
        Some("initialize") => json!({
            "protocolVersion":"2025-03-26", "capabilities":{"tools":{}},
            "serverInfo":{"name":"link-assistant-router","version":crate::VERSION}
        }),
        Some("notifications/initialized") => return Some(StatusCode::ACCEPTED.into_response()),
        Some("ping") => json!({}),
        Some("tools/list") => json!({"tools":[{
            "name":"ask_router","description":"Send a prompt to the temporary Router free provider",
            "inputSchema":{"type":"object","properties":{"prompt":{"type":"string"}},"required":["prompt"]}
        }]}),
        Some("tools/call") if body["params"]["name"] == "ask_router" => return None,
        _ => {
            return Some(
                Json(json!({"jsonrpc":"2.0","id":id,"error":{
                    "code":-32601,"message":"Unknown method or tool"
                }}))
                .into_response(),
            );
        }
    };
    Some(Json(rpc(id, result)).into_response())
}
