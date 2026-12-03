//! Report the amount produced by the same settlement that updates the token store.

use std::sync::{Arc, Mutex, OnceLock};

use axum::body::{Body, BodyDataStream, Bytes};
use axum::extract::Request;
use axum::http::{HeaderValue, Method, header};
use axum::middleware::Next;
use axum::response::Response;
use bytes::BytesMut;
use futures_util::StreamExt;
use serde_json::Value;

use crate::token_budget::microusd_to_usd;

const COST_HEADER: &str = "x-router-cost-usd";
const MAX_SSE_BLOCK: usize = 1024 * 1024;
const MAX_JSON_BODY: usize = 32 * 1024 * 1024;
const USAGE_FIELDS: [&str; 5] = [
    "/usage",
    "/response/usage",
    "/usageMetadata",
    "/response/usageMetadata",
    "/message/usage",
];

#[derive(Clone)]
pub(crate) struct Receipt(Arc<ReceiptState>);

struct ReceiptState {
    priced: bool,
    settled: OnceLock<Option<u64>>,
}

tokio::task_local! {
    static REQUEST_RECEIPT: Arc<Mutex<Option<Receipt>>>;
}

impl Receipt {
    pub(crate) fn for_admission(priced: bool) -> Option<Self> {
        REQUEST_RECEIPT
            .try_with(|active| {
                let receipt = Self(Arc::new(ReceiptState {
                    priced,
                    settled: OnceLock::new(),
                }));
                *active.lock().expect("receipt lock poisoned") = Some(receipt.clone());
                receipt
            })
            .ok()
    }

    pub(crate) fn record(&self, cost: Option<u64>) {
        let _ = self.0.settled.set(cost);
    }

    fn amount(&self) -> Option<u64> {
        self.0.settled.get().copied().flatten()
    }
}

pub(crate) async fn report_cost(request: Request, next: Next) -> Response {
    if request.method() != Method::POST {
        return next.run(request).await;
    }
    // Image completion events include the image itself alongside its usage.
    let sse_limit = if request.uri().path().contains("/images/") {
        MAX_JSON_BODY
    } else {
        MAX_SSE_BLOCK
    };
    let active = Arc::new(Mutex::new(None));
    let mut response = REQUEST_RECEIPT
        .scope(active.clone(), next.run(request))
        .await;
    response.headers_mut().remove(COST_HEADER);
    let Some(receipt) = active.lock().expect("receipt lock poisoned").take() else {
        return response;
    };
    if !response.status().is_success()
        || !crate::request_log::body_is_inspectable(response.headers())
    {
        return response;
    }

    let media = response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .map(str::trim);
    if media.is_some_and(|media| media.eq_ignore_ascii_case("text/event-stream")) {
        let (mut parts, body) = response.into_parts();
        parts.headers.remove(header::CONTENT_LENGTH);
        return Response::from_parts(parts, cost_stream(body, receipt, sse_limit));
    }

    let json = media.is_some_and(|media| {
        media.eq_ignore_ascii_case("application/json") || media.ends_with("+json")
    });
    if receipt.0.priced && receipt.0.settled.get().is_none() && json {
        // Some native JSON relays expose a body stream. Read it to settlement
        // before sending the headers, preserving the original response bytes.
        let (parts, body) = response.into_parts();
        response = Response::from_parts(parts, buffer_json(body, MAX_JSON_BODY).await);
    }
    if let Some(cost) = receipt.amount() {
        let value = HeaderValue::from_str(&microusd_to_usd(cost).to_string())
            .expect("a finite USD amount is a valid header value");
        response.headers_mut().insert(COST_HEADER, value);
    }
    response
}

async fn buffer_json(body: Body, limit: usize) -> Body {
    let mut source = body.into_data_stream();
    let mut buffered = BytesMut::new();
    while let Some(chunk) = source.next().await {
        match chunk {
            Ok(bytes) if buffered.len().saturating_add(bytes.len()) <= limit => {
                buffered.extend_from_slice(&bytes);
            }
            other => {
                let prefix = futures_util::stream::iter([Ok(buffered.freeze()), other]);
                return Body::from_stream(prefix.chain(source));
            }
        }
    }
    Body::from(buffered.freeze())
}

