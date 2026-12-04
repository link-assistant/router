//! Dollar-budget admission and settlement for client tokens (issue #835).
//!
//! The store-level rules live in [`crate::storage::admit_request_spending`]
//! and [`crate::storage::settle_spending`]; this module runs them under the
//! store's lock and maps their verdicts to [`TokenError`]s.
//!
//! A token without a budget keeps the original admission path
//! ([`crate::storage::TokenStore::try_admit_request_reserving`]) untouched, so
//! nothing about unbudgeted tokens changes.

use super::{BudgetFacts, DollarBudgetFacts, RotateOverrides, TokenError, TokenManager};
use crate::storage::{
    RequestAdmission, Spend, SpendAdmission, SpendQuote, StorageError, admit_priced_request,
    settle_priced_spending,
};
use crate::token_budget::{BudgetBasis, TokenBudget};

impl TokenManager {
    /// Enforce every per-token budget, including the dollar budget.
    ///
    /// `reserve` is the request's worst-case token count and `quote` yields
    /// its worst-case cost in micro-USD, `None` when `model` has no known
    /// price. `quote` runs only for a token that has a dollar budget, so
    /// unbudgeted requests never pay for a price lookup.
    /// Returns whether a dollar reservation was made; the caller must settle
    /// the request with [`TokenManager::settle_spending`], passing that flag.
    pub fn enforce_spending_budget(
        &self,
        token_id: &str,
        reserve: u64,
        quote: impl FnOnce() -> Option<u64>,
        model: &str,
    ) -> Result<bool, TokenError> {
        self.enforce_priced_budget(
            token_id,
            reserve,
            || {
                let price = quote();
                SpendQuote {
                    list: price,
                    actual: price,
                }
            },
            model,
        )
        .map(|reserved| reserved.is_some())
    }

    pub(crate) fn enforce_priced_budget(
        &self,
        token_id: &str,
        reserve: u64,
        quote: impl FnOnce() -> SpendQuote,
        model: &str,
    ) -> Result<Option<(u64, BudgetBasis)>, TokenError> {
        // An emergency-bypassed request has no record and must change none.
        if crate::emergency_auth::is_synthetic_id(token_id) {
            return Ok(None);
        }
        let budgeted = self
            .store
            .get(token_id)
            .map_err(|error| TokenError::Storage(error.to_string()))
            .inspect_err(|error| self.diagnostics.record_error(error, None))?
            .is_some_and(|record| record.budget.is_some());
        if !budgeted {
            return self.admit_unbudgeted(token_id, reserve).map(|()| None);
        }
        let quote = quote();
        let now = crate::operation_context::now().timestamp();
        let mut outcome = None;
        let stored = self.store.update_record(token_id, &mut |mut record| {
            let before = record.as_deref().cloned();
            let basis = record
                .as_deref()
                .and_then(|record| record.budget.as_ref())
                .map_or_else(BudgetBasis::default, |budget| budget.basis);
            let (verdict, reserved) =
                admit_priced_request(record.as_deref_mut(), now, reserve, quote);
            outcome = Some((verdict, reserved.map(|amount| (amount, basis))));
            before.as_ref() != record.as_deref()
        });
        let verdict = match (stored, outcome) {
            (Err(error), _) => Err(TokenError::Storage(error.to_string())),
            (Ok(()), None) => Err(TokenError::Storage(
                "the store did not run the budget check".to_string(),
            )),
            (Ok(()), Some((SpendAdmission::Request { admission, .. }, reserved))) => self
                .admission_verdict(token_id, Ok(admission))
                .map(|()| reserved),
            (
                Ok(()),
                Some((
                    SpendAdmission::BudgetExceeded {
                        remaining_microusd,
                        reset_at,
                    },
                    _,
                )),
            ) => Err(TokenError::BudgetExceeded(DollarBudgetFacts {
                remaining_microusd,
                reset_at,
            })),
            (Ok(()), Some((SpendAdmission::PriceUnknown, _))) => {
                Err(TokenError::BudgetPriceUnknown(model.to_string()))
            }
        };
        verdict.inspect_err(|error| self.diagnostics.record_error(error, None))
    }

    /// Release a request's reservations and record what it spent.
    ///
    /// `budgeted` is what [`TokenManager::enforce_spending_budget`] returned.
    pub fn settle_spending(
        &self,
        token_id: &str,
        spend: Spend,
        budgeted: bool,
    ) -> Result<(), TokenError> {
        if !budgeted {
            return self.settle_token_usage(token_id, spend.reserved_tokens, spend.actual_tokens);
        }
        self.settle_priced_spending(token_id, spend, spend.actual_microusd)
    }

