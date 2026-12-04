//! Upstream usage extraction for per-token spend budgets.
//!
//! # Counting rule
//!
//! A budget is charged for every token the upstream processed: all input
//! tokens, cached or not, plus all output tokens (issue #671).
//!
//! - Anthropic reports cache tokens beside `input_tokens`, so
//!   `cache_creation_input_tokens` and `cache_read_input_tokens` are added to it.
//! - `OpenAI` Chat (`prompt_tokens`), Responses (`input_tokens`) and Gemini
//!   (`promptTokenCount`) already include their cached tokens, which are only
//!   broken out in `*_details` / `cachedContentTokenCount`, so nothing is added.
//! - A vendor `total_tokens` / `totalTokenCount` is used when present.
//!
//! A stream that ends before the upstream's final usage report (a client
//! disconnect, an upstream reset or a stall) is charged at least an estimate of
//! the output it streamed, about four characters per token (issue #668).

use serde_json::Value;

use crate::token::TokenManager;
use crate::token_budget::{BudgetBasis, CostMultiplier, ModelPrice, PricedUsage};
use crate::usage_cost::{CostParts, MoneyReservation};

type PricedReservation = (MoneyReservation, CostMultiplier, BudgetBasis);

const MAX_SSE_DATA_BYTES: usize = 32 * 1024 * 1024;

/// Extract input plus output tokens from one vendor JSON payload.
#[must_use]
pub fn token_count(value: &crate::translation_core::Json) -> crate::translation_core::Maybe<u64> {
    let (total, input, output) = token_parts(value)?;
    total.or_else(|| Some(input.unwrap_or(0).saturating_add(output.unwrap_or(0))))
}

fn token_parts(
    value: &crate::translation_core::Json,
) -> crate::translation_core::Maybe<(
    crate::translation_core::Maybe<u64>,
    crate::translation_core::Maybe<u64>,
    crate::translation_core::Maybe<u64>,
)> {
    if let Some(usage) = value.get("usage") {
        if let Some(total) = usage
            .get("total_tokens")
            .and_then(crate::translation_core::Json::as_u64)
        {
            return Some((Some(total), None, None));
        }
        let input = first_u64(usage, &["input_tokens", "prompt_tokens"]).map(|input| {
            ["cache_creation_input_tokens", "cache_read_input_tokens"]
                .iter()
                .filter_map(|field| {
                    usage
                        .get(*field)
                        .and_then(crate::translation_core::Json::as_u64)
                })
                .fold(input, u64::saturating_add)
        });
        let output = first_u64(usage, &["output_tokens", "completion_tokens"]);
        if input.is_some() || output.is_some() {
            return Some((None, input, output));
        }
    }
    if let Some(usage) = value.get("usageMetadata") {
        if let Some(total) = usage
            .get("totalTokenCount")
            .and_then(crate::translation_core::Json::as_u64)
        {
            return Some((Some(total), None, None));
        }
        let input = usage
            .get("promptTokenCount")
            .and_then(crate::translation_core::Json::as_u64);
        let output = usage
            .get("candidatesTokenCount")
            .and_then(crate::translation_core::Json::as_u64);
        if input.is_some() || output.is_some() {
            return Some((None, input, output));
        }
    }
    value
        .get("response")
        .or_else(|| value.get("message"))
        .and_then(token_parts)
}