pub(crate) fn request_chat_usage(body: &mut Value) {
    if let Some(body) = body.as_object_mut() {
        let options = body
            .entry("stream_options")
            .or_insert_with(|| serde_json::json!({}));
        if options.is_null() {
            *options = serde_json::json!({});
        }
        if let Some(options) = options.as_object_mut() {
            options.insert("include_usage".to_string(), Value::Bool(true));
        }
    }
}

/// Remove any upstream claim and attach the Router's own settled cost.
pub(crate) fn set_usage_cost(usage: &mut Value, cost: Option<u64>) -> bool {
    let Some(usage) = usage.as_object_mut() else {
        return false;
    };
    if let Some(cost) = cost {
        usage.insert("cost_usd".to_string(), Value::from(microusd_to_usd(cost)));
        true
    } else {
        usage.remove("cost_usd").is_some()
    }
}

fn usage_field(value: &Value) -> Option<&'static str> {
    USAGE_FIELDS
        .into_iter()
        .find(|path| value.pointer(path).is_some_and(Value::is_object))
}

struct Event<'a> {
    rest: Vec<&'a str>,
    value: Value,
}

impl<'a> Event<'a> {
    fn parse(block: &'a [u8]) -> Option<Self> {
        let mut rest = Vec::new();
        let mut data = String::new();
        for line in std::str::from_utf8(block).ok()?.lines() {
            if let Some(value) = line.strip_prefix("data:") {
                if !data.is_empty() {
                    data.push('\n');
                }
                data.push_str(value.strip_prefix(' ').unwrap_or(value));
            } else {
                rest.push(line);
            }
        }
        let value = serde_json::from_str(&data).ok()?;
        Some(Self { rest, value })
    }

    fn usage_kind(&self) -> Option<&str> {
        self.value.get("type").and_then(Value::as_str)
    }

    fn carries_final_usage(&self, path: &str) -> bool {
        match self.usage_kind() {
            Some(kind) => kind == "message_delta" || crate::usage::completes_native_usage(kind),
            None if path.ends_with("usageMetadata") => {
                let payload = self.value.get("response").unwrap_or(&self.value);
                payload.pointer("/promptFeedback/blockReason").is_some()
                    || payload
                        .get("candidates")
                        .and_then(Value::as_array)
                        .is_some_and(|items| {
                            items.iter().any(|item| item.get("finishReason").is_some())
                        })
            }
            None => {
                path == "/usage"
                    && self.value["choices"].as_array().is_some_and(|choices| {
                        choices.is_empty()
                            || choices
                                .iter()
                                .any(|choice| choice["finish_reason"].is_string())
                    })
            }
        }
    }
}

struct CostStream {
    source: Option<BodyDataStream>,
    receipt: Receipt,
    carry: Vec<u8>,
    pending: Vec<u8>,
    limit: usize,
    sent: bool,
    skipping: bool,
    error: Option<axum::Error>,
}

fn cost_stream(body: Body, receipt: Receipt, limit: usize) -> Body {
    let state = CostStream {
        source: Some(body.into_data_stream()),
        receipt,
        carry: Vec::new(),
        pending: Vec::new(),
        limit,
        sent: false,
        skipping: false,
        error: None,
    };
    Body::from_stream(futures_util::stream::unfold(state, |mut state| async {
        state.next().await.map(|item| (item, state))
    }))
}

impl CostStream {
    fn write_event(&mut self, frame: &[u8], end: usize, output: &mut Vec<u8>, final_usage: bool) {
        let Some(mut event) = Event::parse(&frame[..end]) else {
            output.extend_from_slice(frame);
            return;
        };
        let Some(path) = usage_field(&event.value) else {
            output.extend_from_slice(frame);
            return;
        };
        let cost = if self.sent || !final_usage || !event.carries_final_usage(path) {
            None
        } else {
            self.receipt.amount()
        };
        let mut changed = false;
        for field in USAGE_FIELDS {
            if let Some(usage) = event.value.pointer_mut(field) {
                changed |= set_usage_cost(usage, if field == path { cost } else { None });
            }
        }
        if changed {
            self.sent |= cost.is_some();
            for line in event.rest {
                output.extend_from_slice(line.as_bytes());
                output.push(b'\n');
            }
            output.extend_from_slice(b"data: ");
            output.extend_from_slice(event.value.to_string().as_bytes());
            output.extend_from_slice(b"\n\n");
        } else {
            output.extend_from_slice(frame);
        }
    }

