//! Admission and settlement of dollar budgets through the shared entry point
//! every proxy handler calls (issue #835).

use std::collections::BTreeSet;

use serde_json::{Value, json};

use super::*;
use crate::model_catalog::CatalogRecord;
use crate::subscription::SubscriptionProvider;
use crate::token_budget::{BudgetBasis, BudgetReset, TokenBudget};

/// $5 input, $0.50 cached input, $25 output per million tokens.
const PRICED: ModelPrice = ModelPrice {
    input: 5_000_000,
    cached_input: 500_000,
    output: 25_000_000,
};

fn record(id: &str, raw: &Value) -> CatalogRecord {
    let mut raw = raw.as_object().cloned().expect("object");
    raw.insert("id".into(), json!(id));
    CatalogRecord {
        provider: SubscriptionProvider::Claude,
        account: "default".into(),
        canonical_id: id.into(),
        raw,
        source_order: 0,
        fetched_at: 0,
        health_generation: "test".into(),
        protocols: BTreeSet::new(),
    }
}

fn state(root: &std::path::Path) -> AppState {
    let state = AppState::for_tests(root);
    state.model_catalogs.record_records_for_account(
        SubscriptionProvider::Claude,
        "default",
        None,
        vec![
            record(
                "priced-model",
                &json!({"pricing": {"input_per_mtok": 5, "cache_read_per_mtok": 0.5,
                    "output_per_mtok": 25}}),
            ),
            record("unpriced-model", &json!({})),
        ],
    );
    state
}

fn token(state: &AppState, budget_microusd: Option<u64>) -> String {
    let token = state
        .token_manager
        .issue_token(1, "spender")
        .expect("issue");
    let id = state
        .token_manager
        .validate_token(&token)
        .expect("valid")
        .sub;
    let now = crate::operation_context::now().timestamp();
    state
        .token_manager
        .set_budget(
            &id,
            budget_microusd
                .map(|limit| TokenBudget::new(limit, BudgetReset::Daily, now))
                .as_ref(),
        )
        .expect("set budget");
    id
}

fn body(model: &str) -> Value {
    json!({"model": model, "max_tokens": 200,
        "messages": [{"role": "user", "content": "x".repeat(400)}]})
}

fn budget(state: &AppState, id: &str) -> TokenBudget {
    state
        .token_manager
        .budget_for(id)
        .expect("read")
        .expect("budgeted")
}