    pub(crate) fn settle_priced_spending(
        &self,
        token_id: &str,
        spend: Spend,
        list_microusd: u64,
    ) -> Result<(), TokenError> {
        if crate::emergency_auth::is_synthetic_id(token_id) {
            return Ok(());
        }
        let now = crate::operation_context::now().timestamp();
        self.store
            .update_record(token_id, &mut |record| {
                let found = record.is_some();
                settle_priced_spending(record, now, spend, list_microusd);
                found
            })
            .map_err(|error| TokenError::Storage(error.to_string()))
    }

    /// Set or clear a token's dollar budget.
    pub fn set_budget(
        &self,
        token_id: &str,
        budget: Option<&TokenBudget>,
    ) -> Result<(), TokenError> {
        let mut found = false;
        self.store
            .update_record(token_id, &mut |record| {
                let Some(record) = record else {
                    return false;
                };
                found = true;
                record.budget = budget.cloned();
                true
            })
            .map_err(|error| TokenError::Storage(error.to_string()))?;
        if found {
            Ok(())
        } else {
            Err(TokenError::NotFound(token_id.to_string()))
        }
    }

    /// A token's dollar budget as of now, with a finished daily period rolled
    /// over so the figures describe the current one.
    pub fn budget_for(&self, token_id: &str) -> Result<Option<TokenBudget>, TokenError> {
        let now = crate::operation_context::now().timestamp();
        self.store
            .get(token_id)
            .map(|record| {
                record.and_then(|record| record.budget).map(|mut budget| {
                    budget.roll(now);
                    budget
                })
            })
            .map_err(|error| TokenError::Storage(error.to_string()))
    }

    /// Map a store's request admission to the manager's verdict.
    pub(super) fn admission_verdict(
        &self,
        token_id: &str,
        admission: Result<RequestAdmission, StorageError>,
    ) -> Result<(), TokenError> {
        match admission {
            Ok(RequestAdmission::Admitted) => Ok(()),
            // The counts are in the record the store just compared against,
            // so the rejection can say how far over the bound the caller is
            // rather than only that they are (issue #355).
            Ok(RequestAdmission::RequestLimitExceeded) => Err(TokenError::LimitExceeded(
                self.budget_facts(token_id, |record| {
                    record.max_requests.map(|limit| BudgetFacts {
                        used: record.used_requests,
                        limit,
                    })
                }),
            )),
            Ok(RequestAdmission::TokenLimitExceeded) => Err(TokenError::TokenLimitExceeded(
                self.budget_facts(token_id, |record| {
                    record.max_tokens.map(|limit| BudgetFacts {
                        used: record.used_tokens,
                        limit,
                    })
                }),
            )),
            Ok(RequestAdmission::RateLimitExceeded) => Err(TokenError::RateLimitExceeded),
            Err(e) => Err(TokenError::Storage(e.to_string())),
        }
    }
}

/// The dollar budget a rotated token's replacement carries.
///
/// Without overrides the stored budget carries over with its period spend,
/// so rotating is never a way to reset it. A limit gives an unbudgeted token
/// a fresh budget; a reset alone has no limit to apply to and is refused.
pub(super) fn rotated_budget(
    current: Option<&TokenBudget>,
    overrides: &RotateOverrides<'_>,
) -> Result<Option<TokenBudget>, TokenError> {
    let now = crate::operation_context::now().timestamp();
    match (current, overrides.budget_limit_microusd) {
        (Some(budget), limit) => Ok(Some(
            budget
                .carried(limit, overrides.budget_reset, now)
                .with_basis(overrides.budget_basis.unwrap_or(budget.basis)),
        )),
        (None, Some(limit)) => Ok(Some(
            TokenBudget::new(limit, overrides.budget_reset.unwrap_or_default(), now)
                .with_basis(overrides.budget_basis.unwrap_or_default()),
        )),
        (None, None) if overrides.budget_reset.is_some() => Err(TokenError::Invalid(
            "budget_reset needs budget_usd on a token without a dollar budget".to_string(),
        )),
        (None, None) if overrides.budget_basis.is_some() => Err(TokenError::Invalid(
            "budget_basis needs budget_usd on a token without a dollar budget".to_string(),
        )),
        (None, None) => Ok(None),
    }
}

#[cfg(test)]
#[path = "token_spend_tests.rs"]
mod tests;
