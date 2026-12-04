use super::{
    BudgetBasis, BudgetReset, DAY_SECONDS, ModelPrice, PricedUsage, TokenBudget, limit_from_usd,
    microusd_to_usd, usd_to_microusd,
};

const MIDNIGHT: i64 = 1_700_006_400; // 2023-11-15T00:00:00Z

#[test]
fn dollars_convert_to_whole_micro_usd() {
    assert_eq!(usd_to_microusd(5.0), Some(5_000_000));
    assert_eq!(usd_to_microusd(0.000_000_4), Some(0));
    assert_eq!(usd_to_microusd(1.234_567_8), Some(1_234_568));
    assert_eq!(usd_to_microusd(-1.0), None);
    assert_eq!(usd_to_microusd(f64::NAN), None);
    assert_eq!(usd_to_microusd(f64::INFINITY), None);
    assert!((microusd_to_usd(2_500_000) - 2.5).abs() < f64::EPSILON);
}

#[test]
fn a_budget_limit_must_be_a_positive_amount() {
    assert_eq!(limit_from_usd(5.0), Ok(5_000_000));
    assert!(limit_from_usd(0.0).is_err());
    assert!(limit_from_usd(-3.0).is_err());
    assert!(limit_from_usd(0.000_000_1).is_err());
    assert!(limit_from_usd(f64::NAN).is_err());
}

#[test]
fn reset_parses_its_wire_spelling() {
    assert_eq!(BudgetReset::parse("daily"), Some(BudgetReset::Daily));
    assert_eq!(BudgetReset::parse(" None "), Some(BudgetReset::None));
    assert_eq!(BudgetReset::parse("weekly"), None);
    assert_eq!(BudgetReset::Daily.as_str(), "daily");
    assert_eq!(BudgetReset::default(), BudgetReset::None);
}

#[test]
fn a_daily_period_starts_at_utc_midnight_and_ends_a_day_later() {
    let budget = TokenBudget::new(1_000, BudgetReset::Daily, MIDNIGHT + 3_600);
    assert_eq!(budget.period_started_at, MIDNIGHT);
    assert_eq!(budget.reset_at(), Some(MIDNIGHT + DAY_SECONDS));

    let lifetime = TokenBudget::new(1_000, BudgetReset::None, MIDNIGHT + 3_600);
    assert_eq!(lifetime.reset_at(), None);
}

#[test]
fn rolling_into_a_new_day_zeroes_spend_but_keeps_open_reservations() {
    let mut budget = TokenBudget::new(1_000, BudgetReset::Daily, MIDNIGHT);
    budget.spent_microusd = 900;
    budget.reserved_microusd = 50;

    budget.roll(MIDNIGHT + DAY_SECONDS - 1);
    assert_eq!(budget.spent_microusd, 900, "still the same day");

    budget.roll(MIDNIGHT + DAY_SECONDS + 10);
    assert_eq!(budget.spent_microusd, 0);
    assert_eq!(budget.reserved_microusd, 50);
    assert_eq!(budget.period_started_at, MIDNIGHT + DAY_SECONDS);
    assert_eq!(
        budget.limit_microusd, 1_000,
        "the limit itself never resets"
    );
}

#[test]
fn a_lifetime_budget_never_rolls() {
    let mut budget = TokenBudget::new(1_000, BudgetReset::None, MIDNIGHT);
    budget.spent_microusd = 900;
    budget.roll(MIDNIGHT + 400 * DAY_SECONDS);
    assert_eq!(budget.spent_microusd, 900);
}

#[test]
fn fits_counts_spend_and_open_reservations() {
    let mut budget = TokenBudget::new(1_000, BudgetReset::None, MIDNIGHT);
    assert!(budget.fits(1_000));
    assert!(!budget.fits(1_001));
    budget.reserve(600);
    budget.spent_microusd = 300;
    assert_eq!(budget.remaining(), 100);
    assert!(budget.fits(100));
    assert!(!budget.fits(101));
    budget.spent_microusd = 400;
    assert!(
        !budget.fits(0),
        "an exhausted budget refuses even a free request"
    );
}