#[tokio::test]
async fn http_cost_matches_the_stream_and_the_calling_tokens_budget() {
    use axum::body::{Body, Bytes, to_bytes};
    use axum::http::{Request, StatusCode};
    use axum::response::IntoResponse;
    use axum::routing::{get, post};
    use futures_util::StreamExt;
    use tower::ServiceExt;

    let root = tempfile::tempdir().expect("data dir");
    let state = state(root.path());
    let make_token = |limit, basis| {
        let bearer = state
            .token_manager
            .issue_token(1, "spender")
            .expect("issue");
        let id = state
            .token_manager
            .validate_token(&bearer)
            .expect("valid")
            .sub;
        state
            .token_manager
            .set_budget(
                &id,
                Some(&TokenBudget::new(limit, BudgetReset::None, 0).with_basis(basis)),
            )
            .expect("set budget");
        (bearer, id)
    };
    let (bearer, _) = make_token(1_000_000, BudgetBasis::List);
    let (discounted, discounted_id) = make_token(1_000_000, BudgetBasis::Actual);
    let (other, other_id) = make_token(2_000_000, BudgetBasis::List);
    let inference = {
        let app_state = state.clone();
        move |request: Request<Body>| async move {
            let claims = crate::proxy::authenticate_client_error(&app_state, request.headers())
                .unwrap_or_else(|error| panic!("inference authentication: {}", error.message));
            let destination = ProviderCost::registered(
                "discounted",
                ProviderKind::OpenAICompatible,
                Some(CostMultiplier::try_from(0.8).expect("valid multiplier")),
            );
            let reservation = admit_on_route(
                &app_state,
                &claims.sub,
                &body("priced-model"),
                None,
                destination,
                || None,
            )
            .expect("admitted");
            let usage = json!({"prompt_tokens": 100, "completion_tokens": 20,
                "prompt_tokens_details": {"cached_tokens": 40}});
            if request.uri().path() == "/stream" {
                let mut tracker = reservation.into_tracker();
                let chunks = [
                    Bytes::from_static(b"data: {\"choices\":[],\r"),
                    Bytes::from(format!("\ndata: \"usage\":{usage}}}\r\n\r\n")),
                    Bytes::from_static(b"data: [DONE]\n\n"),
                ];
                let stream = futures_util::stream::iter(chunks).map(move |chunk| {
                    tracker.feed(&chunk);
                    Ok::<_, std::io::Error>(chunk)
                });
                (
                    [
                        ("content-type", "text/event-stream"),
                        ("x-router-cost-usd", "999"),
                    ],
                    Body::from_stream(stream),
                )
                    .into_response()
            } else {
                let response = json!({"usage": usage});
                reservation.settle_response(&response);
                axum::Json(response).into_response()
            }
        }
    };
    let app = axum::Router::new()
        .route("/json", post(inference.clone()))
        .route("/stream", post(inference))
        .layer(axum::middleware::from_fn(crate::cost_response::report_cost))
        .route(
            "/api/usage/budget",
            get(crate::monitoring_api::client_budget),
        )
        .with_state(state.clone());
    let call = |method: &str, uri: &str, bearer: Option<&str>| {
        let mut request = Request::builder().method(method).uri(uri);
        if let Some(bearer) = bearer {
            request = request.header("authorization", format!("Bearer {bearer}"));
        }
        app.clone()
            .oneshot(request.body(Body::empty()).expect("request"))
    };
    for (token, expected) in [(bearer.as_str(), 0.00082), (discounted.as_str(), 0.000_656)] {
        let response = call("POST", "/json", Some(token))
            .await
            .expect("json response");
        let cost = response.headers()["x-router-cost-usd"]
            .to_str()
            .expect("cost");
        assert_eq!(cost.parse::<f64>().expect("amount"), expected);
        let response = call("POST", "/stream", Some(token))
            .await
            .expect("stream response");
        assert!(!response.headers().contains_key("x-router-cost-usd"));
        let bytes = to_bytes(response.into_body(), 4096)
            .await
            .expect("SSE body");
        let sse = std::str::from_utf8(&bytes).expect("SSE text");
        let frame: Value = serde_json::from_str(
            sse.lines()
                .next()
                .expect("first frame")
                .strip_prefix("data: ")
                .expect("data"),
        )
        .expect("usage JSON");
        assert_eq!(frame["usage"]["cost_usd"], json!(expected));
        assert!(sse.contains("data: [DONE]\n\n"));
    }
    let response = call("GET", "/api/usage/budget", None)
        .await
        .expect("anonymous");
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    let uri = format!("/api/usage/budget?token_id={other_id}");
    let response = call("GET", &uri, Some(&bearer)).await.expect("own budget");
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()["cache-control"], "private, no-store");
    let bytes = to_bytes(response.into_body(), 4096).await.expect("budget");
    let client_budget: Value = serde_json::from_slice(&bytes).expect("JSON");
    assert_eq!(
        client_budget,
        json!({
            "budget_usd": 1.0, "spent_usd": 0.00164, "reserved_usd": 0.0,
            "remaining_usd": 0.99836, "reset_at": null
        })
    );
    let response = call("GET", "/api/usage/budget", Some(&discounted))
        .await
        .expect("discounted budget");
    let bytes = to_bytes(response.into_body(), 4096).await.expect("budget");
    let client_budget: Value = serde_json::from_slice(&bytes).expect("JSON");
    assert_eq!(
        client_budget,
        json!({
            "budget_usd": 1.0, "spent_usd": 0.001_312, "reserved_usd": 0.0,
            "remaining_usd": 0.998_688, "reset_at": null
        })
    );
    let ledgers = budget(&state, &discounted_id);
    assert_eq!(
        (ledgers.spent_microusd, ledgers.actual_spent()),
        (1_640, 1_312)
    );
    let response = call("GET", "/api/usage/budget", Some(&other))
        .await
        .expect("other budget");
    let bytes = to_bytes(response.into_body(), 4096).await.expect("budget");
    let budget: Value = serde_json::from_slice(&bytes).expect("JSON");
    assert_eq!(budget["budget_usd"], json!(2.0));
    assert_eq!(budget["spent_usd"], json!(0.0));
}