/// Characters of model output streamed by one SSE event, in any dialect.
fn streamed_output_chars(value: &crate::translation_core::Json) -> usize {
    let text_len = |value: Option<&Value>| {
        value
            .and_then(crate::translation_core::Json::as_str)
            .map_or(0, |text| text.chars().count())
    };
    match value
        .get("type")
        .and_then(crate::translation_core::Json::as_str)
    {
        // Anthropic Messages.
        Some("content_block_delta") => {
            let delta = value.get("delta");
            ["text", "thinking", "partial_json"]
                .iter()
                .map(|field| text_len(delta.and_then(|delta| delta.get(*field))))
                .sum()
        }
        // OpenAI Responses: output text, reasoning and tool-argument deltas.
        Some(kind) if kind.starts_with("response.") && kind.rsplit('.').next() == Some("delta") => {
            text_len(value.get("delta"))
        }
        Some(_) => 0,
        None => {
            // OpenAI Chat Completions chunks.
            let chat: usize = value
                .get("choices")
                .and_then(crate::translation_core::Json::as_array)
                .into_iter()
                .flatten()
                .filter_map(|choice| choice.get("delta"))
                .map(|delta| {
                    let arguments: usize = delta
                        .get("tool_calls")
                        .and_then(crate::translation_core::Json::as_array)
                        .into_iter()
                        .flatten()
                        .map(|call| text_len(call.pointer("/function/arguments")))
                        .sum();
                    ["content", "reasoning_content", "reasoning"]
                        .iter()
                        .map(|field| text_len(delta.get(*field)))
                        .sum::<usize>()
                        + arguments
                })
                .sum();
            // Gemini, bare or inside the Code Assist `response` envelope.
            let gemini_value = value.get("response").unwrap_or(value);
            let gemini: usize = gemini_value
                .get("candidates")
                .and_then(crate::translation_core::Json::as_array)
                .into_iter()
                .flatten()
                .filter_map(|candidate| {
                    candidate
                        .pointer("/content/parts")
                        .and_then(crate::translation_core::Json::as_array)
                })
                .flatten()
                .map(|part| text_len(part.get("text")))
                .sum();
            chat + gemini
        }
    }
}

/// Whether one SSE event carries the upstream's final usage for the turn.
fn reports_final_usage(value: &crate::translation_core::Json) -> bool {
    match value
        .get("type")
        .and_then(crate::translation_core::Json::as_str)
    {
        Some("message_delta") => value
            .get("usage")
            .is_some_and(crate::translation_core::Json::is_object),
        Some(kind) => kind == "response.failed" || completes_native_usage(kind),
        None => {
            // OpenAI sends a usage object only on the final chunk.
            if value
                .get("usage")
                .is_some_and(crate::translation_core::Json::is_object)
            {
                return true;
            }
            let gemini_value = value.get("response").unwrap_or(value);
            gemini_value.get("usageMetadata").is_some()
                && (gemini_value
                    .pointer("/promptFeedback/blockReason")
                    .is_some()
                    || gemini_value
                        .get("candidates")
                        .and_then(crate::translation_core::Json::as_array)
                        .is_some_and(|candidates| {
                            candidates
                                .iter()
                                .any(|candidate| candidate.get("finishReason").is_some())
                        }))
        }
    }
}

pub(crate) fn completes_native_usage(kind: &str) -> bool {
    matches!(
        kind,
        "response.completed"
            | "response.incomplete"
            | "response.done"
            | "image_generation.completed"
            | "image_edit.completed"
            | "transcript.text.done"
    )
}

/// Characters per estimated output token for a stream cut short.
const ESTIMATED_CHARS_PER_TOKEN: u64 = 4;

/// The usage a [`UsageTracker`] settles.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Settlement {
    /// Tokens charged against the budget.
    pub tokens: u64,
    /// Whether the output part was estimated from streamed content because
    /// the stream ended before the upstream reported its final usage.
    pub estimated: bool,
}

fn first_u64(
    value: &crate::translation_core::Json,
    fields: &[&crate::translation_core::Str],
) -> crate::translation_core::Maybe<u64> {
    fields.iter().find_map(|field| {
        value
            .get(*field)
            .and_then(crate::translation_core::Json::as_u64)
    })
}

/// Incrementally collects usage from JSON or Server-Sent Events.
///
/// The accumulated count is persisted when the response stream completes or
/// the client disconnects and drops it.
pub struct UsageTracker {
    manager: TokenManager,
    token_id: String,
    /// Buffers possible JSON until the first SSE data line identifies the stream.
    json_body: Option<Vec<u8>>,
    buffer: Vec<u8>,
    sse_data: Option<Vec<u8>>,
    total_tokens: u64,
    input_tokens: u64,
    output_tokens: u64,
    /// Characters of model output relayed so far.
    streamed_chars: u64,
    /// Whether the upstream reported its final usage for the turn.
    saw_final_usage: bool,
    /// Spend reserved for this request at admission, released on drop.
    reserved_tokens: u64,
    /// Usage split by price class, for a dollar budget (issue #835).
    cost: CostParts,
    /// The dollar reservation, when the token has a dollar budget.
    money: Option<PricedReservation>,
    price: Option<ModelPrice>,
    receipt: Option<crate::cost_response::Receipt>,
    reported: bool,
    settled: bool,
}

