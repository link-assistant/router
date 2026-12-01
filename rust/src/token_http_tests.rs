//! HTTP shape of dollar-budget refusals (issue #835).

use super::*;
use http_body_util::BodyExt as _;

async fn body_of(response: Response) -> serde_json::Value {
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    serde_json::from_slice(&bytes).unwrap()
}

#[tokio::test]
async fn budget_exceeded_is_a_429_with_code_remaining_and_reset() {
    let reset_at = crate::operation_context::now().timestamp() + 3_600;
    let error = TokenError::BudgetExceeded(DollarBudgetFacts {
        remaining_microusd: 1_250_000,
        reset_at: Some(reset_at),
    });
    let response = budget_error_response(&error);
    assert_eq!(response.status(), StatusCode::TOO_MANY_REQUESTS);
    let retry_after: i64 = response.headers()[header::RETRY_AFTER]
        .to_str()
        .unwrap()
        .parse()
        .unwrap();
    assert!((1..=3_600).contains(&retry_after), "{retry_after}");
    let body = body_of(response).await;
    assert_eq!(body["error"]["type"], "rate_limit_error");
    assert_eq!(body["error"]["code"], BUDGET_EXCEEDED_CODE);
    assert_eq!(body["error"]["remaining_usd"], 1.25);
    assert_eq!(
        body["error"]["reset_at"],
        chrono::DateTime::from_timestamp(reset_at, 0)
            .unwrap()
            .to_rfc3339()
    );
}

#[tokio::test]
async fn a_lifetime_budget_has_no_retry_after() {
    let error = TokenError::BudgetExceeded(DollarBudgetFacts {
        remaining_microusd: 0,
        reset_at: None,
    });
    let response = budget_error_response(&error);
    assert_eq!(response.status(), StatusCode::TOO_MANY_REQUESTS);
    assert!(response.headers().get(header::RETRY_AFTER).is_none());
    let body = body_of(response).await;
    assert_eq!(body["error"]["code"], BUDGET_EXCEEDED_CODE);
    assert_eq!(body["error"]["remaining_usd"], 0.0);
    assert!(body["error"]["reset_at"].is_null());
}

#[tokio::test]
async fn an_unpriced_model_is_a_403_with_its_own_code() {
    let response = budget_error_response(&TokenError::BudgetPriceUnknown("m".into()));
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
    let body = body_of(response).await;
    assert_eq!(body["error"]["code"], BUDGET_PRICE_UNKNOWN_CODE);
}