#[test]
fn a_catalog_priced_request_reserves_its_quote_and_settles_its_cost() {
    let root = tempfile::tempdir().expect("data dir");
    let state = state(root.path());
    let id = token(&state, Some(1_000_000));
    let request = body("priced-model");
    let estimate = crate::token_reservation::estimate(&request);

    let guard = admit(&state, &id, &request, None).expect("admitted");
    assert!(guard.is_priced());
    assert_eq!(
        budget(&state, &id).reserved_microusd,
        PRICED.quote(estimate.input, estimate.output)
    );

    guard.settle_response(&json!({"usage": {"input_tokens": 60,
        "cache_read_input_tokens": 40, "output_tokens": 200}}));
    let settled = budget(&state, &id);
    // 60 × $5 + 40 × $0.50 + 200 × $25 per million tokens.
    assert_eq!(
        (settled.spent_microusd, settled.reserved_microusd),
        (300 + 20 + 5_000, 0)
    );
}

#[test]
fn an_unsettled_request_releases_its_reservation_without_spending() {
    let root = tempfile::tempdir().expect("data dir");
    let state = state(root.path());
    let id = token(&state, Some(1_000_000));
    drop(admit(&state, &id, &body("priced-model"), None).expect("admitted"));
    let released = budget(&state, &id);
    assert_eq!(
        (released.spent_microusd, released.reserved_microusd),
        (0, 0)
    );
}

#[test]
fn a_request_whose_worst_case_does_not_fit_is_refused_before_any_call() {
    let root = tempfile::tempdir().expect("data dir");
    let state = state(root.path());
    // 200 output tokens alone cost 5,000 micro-USD at $25 per million.
    let id = token(&state, Some(1_000));
    // `ReservationGuard` has no `Debug`, so `expect_err` is unavailable.
    let Err(refused) = admit(&state, &id, &body("priced-model"), None) else {
        panic!("expected the over-budget request to be refused");
    };
    let TokenError::BudgetExceeded(facts) = refused else {
        panic!("expected BudgetExceeded, got {refused:?}");
    };
    assert_eq!(facts.remaining_microusd, 1_000);
    assert!(facts.reset_at.is_some());
    assert_eq!(budget(&state, &id).reserved_microusd, 0);
}

#[test]
fn a_budgeted_token_refuses_a_model_without_a_price() {
    let root = tempfile::tempdir().expect("data dir");
    let state = state(root.path());
    let id = token(&state, Some(1_000_000));
    for model in ["unpriced-model", "never-listed"] {
        assert!(matches!(
            admit(&state, &id, &body(model), None),
            Err(TokenError::BudgetPriceUnknown(name)) if name == model
        ));
    }
    // A call site's own price (a provider's live listing) fills the gap.
    assert!(admit_priced(&state, &id, &body("never-listed"), None, || Some(PRICED)).is_ok());
}

#[test]
fn an_unbudgeted_token_needs_no_price() {
    let root = tempfile::tempdir().expect("data dir");
    let state = state(root.path());
    let id = token(&state, None);
    let guard = admit(&state, &id, &body("never-listed"), None).expect("admitted");
    assert!(!guard.is_priced());
    guard.settle_response(&json!({"usage": {"input_tokens": 1, "output_tokens": 1}}));
    assert!(state.token_manager.budget_for(&id).expect("read").is_none());
}

#[test]
fn an_operator_override_beats_the_catalog_and_gemini_names_resolve() {
    let root = tempfile::tempdir().expect("data dir");
    std::fs::write(
        root.path().join("runtime.toml"),
        "[[pricing.model]]\nname = \"priced-*\"\ninput-per-mtok = 1\noutput-per-mtok = 2\n",
    )
    .expect("write runtime configuration");
    let state = state(root.path());
    assert_eq!(model_price(&state, "models/priced-model"), Some(PRICED));

    let arguments = [
        "router",
        "--data-dir",
        root.path().to_str().expect("utf-8 path"),
        "--token-secret",
        "spend-admission-test-signing-fixture",
    ];
    let (_, config) = crate::cli::try_parse_invocation(
        arguments
            .into_iter()
            .map(std::ffi::OsString::from)
            .collect(),
    )
    .expect("parse");
    state
        .request_log
        .install_runtime_config(config.expect("serving configuration"));
    let overridden = ModelPrice::from_usd(1.0, None, 2.0);
    assert_eq!(model_price(&state, "priced-model"), overridden);
    assert_eq!(model_price(&state, "models/priced-model"), overridden);
    assert_eq!(model_price(&state, "unpriced-model"), None);
}