impl UsageTracker {
    #[must_use]
    pub fn new(manager: TokenManager, token_id: impl Into<String>) -> Self {
        Self::with_reservation(manager, token_id, 0)
    }

    /// Track a request that reserved `reserved_tokens` of spend budget.
    ///
    /// Dropping the tracker releases the reservation whether or not any usage
    /// was reported, so cancelled requests, upstream errors, and responses with
    /// no usage block all return their budget (issue #195).
    #[must_use]
    pub fn with_reservation(
        manager: TokenManager,
        token_id: impl Into<String>,
        reserved_tokens: u64,
    ) -> Self {
        Self {
            manager,
            token_id: token_id.into(),
            json_body: Some(Vec::new()),
            buffer: Vec::new(),
            sse_data: Some(Vec::new()),
            total_tokens: 0,
            input_tokens: 0,
            output_tokens: 0,
            streamed_chars: 0,
            saw_final_usage: false,
            reserved_tokens,
            cost: CostParts::default(),
            money: None,
            price: None,
            receipt: None,
            reported: false,
            settled: false,
        }
    }

    /// Settle a dollar reservation along with the token one (issue #835).
    #[must_use]
    pub const fn with_money(mut self, money: Option<MoneyReservation>) -> Self {
        if let Some(money) = money {
            self.price = Some(money.price);
        }
        self.money = match money {
            Some(money) => Some((money, CostMultiplier::LIST, BudgetBasis::List)),
            None => None,
        };
        self
    }

    /// Feed the next raw response chunk.
    pub fn feed(&mut self, bytes: &[u8]) {
        if self.settled {
            return;
        }
        if let Some(body) = &mut self.json_body {
            body.extend_from_slice(bytes);
        }
        self.buffer.extend_from_slice(bytes);
        let mut final_turn = false;
        while let Some(newline) = self.buffer.iter().position(|byte| *byte == b'\n') {
            let mut line: Vec<u8> = self.buffer.drain(..=newline).collect();
            while matches!(line.last(), Some(b'\n' | b'\r')) {
                line.pop();
            }
            final_turn |= self.sse_line(&line, MAX_SSE_DATA_BYTES);
        }
        if final_turn
            && self.saw_final_usage
            && self.reported
            && self.price.is_some()
            && self.receipt.is_some()
        {
            let _ = self.finish();
        }
    }

    fn sse_line(&mut self, line: &[u8], max_data_bytes: usize) -> bool {
        if line.is_empty() {
            return self.end_sse_event();
        }
        let Some(data) = line.strip_prefix(b"data:") else {
            return false;
        };
        self.json_body = None;
        let data = data.strip_prefix(b" ").unwrap_or(data);
        if let Some(event) = &mut self.sse_data {
            let separator = usize::from(!event.is_empty());
            let appended_bytes = data.len().saturating_add(separator);
            if event.len().saturating_add(appended_bytes) > max_data_bytes {
                self.sse_data = None;
            } else {
                if separator != 0 {
                    event.push(b'\n');
                }
                event.extend_from_slice(data);
            }
        }
        false
    }

    fn end_sse_event(&mut self) -> bool {
        self.sse_data
            .replace(Vec::new())
            .is_some_and(|event| !event.is_empty() && self.add_json(&event))
    }

