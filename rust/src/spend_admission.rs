//! Admit a proxied request against every per-token budget (issue #835).
//!
//! Each model-calling handler runs the same steps before it contacts an
//! upstream: estimate the request's worst-case tokens, price them when the
//! model is known, reserve applicable limits under the store's lock, and bind
//! the reservations to a [`ReservationGuard`] that settles them with the
//! reported usage (or releases them on any early return).
//!
//! A model's price is the operator's `pricing` override from the runtime
//! configuration when one matches, otherwise the price its discovered catalog
//! record publishes.

use serde_json::Value;

use crate::app_state::AppState;
use crate::config::UpstreamProvider;
use crate::providers::{ProviderKind, ResolvedProvider};
use crate::storage::SpendQuote;
use crate::token::TokenError;
use crate::token_budget::{CostMultiplier, ModelPrice};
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
/// upstream model a client alias resolved to.
pub fn admit_priced(
    state: &AppState,
    token_id: &str,
    body: &Value,
    model: Option<&str>,
    fallback: impl FnOnce() -> Option<ModelPrice>,
) -> Result<ReservationGuard, TokenError> {
    admit_on_route(
        state,
        token_id,
        body,
        model,
        ProviderCost::upstream(state.upstream_provider),
        fallback,
    )
}

#[derive(Clone, Copy)]
pub(crate) struct ProviderCost<'a> {
    name: &'a str,
    multiplier: CostMultiplier,
}

impl<'a> ProviderCost<'a> {
    pub(crate) const fn upstream(provider: UpstreamProvider) -> Self {
        let multiplier = if provider.subscription_provider().is_some()
            || matches!(provider, UpstreamProvider::ZaiCodingPlan)
        {
            CostMultiplier::FREE
        } else {
            CostMultiplier::LIST
        };
        Self {
            name: provider.as_str(),
            multiplier,
        }
    }

    pub(crate) fn registered(
        name: &'a str,
        kind: ProviderKind,
        multiplier: Option<CostMultiplier>,
    ) -> Self {
        let default = if kind == ProviderKind::ZaiCodingPlan {
            CostMultiplier::FREE
        } else {
            CostMultiplier::LIST
        };
        Self {
            name,
            multiplier: multiplier.unwrap_or(default),
        }
    }

    pub(crate) fn resolved(provider: &'a ResolvedProvider) -> Self {
        Self::registered(&provider.name, provider.kind, provider.cost_multiplier)
    }
}

/// Reserve the selected ledger and retain the route's rates through settlement.
pub(crate) fn admit_on_route(
    state: &AppState,
    token_id: &str,
    body: &Value,
    model: Option<&str>,
    provider: ProviderCost<'_>,
    fallback: impl FnOnce() -> Option<ModelPrice>,
) -> Result<ReservationGuard, TokenError> {
    let estimate = crate::token_reservation::estimate(body);
    let model = model
        .filter(|model| !model.is_empty())
        .or_else(|| body.get("model").and_then(Value::as_str))
        .unwrap_or_default();
    let resolve_price = || model_price(state, model).or_else(fallback);
    let mut resolve_price = Some(resolve_price);
    let mut price = None;
    let mut multiplier = provider.multiplier;
    let reserved = state.token_manager.enforce_priced_budget(
        token_id,
        estimate.total(),
        || {
            multiplier = state
                .request_log
                .runtime_config()
                .and_then(|config| config.provider_multiplier(provider.name))
                .unwrap_or(provider.multiplier);
            price = resolve_price.take().and_then(|lookup| lookup());
            let list = price.map(|rate| rate.quote(estimate.input, estimate.output));
            let actual = if multiplier == CostMultiplier::FREE {
                Some(0)
            } else {
                list.map(|list| multiplier.apply(list))
            };
            SpendQuote { list, actual }
        },
        model,
    )?;
    if let Some(lookup) = resolve_price {
        price = lookup();
    }
    let money = reserved.map(|(reserved_microusd, basis)| {
        (
            MoneyReservation {
                price: price.unwrap_or_default(),
                reserved_microusd,
            },
            multiplier,
            basis,
        )
    });
    Ok(
        ReservationGuard::new(state.token_manager.clone(), token_id, estimate.total())
            .with_priced_money(money)
            .report_cost(price),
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
