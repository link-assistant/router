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

#[test]
fn a_catalog_priced_request_reserves_its_quote_and_settles_its_cost() {
    let root = tempfile::tempdir().expect("data dir");
    let state = state(root.path());
    let id = token(&state, Some(1_000_000));
    let request = body("priced-model");
    let estimate = crate::token_reservation::estimate(&request);

    let guard = admit(&state, &id, &request, None).expect("admitted");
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
    guard.settle_response(&json!({"usage": {"input_tokens": 60, "output_tokens": 100}}));
    let budget = budget(&state, &id);
    assert_eq!((budget.spent_microusd, budget.actual_spent()), (0, 0));
}
