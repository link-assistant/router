//! Manager-level tests for dollar budgets (issue #835).

use super::super::*;
use crate::storage::Spend;
use crate::token_budget::{BudgetReset, TokenBudget};

fn budgeted(limit_microusd: u64, reset: BudgetReset) -> (TokenManager, String) {
    let manager = TokenManager::new("spend-secret");
    let token = manager.issue_token(1, "budgeted").expect("issue");
    let id = manager.validate_token(&token).expect("validate").sub;
    let now = crate::operation_context::now().timestamp();
    manager
        .set_budget(&id, Some(&TokenBudget::new(limit_microusd, reset, now)))
        .expect("set budget");
    (manager, id)
}

#[test]
fn an_unbudgeted_token_is_admitted_without_a_price() {
    let manager = TokenManager::new("spend-secret");
    let token = manager.issue_token(1, "plain").expect("issue");
    let id = manager.validate_token(&token).expect("validate").sub;
    assert!(matches!(
        manager.enforce_spending_budget(&id, 10, || None, "unpriced"),
        Ok(false)
    ));
}

#[test]
fn a_request_that_does_not_fit_is_refused_with_what_is_left() {
    let (manager, id) = budgeted(1_000, BudgetReset::Daily);
    assert!(matches!(
        manager.enforce_spending_budget(&id, 10, || Some(600), "m"),
        Ok(true)
    ));
    let refused = manager
        .enforce_spending_budget(&id, 10, || Some(600), "m")
        .expect_err("second request overshoots");
    let TokenError::BudgetExceeded(facts) = refused else {
        panic!("expected BudgetExceeded, got {refused:?}");
    };
    assert_eq!(facts.remaining_microusd, 400);
    assert!(facts.reset_at.is_some());
    // The refused request consumed no request slot.
    assert_eq!(manager.store().get(&id).unwrap().unwrap().used_requests, 1);
}

#[test]
fn settlement_swaps_the_reservation_for_the_actual_cost() {
    let (manager, id) = budgeted(1_000, BudgetReset::None);
    assert!(matches!(
        manager.enforce_spending_budget(&id, 10, || Some(900), "m"),
        Ok(true)
    ));
    manager
        .settle_spending(
            &id,
            Spend {
                reserved_tokens: 10,
                actual_tokens: 4,
                reserved_microusd: 900,
                actual_microusd: 250,
            },
            true,
        )
        .expect("settle");
    let budget = manager.budget_for(&id).unwrap().unwrap();
    assert_eq!(
        (
            budget.spent_microusd,
            budget.reserved_microusd,
            budget.remaining()
        ),
        (250, 0, 750)
    );
    assert_eq!(manager.store().get(&id).unwrap().unwrap().used_tokens, 4);
}

#[test]
fn a_budgeted_token_refuses_an_unpriced_model() {
    let (manager, id) = budgeted(1_000, BudgetReset::None);
    assert!(matches!(
        manager.enforce_spending_budget(&id, 10, || None, "mystery-model"),
        Err(TokenError::BudgetPriceUnknown(model)) if model == "mystery-model"
    ));
    // The legacy entry point cannot price a request, so it refuses too.
    assert!(matches!(
        manager.enforce_request_budget_reserving(&id, 10),
        Err(TokenError::BudgetPriceUnknown(_))
    ));
}

#[test]
fn set_budget_on_an_unknown_token_is_not_found() {
    let manager = TokenManager::new("spend-secret");
    assert!(matches!(
        manager.set_budget("missing", None),
        Err(TokenError::NotFound(_))
    ));
}

#[test]
fn concurrent_budgeted_requests_never_overshoot() {
    let (manager, id) = budgeted(1_000, BudgetReset::None);
    let admitted = std::sync::atomic::AtomicU64::new(0);
    std::thread::scope(|scope| {
        for _ in 0..16 {
            scope.spawn(|| {
                if manager
                    .enforce_spending_budget(&id, 1, || Some(300), "m")
                    .is_ok_and(|budgeted| budgeted)
                {
                    admitted.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                }
            });
        }
    });
    assert_eq!(admitted.into_inner(), 3);
    let budget = manager.budget_for(&id).unwrap().unwrap();
    assert_eq!(budget.reserved_microusd, 900);
}

#[test]
fn rotation_carries_the_period_spend_and_applies_overrides() {
    let (manager, id) = budgeted(1_000, BudgetReset::None);
    assert!(
        manager
            .enforce_spending_budget(&id, 1, || Some(300), "m")
            .expect("admit")
    );
    manager
        .settle_spending(
            &id,
            Spend {
                reserved_tokens: 1,
                actual_tokens: 1,
                reserved_microusd: 300,
                actual_microusd: 200,
            },
            true,
        )
        .expect("settle");
    let replacement = manager
        .rotate_token_with(
            &id,
            &RotateOverrides {
                budget_limit_microusd: Some(5_000),
                budget_reset: Some(BudgetReset::Daily),
                ..RotateOverrides::default()
            },
        )
        .expect("rotate");
    let next = manager.validate_token(&replacement).expect("validate").sub;
    let budget = manager.budget_for(&next).unwrap().unwrap();
    // A new reset kind starts a fresh period; the limit is replaced.
    assert_eq!(
        (
            budget.limit_microusd,
            budget.reset,
            budget.reserved_microusd
        ),
        (5_000, BudgetReset::Daily, 0)
    );

    // Without overrides the spend carries over unchanged.
    let (manager, id) = budgeted(1_000, BudgetReset::Daily);
    manager
        .settle_spending(
            &id,
            Spend {
                actual_microusd: 400,
                ..Spend::default()
            },
            true,
        )
        .expect("settle");
    let replacement = manager
        .rotate_token_with(&id, &RotateOverrides::default())
        .expect("rotate");
    let next = manager.validate_token(&replacement).expect("validate").sub;
    let budget = manager.budget_for(&next).unwrap().unwrap();
    assert_eq!((budget.spent_microusd, budget.remaining()), (400, 600));
}

#[test]
fn rotation_refuses_a_reset_without_a_limit_on_an_unbudgeted_token() {
    let manager = TokenManager::new("spend-secret");
    let token = manager.issue_token(1, "plain").expect("issue");
    let id = manager.validate_token(&token).expect("validate").sub;
    assert!(matches!(
        manager.rotate_token_with(
            &id,
            &RotateOverrides {
                budget_reset: Some(BudgetReset::Daily),
                ..RotateOverrides::default()
            },
        ),
        Err(TokenError::Invalid(_))
    ));
    let replacement = manager
        .rotate_token_with(
            &id,
            &RotateOverrides {
                budget_limit_microusd: Some(7),
                ..RotateOverrides::default()
            },
        )
        .expect("a limit gives the token a budget");
    let next = manager.validate_token(&replacement).expect("validate").sub;
    let budget = manager.budget_for(&next).unwrap().unwrap();
    assert_eq!(
        (budget.limit_microusd, budget.reset),
        (7, BudgetReset::None)
    );
}