    fn add_json(&mut self, bytes: &[u8]) -> bool {
        if bytes == b"[DONE]" {
            return true;
        }
        let Ok(value) = serde_json::from_slice::<Value>(bytes) else {
            return false;
        };
        if self.json_body.is_none() {
            self.streamed_chars = self
                .streamed_chars
                .saturating_add(streamed_output_chars(&value) as u64);
            self.saw_final_usage |= reports_final_usage(&value);
        } else {
            // A complete JSON body carries the final usage by definition.
            self.saw_final_usage = true;
        }
        self.cost.add(&value);
        if let Some((total, input, output)) = token_parts(&value) {
            self.reported = true;
            self.total_tokens = self.total_tokens.max(total.unwrap_or(0));
            self.input_tokens = self.input_tokens.max(input.unwrap_or(0));
            self.output_tokens = self.output_tokens.max(output.unwrap_or(0));
        }
        let kind = value.get("type").and_then(Value::as_str);
        kind.is_some_and(|kind| kind == "message_stop" || completes_native_usage(kind))
            || kind.is_none()
                && reports_final_usage(&value)
                && (value.get("usageMetadata").is_some()
                    || value.get("response").is_some()
                    || value["choices"].as_array().is_some_and(|choices| {
                        choices.is_empty()
                            || choices
                                .iter()
                                .any(|choice| choice["finish_reason"].is_string())
                    }))
    }

    /// The usage this tracker would settle now.
    ///
    /// When a stream ended before the upstream's final usage report, output
    /// is at least an estimate from the streamed content, so a disconnect
    /// mid-stream is never charged as almost free (issue #668).
    #[must_use]
    pub fn settlement(&self) -> Settlement {
        let estimated = self.estimated_output() > self.output_tokens;
        let output = self.output_tokens.max(self.estimated_output());
        let tokens = if estimated {
            // A total reported before the cut cannot include the estimate.
            self.input_tokens
                .saturating_add(output)
                .max(self.total_tokens)
        } else {
            self.total_tokens
                .max(self.input_tokens.saturating_add(self.output_tokens))
        };
        Settlement { tokens, estimated }
    }

    /// Output estimated from streamed content when the final usage is missing.
    const fn estimated_output(&self) -> u64 {
        if self.json_body.is_none() && !self.saw_final_usage {
            self.streamed_chars.div_ceil(ESTIMATED_CHARS_PER_TOKEN)
        } else {
            0
        }
    }
}

/// Holds a spend reservation until it is either handed to a [`UsageTracker`] or
/// released.
///
/// A request can leave the handler on many paths — upstream failure, a
/// translation error, a client disconnect — and each one must give the reserved
/// budget back or the cap leaks until restart. Binding the reservation to a
/// guard makes the release automatic: every early return drops it, and the
/// success path calls [`ReservationGuard::into_tracker`] so the reservation is
/// settled together with the real usage instead.
pub struct ReservationGuard {
    manager: TokenManager,
    token_id: String,
    reserved_tokens: u64,
    money: Option<PricedReservation>,
    price: Option<ModelPrice>,
    receipt: Option<crate::cost_response::Receipt>,
}

impl ReservationGuard {
    #[must_use]
    pub fn new(manager: TokenManager, token_id: impl Into<String>, reserved_tokens: u64) -> Self {
        Self {
            manager,
            token_id: token_id.into(),
            reserved_tokens,
            money: None,
            price: None,
            receipt: None,
        }
    }

    /// Hold a dollar reservation too (issue #835).
    #[must_use]
    pub const fn with_money(self, money: Option<MoneyReservation>) -> Self {
        self.with_priced_money(match money {
            Some(money) => Some((money, CostMultiplier::LIST, BudgetBasis::List)),
            None => None,
        })
    }

    pub(crate) const fn with_priced_money(mut self, money: Option<PricedReservation>) -> Self {
        self.money = money;
        if let Some((money, _, _)) = money {
            self.price = Some(money.price);
        }
        self
    }

    pub(crate) fn report_cost(mut self, price: Option<ModelPrice>) -> Self {
        self.price = price;
        self.receipt = crate::cost_response::Receipt::for_admission(price.is_some());
        self
    }

    pub(crate) const fn is_priced(&self) -> bool {
        self.price.is_some()
    }

    /// Tokens reserved for this request.
    #[must_use]
    pub const fn reserved(&self) -> u64 {
        self.reserved_tokens
    }

    /// Hand the reservation to a usage tracker, which settles it with the
    /// actual usage once the response completes.
    #[must_use]
    pub fn into_tracker(mut self) -> UsageTracker {
        let reserved = std::mem::take(&mut self.reserved_tokens);
        let mut tracker =
            UsageTracker::with_reservation(self.manager.clone(), self.token_id.clone(), reserved);
        tracker.money = self.money.take();
        tracker.price = self.price.take();
        tracker.receipt = self.receipt.take();
        tracker
    }

