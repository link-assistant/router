//! Admit a proxied request against every per-token budget (issue #835).
//!
//! Each model-calling handler runs the same steps before it contacts an
//! upstream: estimate the request's worst-case tokens, price them when the
//! token has a dollar budget, reserve both under the store's lock, and bind
//! the reservations to a [`ReservationGuard`] that settles them with the
//! reported usage (or releases them on any early return).
//!
//! A model's price is the operator's `pricing` override from the runtime
//! configuration when one matches, otherwise the price its discovered catalog
//! record publishes.

use serde_json::Value;

use crate::app_state::AppState;
use crate::token::TokenError;
use crate::token_budget::ModelPrice;
use crate::usage::ReservationGuard;
use crate::usage_cost::MoneyReservation;

/// Reserve this request's worst case against `token_id`'s budgets.
///
/// `model` is the model the request will be priced as; `None` reads the
/// body's `model` field. A budgeted token is refused with
/// [`TokenError::BudgetPriceUnknown`] when the model has no price, and with
/// [`TokenError::BudgetExceeded`] when the worst case does not fit.
pub fn admit(
    state: &AppState,
    token_id: &str,
    body: &Value,
    model: Option<&str>,
) -> Result<ReservationGuard, TokenError> {
    admit_priced(state, token_id, body, model, || None)
}

/// [`admit`] with a `fallback` price for an otherwise unpriced model.
///
/// The fallback runs when neither an operator override nor the shared model
/// catalogs price `model`: it is the provider's own live listing, or the
/// upstream model a client alias resolved to. It runs only for a token with a
/// dollar budget.
pub fn admit_priced(
    state: &AppState,
    token_id: &str,
    body: &Value,
    model: Option<&str>,
    fallback: impl FnOnce() -> Option<ModelPrice>,
) -> Result<ReservationGuard, TokenError> {
    let estimate = crate::token_reservation::estimate(body);
    let model = model
        .filter(|model| !model.is_empty())
        .or_else(|| body.get("model").and_then(Value::as_str))
        .unwrap_or_default();
    let mut money = None;
    let budgeted = state.token_manager.enforce_spending_budget(
        token_id,
        estimate.total(),
        || {
            let price = model_price(state, model).or_else(fallback)?;
            let reserved_microusd = price.quote(estimate.input, estimate.output);
            money = Some(MoneyReservation {
                price,
                reserved_microusd,
            });
            Some(reserved_microusd)
        },
        model,
    )?;
    Ok(
        ReservationGuard::new(state.token_manager.clone(), token_id, estimate.total())
            .with_money(money.filter(|_| budgeted)),
    )
}

/// The price a dollar budget charges `model` at, if it has one: the
/// operator's override, else the shared model catalogs' published price.
#[must_use]
pub fn model_price(state: &AppState, model: &str) -> Option<ModelPrice> {
    override_price(state, model)
        .or_else(|| names(model).find_map(|name| state.model_catalogs.model_price(name)))
}

fn override_price(state: &AppState, model: &str) -> Option<ModelPrice> {
    let config = state.request_log.runtime_config()?;
    names(model).find_map(|name| config.model_price(name))
}

/// `model` as sent, then without a Gemini-style `models/` prefix.
fn names(model: &str) -> impl Iterator<Item = &str> {
    let model = model.trim();
    let bare = model.strip_prefix("models/").filter(|bare| *bare != model);
    std::iter::once(model)
        .chain(bare)
        .filter(|name| !name.is_empty())
}

#[cfg(test)]
#[path = "spend_admission_tests.rs"]
mod tests;
