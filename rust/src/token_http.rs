//! HTTP mapping for token admission failures.

use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};

use crate::token::{DollarBudgetFacts, TokenError};

/// Stable machine-readable code of a dollar-budget refusal (issue #835).
pub const BUDGET_EXCEEDED_CODE: &str = "budget_exceeded";
/// Stable code of a refusal for a model the budget cannot price.
pub const BUDGET_PRICE_UNKNOWN_CODE: &str = "budget_price_unknown";

pub fn budget_error_response(error: &TokenError) -> Response {
    match error {
        TokenError::LimitExceeded(_)
        | TokenError::TokenLimitExceeded(_)
        | TokenError::RateLimitExceeded => crate::api_error::error_response(
            StatusCode::TOO_MANY_REQUESTS,
            "rate_limit_error",
            // The client-facing wording, which carries the counts and says
            // what to do about them; `Display` is for the server's own log
            // (issue #355).
            &error.client_message(),
        ),
        TokenError::BudgetExceeded(facts) => dollar_budget_response(facts, &error.client_message()),
        TokenError::BudgetPriceUnknown(_) => {
            let body = serde_json::json!({
                "type": "error",
                "error": {
                    "type": "permission_error",
                    "code": BUDGET_PRICE_UNKNOWN_CODE,
                    "message": error.client_message(),
                }
            });
            (StatusCode::FORBIDDEN, axum::Json(body)).into_response()
        }
        TokenError::Storage(_) => crate::api_error::error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            "storage_error",
            &error.to_string(),
        ),
        _ => crate::api_error::error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            "api_error",
            &error.to_string(),
        ),
    }
}

/// The JSON fields that describe a dollar-budget refusal, shared by the HTTP
/// body and the Responses WebSocket error event.
#[must_use]
pub fn dollar_budget_fields(facts: &DollarBudgetFacts) -> serde_json::Value {
    serde_json::json!({
        "code": BUDGET_EXCEEDED_CODE,
        "remaining_usd": facts.remaining_usd(),
        "reset_at": facts.reset_at_rfc3339(),
    })
}

/// 429 refusal for a request whose worst case does not fit the dollar budget.
///
/// Refused before any upstream call. `Retry-After` is set only when the
/// budget resets: a lifetime budget never frees money on its own.
fn dollar_budget_response(facts: &DollarBudgetFacts, message: &str) -> Response {
    let mut error = dollar_budget_fields(facts);
    error["type"] = serde_json::json!("rate_limit_error");
    error["message"] = serde_json::json!(message);
    let body = serde_json::json!({"type": "error", "error": error});
    let mut response = (StatusCode::TOO_MANY_REQUESTS, axum::Json(body)).into_response();
    if let Some(seconds) = facts.retry_after_seconds(crate::operation_context::now().timestamp())
        && let Ok(value) = HeaderValue::from_str(&seconds.to_string())
    {
        response.headers_mut().insert(header::RETRY_AFTER, value);
    }
    response
}

#[cfg(test)]
#[path = "token_http_tests.rs"]
mod tests;