    fn push(&mut self, bytes: &[u8]) -> Vec<u8> {
        let mut output = Vec::new();
        let mut input = std::mem::take(&mut self.carry);
        input.extend_from_slice(bytes);
        let mut rest = input.as_slice();
        while let Some((end, separator)) = crate::sse::find_separator(rest) {
            let (block, tail) = rest.split_at(end + separator);
            rest = tail;
            if std::mem::take(&mut self.skipping) || end > self.limit {
                self.flush_pending(&mut output, false);
                output.extend_from_slice(block);
                continue;
            }
            // Anthropic sends usage one event before message_stop. Keep that
            // event and any intervening frames until the end of the turn.
            let event = if self.receipt.0.priced && !self.sent {
                Event::parse(&block[..end])
            } else {
                None
            };
            let kind = event.as_ref().and_then(Event::usage_kind);
            if kind == Some("message_delta")
                && event
                    .as_ref()
                    .is_some_and(|event| event.value["usage"].is_object())
            {
                self.flush_pending(&mut output, false);
                self.pending.extend_from_slice(block);
            } else if kind == Some("message_stop") {
                self.flush_pending(&mut output, true);
                self.write_event(block, end, &mut output, true);
            } else if !self.pending.is_empty() && self.pending.len() + block.len() <= self.limit {
                self.pending.extend_from_slice(block);
            } else {
                self.flush_pending(&mut output, false);
                self.write_event(block, end, &mut output, true);
            }
        }
        if rest.len() > self.limit {
            self.flush_pending(&mut output, false);
            let (head, tail) = rest.split_at(rest.len() - 3);
            output.extend_from_slice(head);
            rest = tail;
            self.skipping = true;
        }
        self.carry.extend_from_slice(rest);
        output
    }

    fn flush_pending(&mut self, output: &mut Vec<u8>, final_usage: bool) {
        let pending = std::mem::take(&mut self.pending);
        if let Some((end, separator)) = crate::sse::find_separator(&pending) {
            let (usage, tail) = pending.split_at(end + separator);
            self.write_event(usage, end, output, final_usage);
            output.extend_from_slice(tail);
        }
    }

