use super::{Spend, SpendAdmission, admit_request_spending, settle_spending};
use crate::storage::tests::sample_record;
use crate::storage::{MemoryTokenStore, RequestAdmission, TokenRecord, TokenStore};
use crate::token_budget::{BudgetReset, DAY_SECONDS, TokenBudget};

const MIDNIGHT: i64 = 1_700_006_400;

fn budgeted(limit: u64, reset: BudgetReset) -> TokenRecord {
    let mut record = sample_record("budgeted");
    record.budget = Some(TokenBudget::new(limit, reset, MIDNIGHT));
    record
}

const fn admitted(budgeted: bool) -> SpendAdmission {
    SpendAdmission::Request {
        admission: RequestAdmission::Admitted,
        budgeted,
    }
}

#[test]
fn a_token_without_a_budget_is_admitted_unmetered() {
    let mut record = sample_record("plain");
    assert_eq!(
        admit_request_spending(Some(&mut record), MIDNIGHT, 10, None),
        admitted(false)
    );
    assert_eq!(record.used_requests, 1);
    assert_eq!(
        admit_request_spending(None, MIDNIGHT, 10, Some(5)),
        admitted(false)
    );
}

#[test]
fn admission_reserves_the_quote_and_settlement_records_the_actual_cost() {
    let mut record = budgeted(1_000, BudgetReset::None);
    assert_eq!(
        admit_request_spending(Some(&mut record), MIDNIGHT, 100, Some(800)),
        admitted(true)
    );
    let budget = record.budget.clone().unwrap();
    assert_eq!(budget.reserved_microusd, 800);
    assert_eq!(record.reserved_tokens, 100);

    settle_spending(
        Some(&mut record),
        MIDNIGHT,
        Spend {
            reserved_tokens: 100,
            actual_tokens: 40,
            reserved_microusd: 800,
            actual_microusd: 250,
        },
    );
    let budget = record.budget.clone().unwrap();
    assert_eq!(budget.reserved_microusd, 0);
    assert_eq!(budget.spent_microusd, 250);
    assert_eq!(record.used_tokens, 40);
    assert_eq!(record.reserved_tokens, 0);
}

#[test]
fn a_quote_that_does_not_fit_is_refused_without_consuming_a_request() {
    let mut record = budgeted(1_000, BudgetReset::Daily);
    record.budget.as_mut().unwrap().spent_microusd = 900;
    assert_eq!(
        admit_request_spending(Some(&mut record), MIDNIGHT + 60, 0, Some(101)),
        SpendAdmission::BudgetExceeded {
            remaining_microusd: 100,
            reset_at: Some(MIDNIGHT + DAY_SECONDS),
        }
    );
    assert_eq!(record.used_requests, 0);
    assert_eq!(record.budget.as_ref().unwrap().reserved_microusd, 0);
}

#[test]
fn an_unpriced_model_is_refused_for_a_budgeted_token() {
    let mut record = budgeted(1_000, BudgetReset::None);
    assert_eq!(
        admit_request_spending(Some(&mut record), MIDNIGHT, 0, None),
        SpendAdmission::PriceUnknown
    );
    assert_eq!(record.used_requests, 0);
}

#[test]
fn a_request_limit_refusal_reserves_no_money() {
    let mut record = budgeted(1_000, BudgetReset::None);
    record.max_requests = Some(0);
    assert_eq!(
        admit_request_spending(Some(&mut record), MIDNIGHT, 0, Some(10)),
        SpendAdmission::Request {
            admission: RequestAdmission::RequestLimitExceeded,
            budgeted: false,
        }
    );
    assert_eq!(record.budget.as_ref().unwrap().reserved_microusd, 0);
}

#[test]
fn a_daily_budget_admits_again_after_midnight() {
    let mut record = budgeted(1_000, BudgetReset::Daily);
    record.budget.as_mut().unwrap().spent_microusd = 1_000;
    assert!(matches!(
        admit_request_spending(Some(&mut record), MIDNIGHT + 10, 0, Some(1)),
        SpendAdmission::BudgetExceeded { .. }
    ));
    assert_eq!(
        admit_request_spending(Some(&mut record), MIDNIGHT + DAY_SECONDS, 0, Some(1)),
        admitted(true)
    );
}

/// Concurrent admissions each see the others' reservations, so together they
/// can never commit more than the limit.
#[test]
fn concurrent_admissions_cannot_overshoot_the_limit() {
    let store = std::sync::Arc::new(MemoryTokenStore::new());
    store.put(budgeted(1_000, BudgetReset::None)).unwrap();
    // Spawn every thread before joining any, so the admissions race.
    let mut threads = Vec::new();
    for _ in 0..16 {
        let store = store.clone();
        threads.push(std::thread::spawn(move || {
            let mut outcome = None;
            store
                .update_record("budgeted", &mut |record: Option<&mut TokenRecord>| {
                    outcome = Some(admit_request_spending(record, MIDNIGHT, 0, Some(300)));
                    true
                })
                .unwrap();
            outcome.unwrap()
        }));
    }
    let admitted_count = threads
        .into_iter()
        .map(|thread| thread.join().unwrap())
        .filter(|outcome| *outcome == admitted(true))
        .count();
    assert_eq!(admitted_count, 3);
    let budget = store.get("budgeted").unwrap().unwrap().budget.unwrap();
    assert_eq!(budget.reserved_microusd, 900);
}

#[test]
fn restarting_releases_stale_dollar_reservations() {
    let store = MemoryTokenStore::new();
    let mut record = budgeted(1_000, BudgetReset::None);
    record.budget.as_mut().unwrap().reserved_microusd = 600;
    store.put(record).unwrap();
    assert_eq!(store.release_stale_reservations().unwrap(), 1);
    let budget = store.get("budgeted").unwrap().unwrap().budget.unwrap();
    assert_eq!(budget.reserved_microusd, 0);
}

/// Merging two copies of a token keeps the stricter budget: two budgets
/// reconcile to the larger spend and smaller limit, and a budget only one
/// copy still carries is restored rather than dropped (issue #835).
#[test]
fn merging_copies_reconciles_both_budgets_and_restores_a_lost_one() {
    let merged = |current: Option<TokenBudget>, other: Option<TokenBudget>| {
        let mut record = sample_record("merged");
        record.budget = current;
        let mut copy = record.clone();
        copy.budget = other;
        crate::storage::merge_safer_record(&mut record, &copy);
        record.budget
    };
    let spent = |limit: u64, spent_microusd: u64| TokenBudget {
        spent_microusd,
        ..TokenBudget::new(limit, BudgetReset::Daily, MIDNIGHT)
    };

    let both = merged(Some(spent(5_000, 100)), Some(spent(3_000, 700))).expect("kept");
    assert_eq!((both.limit_microusd, both.spent_microusd), (3_000, 700));

    let restored = merged(None, Some(spent(2_000, 400))).expect("restored");
    assert_eq!(
        (restored.limit_microusd, restored.spent_microusd),
        (2_000, 400)
    );

    let kept = merged(Some(spent(2_000, 400)), None).expect("kept");
    assert_eq!((kept.limit_microusd, kept.spent_microusd), (2_000, 400));
    assert_eq!(merged(None, None), None);
}