    /// Detach the reservation, leaving this guard with nothing left to release.
    ///
    /// Lets a handler that only has a mutable borrow move the reservation into
    /// a tracker while the original guard stays in scope.
    #[must_use]
    pub fn take(&mut self) -> Self {
        Self {
            manager: self.manager.clone(),
            token_id: self.token_id.clone(),
            reserved_tokens: std::mem::take(&mut self.reserved_tokens),
            money: self.money.take(),
            price: self.price.take(),
            receipt: self.receipt.take(),
        }
    }

    /// Release the reservation now, recording `actual` usage against it.
    ///
    /// Used by non-streaming paths that already have the complete response.
    ///
    /// A dollar budget is charged as if every token were at the model's
    /// dearest rate, since a bare count says nothing about its class; prefer
    /// [`ReservationGuard::settle_response`] when the response is at hand.
    pub fn settle(mut self, actual: u64) {
        let priced = crate::token_budget::PricedUsage {
            unclassified: actual,
            ..Default::default()
        };
        self.release(actual, &priced, false);
    }

    /// Release the reservation now, recording the usage `response` reports.
    pub fn settle_response(mut self, response: &Value) {
        let actual = token_count(response);
        let mut parts = CostParts::default();
        parts.add(response);
        let tokens = actual.unwrap_or(0);
        self.release(tokens, &parts.priced(0, tokens), actual.is_some());
    }

    fn release(&mut self, actual: u64, priced: &PricedUsage, reported: bool) {
        let reserved = std::mem::take(&mut self.reserved_tokens);
        let cost = settle(
            &self.manager,
            &self.token_id,
            reserved,
            actual,
            self.money.take(),
            self.price.take().map(|price| price.cost(priced)),
        );
        if let Some(receipt) = &self.receipt {
            receipt.record(cost.filter(|_| reported));
        }
    }
}

impl Drop for ReservationGuard {
    fn drop(&mut self) {
        if self.reserved_tokens == 0 && self.money.is_none() {
            return;
        }
        self.release(0, &PricedUsage::default(), false);
    }
}

/// Record a request's usage and release its reservations.
fn settle(
    manager: &TokenManager,
    token_id: &str,
    reserved_tokens: u64,
    actual_tokens: u64,
    money: Option<PricedReservation>,
    cost: Option<u64>,
) -> Option<u64> {
    let (result, cost) = match money {
        Some((money, multiplier, basis)) => {
            let list = cost.unwrap_or_default();
            let actual = multiplier.apply(list);
            let result = manager.settle_priced_spending(
                token_id,
                crate::storage::Spend {
                    reserved_tokens,
                    actual_tokens,
                    reserved_microusd: money.reserved_microusd,
                    actual_microusd: actual,
                },
                list,
            );
            (result, cost.map(|_| basis.select(list, actual)))
        }
        None if reserved_tokens > 0 || actual_tokens > 0 => {
            (
                manager.settle_token_usage(token_id, reserved_tokens, actual_tokens),
                cost,
            )
        }
        None => (Ok(()), cost),
    };
    if let Err(error) = result {
        tracing::warn!(token_id = %token_id, "failed to persist token usage: {error}");
        return None;
    }
    cost
}

impl UsageTracker {
    /// Persist the usage once and return the cost of a complete usage report.
    pub(crate) fn finish(&mut self) -> Option<u64> {
        if std::mem::replace(&mut self.settled, true) {
            return None;
        }
        match &mut self.json_body {
            Some(body) if !self.buffer.starts_with(b"data:") => {
                let body = std::mem::take(body);
                self.add_json(&body);
            }
            _ => {
                let remaining = std::mem::take(&mut self.buffer);
                let remaining = remaining.strip_suffix(b"\r").unwrap_or(&remaining);
                self.sse_line(remaining, MAX_SSE_DATA_BYTES);
                self.end_sse_event();
            }
        }
        let Settlement { tokens, estimated } = self.settlement();
        if estimated {
            tracing::info!(
                token_id = %self.token_id,
                tokens,
                estimated = true,
                "stream ended before the upstream reported final usage; settling an estimate"
            );
        }
        // Settle unconditionally: a request that reported no usage still has to
        // give its reservation back, or the budget leaks until restart.
        let priced = self.cost.priced(self.estimated_output(), tokens);
        let cost = settle(
            &self.manager,
            &self.token_id,
            self.reserved_tokens,
            tokens,
            self.money.take(),
            self.price.map(|price| price.cost(&priced)),
        )
        .filter(|_| self.reported && self.saw_final_usage);
        if let Some(receipt) = &self.receipt {
            receipt.record(cost);
        }
        cost
    }
}

