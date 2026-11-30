//! Same-destination retries for an upstream Codex capacity rejection.

use std::future::Future;
use std::time::Duration;

use axum::http::{HeaderMap, HeaderValue, StatusCode};
use serde_json::Value;
use tokio::time::Instant;

use crate::pool_response::PoolResponse;

const CAPACITY_MESSAGE: &str = "Selected model is at capacity. Please try a different model.";
const DELAYS: [u64; 3] = [250, 500, 1000];
const RETRY_WINDOW: Duration = Duration::from_secs(10);
pub(crate) const PRELUDE_WAIT: Duration = Duration::from_secs(1);
pub(crate) const PRELUDE_LIMIT: usize = 16 * 1024;

fn is_capacity_error(error: &Value) -> bool {
    error["code"] == "server_is_overloaded"
        || (error["code"].is_null() && error["message"] == CAPACITY_MESSAGE)
}

pub(crate) fn http_error(status: StatusCode, body: &[u8]) -> bool {
    (status == StatusCode::TOO_MANY_REQUESTS || status.is_server_error())
        && serde_json::from_slice::<Value>(body)
            .is_ok_and(|value| is_capacity_error(&value["error"]))
}

pub(crate) fn event_type(event: &Value) -> &str {
    event["type"].as_str().unwrap_or_default()
}

pub(crate) fn is_prelude(event: &Value) -> bool {
    has_no_output(event)
        && matches!(
            event_type(event),
            "response.created"
                | "response.in_progress"
                | "codex.rate_limits"
                | "codex.response.metadata"
        )
}

fn has_no_output(event: &Value) -> bool {
    let output = &event["response"]["output"];
    output.is_null() || output.as_array().is_some_and(Vec::is_empty)
}

pub(crate) fn is_terminal(event: &Value) -> bool {
    matches!(
        event_type(event),
        "error"
            | "response.failed"
            | "response.completed"
            | "response.done"
            | "response.incomplete"
    )
}

fn event_retry_after(headers: &Value) -> Option<Duration> {
    let value = headers
        .as_object()?
        .iter()
        .find(|(name, _)| name.eq_ignore_ascii_case("retry-after"))?
        .1
        .as_str()?;
    let mut headers = HeaderMap::new();
    headers.insert("retry-after", HeaderValue::from_str(value).ok()?);
    crate::proxy::retry_after_duration(&headers)
}

/// A delay of zero means the event indicates overload without usable advice.
pub(crate) fn event_error(event: &Value) -> Option<Duration> {
    let error = match event_type(event) {
        "response.failed" if has_no_output(event) => &event["response"]["error"],
        "error" => &event["error"],
        _ => return None,
    };
    is_capacity_error(error).then(|| {
        event_retry_after(&error["headers"])
            .or_else(|| event_retry_after(&event["headers"]))
            .unwrap_or_default()
    })
}

#[derive(Default)]
pub(crate) struct RetryWindow {
    attempts: usize,
    deadline: Option<Instant>,
}

impl RetryWindow {
    pub(crate) fn next(&mut self, advice: Duration) -> Option<(Instant, Instant)> {
        let now = Instant::now();
        let deadline = *self.deadline.get_or_insert(now + RETRY_WINDOW);
        let delay = Duration::from_millis(*DELAYS.get(self.attempts)?).max(advice);
        let ready = now.checked_add(delay)?;
        if ready >= deadline {
            return None;
        }
        self.attempts += 1;
        tracing::debug!(
            retry = self.attempts,
            delay_ms = delay.as_millis(),
            "waiting to retry Codex model capacity rejection"
        );
        Some((ready, deadline))
    }
}

/// Retain the last vendor response while retrying. A transport failure or
/// the retry deadline leaves that response available to the caller.
pub(crate) async fn retry_http<C, T, E, F, Fut>(
    budget: &mut RetryWindow,
    credential: C,
    mut send: F,
) -> Result<(PoolResponse, T), E>
where
    C: Clone,
    F: FnMut(C) -> Fut,
    Fut: Future<Output = Result<(PoolResponse, T, C), E>>,
{
    let mut current = send(credential).await?;
    while let Some(advice) = current.0.capacity_retry_after() {
        let Some((ready, deadline)) = budget.next(advice) else {
            break;
        };
        let next = tokio::time::timeout_at(deadline, async {
            tokio::time::sleep_until(ready).await;
            send(current.2.clone()).await
        })
        .await;
        let Ok(Ok(next)) = next else {
            break;
        };
        current = next;
    }
    Ok((current.0, current.1))
}

#[derive(Default)]
pub(crate) struct StreamProbe {
    pending: Vec<u8>,
}

pub(crate) enum Probe {
    Continue,
    Commit,
    Capacity(Duration),
}

impl StreamProbe {
    pub(crate) fn push(&mut self, bytes: &[u8]) -> Probe {
        for block in crate::sse::push_blocks(&mut self.pending, bytes) {
            let mut data = Vec::new();
            for line in block.lines() {
                if let Some(value) = line.strip_prefix("data:") {
                    data.push(value.strip_prefix(' ').unwrap_or(value));
                } else if !line.is_empty() && !is_sse_field(line) {
                    return Probe::Commit;
                }
            }
            if data.is_empty() {
                continue;
            }
            let Ok(event) = serde_json::from_str::<Value>(&data.join("\n")) else {
                return Probe::Commit;
            };
            if let Some(advice) = event_error(&event) {
                return Probe::Capacity(advice);
            }
            if !is_prelude(&event) {
                return Probe::Commit;
            }
        }
        let pending = String::from_utf8_lossy(&self.pending);
        if is_sse_field(pending.trim_start()) {
            Probe::Continue
        } else {
            Probe::Commit
        }
    }
}

fn is_sse_field(line: &str) -> bool {
    [":", "data:", "event:", "id:", "retry:"]
        .iter()
        .any(|field| field.starts_with(line) || line.starts_with(*field))
}