    async fn next(&mut self) -> Option<Result<Bytes, axum::Error>> {
        while let Some(source) = &mut self.source {
            match source.next().await {
                Some(Ok(bytes)) => {
                    let output = self.push(&bytes);
                    if !output.is_empty() {
                        return Some(Ok(Bytes::from(output)));
                    }
                }
                end => {
                    self.source = None;
                    self.error = end.and_then(Result::err);
                    let mut output = Vec::new();
                    self.flush_pending(&mut output, self.error.is_none());
                    let tail = std::mem::take(&mut self.carry);
                    if self.skipping {
                        output.extend_from_slice(&tail);
                    } else if !tail.is_empty() {
                        self.write_event(&tail, tail.len(), &mut output, self.error.is_none());
                    }
                    if !output.is_empty() {
                        return Some(Ok(Bytes::from(output)));
                    }
                }
            }
        }
        self.error.take().map(Err)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requesting_chat_usage_keeps_the_callers_stream_options() {
        use serde_json::json;

        for mut body in [json!({"stream": true}), json!({"stream_options": null})] {
            request_chat_usage(&mut body);
            assert_eq!(body["stream_options"], json!({"include_usage": true}));
        }

        let mut body = json!({
            "stream_options": {"include_usage": false, "include_obfuscation": true}
        });
        request_chat_usage(&mut body);
        assert_eq!(
            body["stream_options"],
            json!({"include_usage": true, "include_obfuscation": true})
        );
    }

    #[tokio::test]
    async fn overflowing_the_inspection_limit_preserves_the_native_body() {
        let chunks = [b"{\"".as_slice(), b"a\":".as_slice(), b"1}".as_slice()];
        let stream = futures_util::stream::iter(chunks)
            .map(|chunk| Ok::<_, std::io::Error>(Bytes::from_static(chunk)));
        let body = buffer_json(Body::from_stream(stream), 3).await;
        let result = axum::body::to_bytes(body, 20).await.expect("JSON body");
        assert_eq!(result.as_ref(), br#"{"a":1}"#);
    }

    #[tokio::test]
    async fn native_json_settles_before_the_cost_header_is_sent() {
        use tower::ServiceExt;

        let app = axum::Router::new()
            .route(
                "/v1/responses",
                axum::routing::post(|| async {
                    let receipt = Receipt::for_admission(true).expect("request receipt");
                    let chunks: [&[u8]; 2] = [b"{\"usage\":", b"{\"total_tokens\":5}}"];
                    let stream = futures_util::stream::iter(chunks).map(move |chunk| {
                        if chunk.starts_with(b"{\"total_tokens\"") {
                            receipt.record(Some(42));
                        }
                        Ok::<_, std::io::Error>(Bytes::from_static(chunk))
                    });
                    (
                        [(header::CONTENT_TYPE, "application/json")],
                        Body::from_stream(stream),
                    )
                }),
            )
            .layer(axum::middleware::from_fn(report_cost));
        let request = axum::http::Request::builder()
            .method(Method::POST)
            .uri("/v1/responses")
            .body(Body::empty())
            .unwrap();
        let response = app.oneshot(request).await.unwrap();
        assert_eq!(response.headers()[COST_HEADER], "0.000042");
        let body = axum::body::to_bytes(response.into_body(), 128)
            .await
            .unwrap();
        assert_eq!(body.as_ref(), br#"{"usage":{"total_tokens":5}}"#);
    }

    #[tokio::test]
    async fn native_image_receipts_can_accompany_large_final_events() {
        use tower::ServiceExt;

        let manager = crate::token::TokenManager::new("image-cost-secret");
        let token = manager.issue_token(1, "image cost").unwrap();
        let id = manager.validate_token(&token).unwrap().sub;
        let route = "/v1/images/generations";
        let image_size = MAX_SSE_BLOCK + 128 * 1024;
        let app = axum::Router::new()
            .route(
                route,
                axum::routing::post(move || {
                    let mut tracker = crate::usage::ReservationGuard::new(manager.clone(), &id, 0)
                        .report_cost(Some(crate::token_budget::ModelPrice {
                            input: 4_000_000,
                            cached_input: 4_000_000,
                            output: 15_000_000,
                        }))
                        .into_tracker();
                    async move {
                        let event = serde_json::json!({
                            "type": "image_generation.completed",
                            "b64_json": "YQ==".repeat(image_size / 4),
                            "usage": {"input_tokens": 3, "output_tokens": 2},
                        });
                        let frame = format!("data: {event}\n\n");
                        let stream = futures_util::stream::once(async move {
                            tracker.feed(frame.as_bytes());
                            Ok::<_, std::io::Error>(Bytes::from(frame))
                        });
                        (
                            [(header::CONTENT_TYPE, "text/event-stream")],
                            Body::from_stream(stream),
                        )
                    }
                }),
            )
            .layer(axum::middleware::from_fn(report_cost));
        let request = axum::http::Request::builder()
            .method(Method::POST)
            .uri(route)
            .body(Body::empty())
            .unwrap();
        let response = app.oneshot(request).await.unwrap();
        assert!(!response.headers().contains_key(COST_HEADER));
        let body = axum::body::to_bytes(response.into_body(), 2 * MAX_SSE_BLOCK)
            .await
            .unwrap();
        let data = body.strip_prefix(b"data: ").unwrap();
        let event: Value = serde_json::from_slice(data).unwrap();
        assert_eq!(event["b64_json"].as_str().unwrap().len(), image_size);
        assert_eq!(event["usage"]["cost_usd"], serde_json::json!(0.000042));
    }

    #[tokio::test]
    async fn gemini_cost_follows_final_usage_after_an_oversized_frame() {
        let receipt = Receipt(Arc::new(ReceiptState {
            priced: true,
            settled: OnceLock::new(),
        }));
        receipt.record(Some(42));
        let opening = format!(": {}\r\n\r", "a".repeat(256));
        let partial = concat!(
            "data: {\"response\":{\"candidates\":[{}],",
            "\"usageMetadata\":{\"totalTokenCount\":3}}}\r\n\r\n"
        );
        let final_frame = concat!(
            "id: last\r\n",
            "data: {\"response\":{\"candidates\":[{\"finishReason\":\"STOP\"}],",
            "\"usageMetadata\":{\"totalTokenCount\":5}}}"
        );
        let chunk = format!("\n{partial}{final_frame}");
        let stream = futures_util::stream::iter([opening.clone(), chunk])
            .map(|chunk| Ok::<_, std::io::Error>(Bytes::from(chunk)));
        let body = cost_stream(Body::from_stream(stream), receipt, 128);
        let result = axum::body::to_bytes(body, 1024).await.expect("SSE body");
        let output = std::str::from_utf8(&result).expect("SSE text");
        let prefix = format!("{opening}\n{partial}id: last\ndata: ");
        let data = output.strip_prefix(&prefix).expect("preserved frames");
        let event: Value = serde_json::from_str(data).expect("final event");
        let usage = &event["response"]["usageMetadata"];
        assert_eq!(usage["totalTokenCount"], 5);
        assert_eq!(usage["cost_usd"], serde_json::json!(0.000042));
    }

    #[tokio::test]
    async fn anthropic_cost_stays_on_the_last_usage_before_message_stop() {
        let manager = crate::token::TokenManager::new("anthropic-cost-secret");
        let token = manager.issue_token(1, "Anthropic cost").unwrap();
        let id = manager.validate_token(&token).unwrap().sub;
        let active = Arc::new(Mutex::new(None));
        let mut tracker = REQUEST_RECEIPT
            .scope(active.clone(), async {
                crate::usage::ReservationGuard::new(manager.clone(), &id, 0)
                    .report_cost(Some(crate::token_budget::ModelPrice {
                        input: 0,
                        cached_input: 0,
                        output: 21_000_000,
                    }))
                    .into_tracker()
            })
            .await;
        let receipt = active.lock().unwrap().take().unwrap();
        let frames: [&[u8]; 4] = [
            b"data: {\"type\":\"message_delta\",\"usage\":{\"output_tokens\":1}}\n\n",
            b"data: {\"type\":\"message_delta\",\"usage\":{\"output_tokens\":2}}\n\n",
            b"data: {\"type\":\"ping\"}\n\n",
            b"data: {\"type\":\"message_stop\"}\n\n",
        ];
        let stream = futures_util::stream::iter(frames).map(move |bytes| {
            tracker.feed(bytes);
            Ok::<_, std::io::Error>(Bytes::from_static(bytes))
        });
        let body = cost_stream(Body::from_stream(stream), receipt, MAX_SSE_BLOCK);
        let result = axum::body::to_bytes(body, 4096).await.expect("SSE body");
        let events: Vec<Value> = std::str::from_utf8(&result)
            .expect("SSE text")
            .lines()
            .filter_map(|line| line.strip_prefix("data: "))
            .map(|data| serde_json::from_str(data).expect("SSE data"))
            .collect();
        assert_eq!(events.len(), 4);
        assert!(events[0]["usage"]["cost_usd"].is_null());
        assert_eq!(events[1]["usage"]["cost_usd"], serde_json::json!(0.000042));
        assert_eq!(events[2]["type"], "ping");
        assert_eq!(events[3]["type"], "message_stop");
        let record = manager.store().get(&id).unwrap().unwrap();
        assert_eq!(record.used_tokens, 2);
    }
}