impl Drop for UsageTracker {
    fn drop(&mut self) {
        let _ = self.finish();
    }
}

#[cfg(test)]
#[path = "usage_settlement_tests.rs"]
mod settlement_tests;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::token::IssueRequest;

    #[test]
    fn extracts_supported_vendor_usage_shapes() {
        assert_eq!(
            token_count(&serde_json::json!({"usage":{"input_tokens":3,"output_tokens":2}})),
            Some(5)
        );
        assert_eq!(
            token_count(
                &serde_json::json!({"usage":{"prompt_tokens":4,"completion_tokens":6,"total_tokens":10}})
            ),
            Some(10)
        );
        assert_eq!(
            token_count(
                &serde_json::json!({"usageMetadata":{"promptTokenCount":7,"candidatesTokenCount":8}})
            ),
            Some(15)
        );
        assert_eq!(
            token_count(&serde_json::json!({"usageMetadata":{"totalTokenCount":15}})),
            Some(15)
        );
        assert_eq!(
            token_count(
                &serde_json::json!({"type":"message_start","message":{"usage":{"input_tokens":3,"output_tokens":2}}})
            ),
            Some(5)
        );
        assert_eq!(token_count(&serde_json::json!({"usage": {}})), None);
        assert_eq!(token_count(&serde_json::json!({"usageMetadata": {}})), None);
    }

    #[test]
    fn streamed_usage_is_accumulated_and_persisted() {
        let manager = TokenManager::new("usage-secret");
        let token = manager
            .issue(&IssueRequest {
                ttl_hours: 1,
                label: "stream",
                max_tokens: Some(5),
                ..IssueRequest::default()
            })
            .unwrap();
        let id = manager.validate_token(&token).unwrap().sub;
        {
            let mut tracker = UsageTracker::new(manager.clone(), &id);
            tracker.feed(b"event: message_start\ndata: {\"message\":{\"usage\":{\"input_tokens\":3,\"output_tokens\":1}}}\n\n");
            tracker.feed(b"data: {\"usage\":{\"output_tokens\":2}}\n\n");
        }
        assert_eq!(manager.store().get(&id).unwrap().unwrap().used_tokens, 5);
        // The facts are now attached, so match the condition rather than the
        // absence of them (issue #355).
        assert!(matches!(
            manager.enforce_request_budget(&id),
            Err(crate::token::TokenError::TokenLimitExceeded(..))
        ));
    }

    #[test]
    fn multiline_json_usage_is_persisted() {
        let manager = TokenManager::new("usage-secret");
        let token = manager.issue_token(1, "json").unwrap();
        let id = manager.validate_token(&token).unwrap().sub;
        {
            let mut tracker = UsageTracker::new(manager.clone(), &id);
            tracker.feed(b"{\n  \"usage\": {\"input_tokens\": 3,\n");
            tracker.feed(b"  \"output_tokens\": 2}\n}\n");
        }
        assert_eq!(manager.store().get(&id).unwrap().unwrap().used_tokens, 5);
    }

    #[test]
    fn unterminated_final_sse_frame_is_persisted() {
        let manager = TokenManager::new("usage-secret");
        let token = manager.issue_token(1, "sse").unwrap();
        let id = manager.validate_token(&token).unwrap().sub;
        {
            let mut tracker = UsageTracker::new(manager.clone(), &id);
            tracker.feed(
                b"data: {\"usage\":{\"input_tokens\":3}}\n\ndata: {\"usage\":{\"output_tokens\":2}}",
            );
        }
        assert_eq!(manager.store().get(&id).unwrap().unwrap().used_tokens, 5);
    }
}
