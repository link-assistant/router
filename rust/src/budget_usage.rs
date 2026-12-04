//! Per-token dollar-budget figures for `GET /api/management/usage` (issue #835).
//!
//! The usage snapshot otherwise reports in-memory counters; these figures come
//! from the token store, so they survive restarts and agree with what the
//! proxy admits against.

use std::collections::HashMap;

use serde::Serialize;

use crate::token::TokenManager;
use crate::token_budget::{BudgetBasis, BudgetReset, TokenBudget, microusd_to_usd};

/// Dollar figures visible to an authenticated token.
#[derive(Debug, Default, PartialEq, Serialize, schemars::JsonSchema)]
pub struct ClientBudgetUsage {
    /// Spending limit, or null when the token has no dollar budget.
    pub budget_usd: Option<f64>,
    /// Settled cost during the current period on the enforced basis.
    pub spent_usd: f64,
    /// Cost reserved by requests still in flight.
    pub reserved_usd: f64,
    /// Amount still available to reserve, or null when there is no dollar budget.
    pub remaining_usd: Option<f64>,
    /// When the current period ends (RFC 3339), if it resets.
    pub reset_at: Option<String>,
}

impl ClientBudgetUsage {
    fn new(budget: &TokenBudget) -> Self {
        Self {
            budget_usd: Some(microusd_to_usd(budget.limit_microusd)),
            spent_usd: microusd_to_usd(budget.spent_for_basis()),
            reserved_usd: microusd_to_usd(budget.reserved_microusd),
            remaining_usd: Some(microusd_to_usd(budget.remaining())),
            reset_at: budget.reset_at().map(rfc3339),
        }
    }
}

/// Read only the active record identified by the authenticated subject.
pub(crate) fn for_client(
    manager: &TokenManager,
    id: &str,
) -> Result<Option<ClientBudgetUsage>, crate::storage::StorageError> {
    let now = crate::operation_context::now().timestamp();
    let Some(record) = manager
        .store()
        .get(id)?
        .filter(|record| !record.revoked && record.expires_at > now)
    else {
        return Ok(None);
    };
    Ok(Some(record.budget.map_or_else(
        ClientBudgetUsage::default,
        |mut budget| {
            budget.roll(now);
            ClientBudgetUsage::new(&budget)
        },
    )))
}

/// One token's dollar budget as of the moment the snapshot was taken.
#[derive(Debug, Clone, PartialEq, Serialize, schemars::JsonSchema)]
pub struct TokenBudgetUsage {
    /// Label the token was issued with (empty when none was given).
    pub label: String,
    /// The limit, in USD.
    pub budget_usd: f64,
    /// When the spent amount resets.
    pub budget_reset: BudgetReset,
    /// Ledger enforced by the limit.
    #[schemars(default)]
    pub budget_basis: BudgetBasis,
    /// List cost settled during the current period, in USD.
    pub spent_usd: f64,
    /// List cost settled during the current period, in USD.
    #[schemars(default)]
    pub spent_list_usd: f64,
    /// Cost settled at the selected providers' rates, in USD.
    #[schemars(default)]
    pub spent_actual_usd: f64,
    /// Cost reserved by requests still in flight on the enforced basis, in USD.
    pub reserved_usd: f64,
    /// What new requests may still reserve this period, in USD.
    pub remaining_usd: f64,
    /// When the current period ends (RFC 3339); null for a lifetime budget.
    pub reset_at: Option<String>,
}

impl TokenBudgetUsage {
    /// Report `budget` for a token labelled `label`.
    ///
    /// `budget` must already be rolled over to the current period.
    #[must_use]
    pub fn new(label: &str, budget: &TokenBudget) -> Self {
        Self {
            label: label.to_string(),
            budget_usd: microusd_to_usd(budget.limit_microusd),
            budget_reset: budget.reset,
            budget_basis: budget.basis,
            spent_usd: microusd_to_usd(budget.spent_microusd),
            spent_list_usd: microusd_to_usd(budget.spent_microusd),
            spent_actual_usd: microusd_to_usd(budget.actual_spent()),
            reserved_usd: microusd_to_usd(budget.reserved_microusd),
            remaining_usd: microusd_to_usd(budget.remaining()),
            reset_at: budget.reset_at().map(rfc3339),
        }
    }
}

/// The dollar budgets of every usable token that has one, keyed by token id.
///
/// Revoked and expired tokens can no longer spend, so they are left out.
/// A store that cannot be read yields an empty map: the rest of the usage
/// snapshot is still worth answering with.
#[must_use]
pub fn token_budgets(manager: &TokenManager) -> HashMap<String, TokenBudgetUsage> {
    let now = crate::operation_context::now().timestamp();
    let Ok(records) = manager.list_tokens() else {
        tracing::warn!("usage snapshot could not read the token store for dollar budgets");
        return HashMap::new();
    };
    records
        .into_iter()
        .filter(|record| !record.revoked && record.expires_at > now)
        .filter_map(|record| {
            let mut budget = record.budget?;
            budget.roll(now);
            Some((record.id, TokenBudgetUsage::new(&record.label, &budget)))
        })
        .collect()
}

fn rfc3339(seconds: i64) -> String {
    chrono::DateTime::from_timestamp(seconds, 0)
        .map_or_else(|| seconds.to_string(), |time| time.to_rfc3339())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::token::IssueRequest;

    #[test]
    fn only_live_budgeted_tokens_are_reported_with_their_period_figures() {
        let manager = TokenManager::new("usage-secret");
        let now = crate::operation_context::now().timestamp();
        let budget = TokenBudget::new(2_000_000, BudgetReset::Daily, now);
        let issue = |label: &str, budget: Option<TokenBudget>| {
            let token = manager
                .issue(&IssueRequest {
                    ttl_hours: 1,
                    label,
                    budget,
                    ..IssueRequest::default()
                })
                .expect("issue");
            manager.validate_token(&token).expect("validate").sub
        };
        let budgeted = issue("budgeted", Some(budget.clone()));
        let _plain = issue("plain", None);
        let revoked = issue("revoked", Some(budget));
        manager.revoke_token(&revoked).expect("revoke");
        assert!(
            manager
                .enforce_spending_budget(&budgeted, 1, || Some(500_000), "m")
                .expect("admit")
        );

        let budgets = token_budgets(&manager);
        assert_eq!(budgets.len(), 1, "{budgets:?}");
        let usage = &budgets[&budgeted];
        assert_eq!(usage.label, "budgeted");
        assert!((usage.budget_usd - 2.0).abs() < f64::EPSILON);
        assert!((usage.reserved_usd - 0.5).abs() < f64::EPSILON);
        assert!((usage.remaining_usd - 1.5).abs() < f64::EPSILON);
        assert!(usage.spent_usd.abs() < f64::EPSILON);
        assert_eq!(usage.budget_reset, BudgetReset::Daily);
        let reset_at = usage.reset_at.as_deref().expect("a daily budget resets");
        assert!(reset_at.ends_with("T00:00:00+00:00"), "{reset_at}");
    }
}