/// A bare token count settles the guard: it is recorded against the token
/// and charged at the model's dearest rate, since its class is unknown.
#[test]
fn a_bare_token_count_settles_at_the_dearest_rate() {
    let root = tempfile::tempdir().expect("data dir");
    let state = state(root.path());
    let id = token(&state, Some(1_000_000));

    let guard = admit(&state, &id, &body("priced-model"), None).expect("admitted");
    guard.settle(300);
    let settled = budget(&state, &id);
    // 300 tokens at the $25-per-million output rate.
    assert_eq!(
        (settled.spent_microusd, settled.reserved_microusd),
        (7_500, 0)
    );
    let record = state.token_manager.store().get(&id).expect("read");
    assert_eq!(record.expect("stored").used_tokens, 300);
}

#[test]
fn providers_charge_the_same_list_price_and_distinct_actual_prices() {
    let root = tempfile::tempdir().expect("data dir");
    let state = state(root.path());
    let id = token(&state, Some(1_000_000));
    let now = crate::operation_context::now().timestamp();
    state
        .token_manager
        .set_budget(
            &id,
            Some(&TokenBudget::new(5_000, BudgetReset::None, now).with_basis(BudgetBasis::Actual)),
        )
        .expect("set actual budget");
    let request = body("priced-model");
    let paid = ProviderCost::registered("paid", ProviderKind::OpenAICompatible, None);
    let discounted = ProviderCost::registered(
        "discounted",
        ProviderKind::OpenAICompatible,
        Some(CostMultiplier::try_from(0.8).expect("valid multiplier")),
    );
    let subscription = ProviderCost::upstream(UpstreamProvider::Codex);

    let estimate = crate::token_reservation::estimate(&request);
    assert!(matches!(
        admit_on_route(&state, &id, &request, None, paid, || None),
        Err(TokenError::BudgetExceeded(_))
    ));
    let guard = admit_on_route(&state, &id, &request, None, discounted, || None)
        .expect("the discounted worst case fits");
    assert_eq!(
        budget(&state, &id).reserved_microusd,
        (PRICED.quote(estimate.input, estimate.output) * 8 + 5) / 10
    );

    let usage = json!({"usage": {"input_tokens": 60,
        "cache_read_input_tokens": 40, "output_tokens": 100}});
    guard.settle_response(&usage);
    let guard = admit_on_route(&state, &id, &request, None, subscription, || None)
        .expect("a subscription has a zero-dollar quote");
    guard.settle_response(&usage);

    let budget = budget(&state, &id);
    assert_eq!(budget.spent_microusd, 5_640);
    assert_eq!(budget.actual_spent(), 2_256);
    assert_eq!(budget.remaining(), 2_744);
    let report = crate::budget_usage::TokenBudgetUsage::new("spender", &budget);
    assert_eq!(
        serde_json::to_value(report).expect("serialize usage"),
        json!({
            "label": "spender", "budget_usd": 0.005, "budget_reset": "none",
            "budget_basis": "actual", "spent_usd": 0.00564, "spent_list_usd": 0.00564,
            "spent_actual_usd": 0.002_256, "reserved_usd": 0.0, "remaining_usd": 0.002_744,
            "reset_at": null
        })
    );
}

#[test]
fn only_actual_basis_can_admit_a_free_provider_without_list_price() {
    let root = tempfile::tempdir().expect("data dir");
    let state = state(root.path());
    let id = token(&state, Some(1_000));
    let request = body("unpriced-model");
    let subscription = ProviderCost::upstream(UpstreamProvider::Codex);
    assert!(matches!(
        admit_on_route(&state, &id, &request, None, subscription, || None),
        Err(TokenError::BudgetPriceUnknown(_))
    ));
    let now = crate::operation_context::now().timestamp();
    state
        .token_manager
        .set_budget(
            &id,
            Some(&TokenBudget::new(1_000, BudgetReset::Daily, now).with_basis(BudgetBasis::Actual)),
        )
        .expect("set actual budget");
    let guard = admit_on_route(&state, &id, &request, None, subscription, || None)
        .expect("free route requires no list price on actual basis");
    assert!(!guard.is_priced());
    guard.settle_response(&json!({"usage": {"input_tokens": 60, "output_tokens": 100}}));
    let budget = budget(&state, &id);
    assert_eq!((budget.spent_microusd, budget.actual_spent()), (0, 0));
}