#[test]
fn settling_swaps_the_reservation_for_the_actual_cost() {
    let mut budget = TokenBudget::new(1_000, BudgetReset::None, MIDNIGHT);
    budget.reserve(700);
    budget.settle(MIDNIGHT, 700, 120);
    assert_eq!(budget.reserved_microusd, 0);
    assert_eq!(budget.spent_microusd, 120);
    assert_eq!(budget.remaining(), 880);
}

#[test]
fn merging_keeps_the_copy_that_spent_more() {
    let mut current = TokenBudget::new(1_000, BudgetReset::Daily, MIDNIGHT);
    current.spent_microusd = 100;
    let mut other = current.clone();
    other.spent_microusd = 300;
    other.reserved_microusd = 20;
    current.merge(&other);
    assert_eq!(current.spent_microusd, 300);
    assert_eq!(current.reserved_microusd, 20);

    let mut stale = TokenBudget::new(1_000, BudgetReset::Daily, MIDNIGHT);
    stale.spent_microusd = 900;
    let mut today = TokenBudget::new(1_000, BudgetReset::Daily, MIDNIGHT + DAY_SECONDS);
    today.spent_microusd = 10;
    today.merge(&stale);
    assert_eq!(
        today.spent_microusd, 10,
        "an older period never overrides a newer one"
    );
    stale.merge(&today);
    assert_eq!(stale.period_started_at, MIDNIGHT + DAY_SECONDS);
    assert_eq!(stale.spent_microusd, 10);
}

#[test]
fn quotes_charge_the_prompt_at_its_dearest_rate_and_round_up() {
    // $3 / $0.30 / $15 per million tokens.
    let price = ModelPrice::from_usd(3.0, Some(0.3), 15.0).unwrap();
    assert_eq!(price.quote(1_000, 4_096), 3_000 + 61_440);
    let cheap = ModelPrice::from_usd(0.5, None, 0.5).unwrap();
    assert_eq!(cheap.quote(1, 1), 2, "a fraction of a micro-USD rounds up");
    assert_eq!(price.quote(0, 0), 0);
}

#[test]
fn a_missing_cached_rate_is_charged_as_input() {
    let price = ModelPrice::from_usd(2.0, None, 8.0).unwrap();
    assert_eq!(price.cached_input, price.input);
    assert!(ModelPrice::from_usd(-1.0, None, 8.0).is_none());
}

#[test]
fn reported_usage_is_priced_per_part() {
    let price = ModelPrice::from_usd(3.0, Some(0.3), 15.0).unwrap();
    let usage = PricedUsage {
        input: 1_000,
        cached_input: 10_000,
        output: 500,
        unclassified: 0,
    };
    assert_eq!(price.cost(&usage), 3_000 + 3_000 + 7_500);

    let total_only = PricedUsage {
        unclassified: 1_000,
        ..PricedUsage::default()
    };
    assert_eq!(
        price.cost(&total_only),
        15_000,
        "an unsplit total is charged at the dearest rate"
    );
}

#[test]
fn an_old_budget_carries_historical_list_spend_into_the_actual_ledger() {
    let mut budget: TokenBudget = serde_json::from_value(serde_json::json!({
        "limit_microusd": 1000, "spent_microusd": 700, "reset": "daily",
        "period_started_at": 86400
    }))
    .expect("legacy record");
    assert_eq!(budget.basis, BudgetBasis::List);
    assert_eq!(budget.actual_spent(), 700);
    budget = budget.with_basis(BudgetBasis::Actual);
    budget.settle_both(86_500, 0, 200, 80);
    assert_eq!(budget.spent_microusd, 900);
    assert_eq!(budget.actual_spent(), 780);
    assert_eq!(budget.remaining(), 220);
    budget.roll(172_800);
    assert_eq!(budget.spent_microusd, 0);
    assert_eq!(budget.actual_spent(), 0);
}
