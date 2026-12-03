//! Monetary admission and settlement over one [`TokenRecord`] (issue #835).
//!
//! Pure functions, like [`super::budget`]: they decide whether a request fits
//! the token's dollar budget and its other bounds, and the stores run them
//! inside their locked read-modify-write through
//! [`super::TokenStore::update_record`]. Doing the money check in the same
//! mutation as the request counters is what keeps concurrent requests from
//! spending past the limit together.

use super::budget::{admit_request_reserving, settle_token_usage};
use super::{RequestAdmission, TokenRecord};

#[derive(Clone, Copy)]
pub(crate) struct SpendQuote {
    pub list: Option<u64>,
    pub actual: Option<u64>,
}

/// One record mutation run under a store's lock; returns whether it changed
/// the record.
pub type RecordUpdate<'a> = &'a mut dyn FnMut(Option<&mut TokenRecord>) -> bool;

/// The outcome of admitting a request against a token's dollar budget.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SpendAdmission {
    /// The money check passed (or the token has no budget), and the request
    /// controls decided. `budgeted` says a dollar reservation was made, which
    /// the caller must settle.
    Request {
        admission: RequestAdmission,
        budgeted: bool,
    },
    /// The request's worst-case cost does not fit what is left.
    BudgetExceeded {
        remaining_microusd: u64,
        reset_at: Option<i64>,
    },
    /// The token has a budget and the model has no known price, so its cost
    /// cannot be bounded. Refused rather than admitted unmetered.
    PriceUnknown,
}

/// What an admitted request reserved and what it turned out to spend.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Spend {
    pub reserved_tokens: u64,
    pub actual_tokens: u64,
    pub reserved_microusd: u64,
    pub actual_microusd: u64,
}

/// Apply every pre-request control plus the dollar budget.
///
/// `quote` is the request's worst-case cost in micro-USD, `None` when the
/// model has no price. The money check runs first so a refused request does
/// not consume a request or rate-limit slot; the dollar reservation is made
/// only once every other control has admitted the request.
#[must_use]
pub fn admit_request_spending(
    record: Option<&mut TokenRecord>,
    now: i64,
    reserve: u64,
    quote: Option<u64>,
) -> SpendAdmission {
    admit_priced_request(
        record,
        now,
        reserve,
        SpendQuote {
            list: quote,
            actual: quote,
        },
    )
    .0
}

pub(crate) fn admit_priced_request(
    record: Option<&mut TokenRecord>,
    now: i64,
    reserve: u64,
    quote: SpendQuote,
) -> (SpendAdmission, Option<u64>) {
    let Some(record) = record else {
        return (
            SpendAdmission::Request {
                admission: RequestAdmission::Admitted,
                budgeted: false,
            },
            None,
        );
    };
    let selected = if let Some(budget) = record.budget.as_mut() {
        budget.roll(now);
        let Some(quote) = budget.basis.select(quote.list, quote.actual) else {
            return (SpendAdmission::PriceUnknown, None);
        };
        if !budget.fits(quote) {
            return (
                SpendAdmission::BudgetExceeded {
                    remaining_microusd: budget.remaining(),
                    reset_at: budget.reset_at(),
                },
                None,
            );
        }
        Some(quote)
    } else {
        None
    };
    let admission = admit_request_reserving(Some(record), now, reserve);
    let reserved = selected.filter(|_| admission == RequestAdmission::Admitted);
    if let (Some(budget), Some(quote)) = (record.budget.as_mut(), reserved) {
        budget.reserve(quote);
    }
    (
        SpendAdmission::Request {
            admission,
            budgeted: reserved.is_some(),
        },
        reserved,
    )
}

/// Release a request's token and dollar reservations and record its spend.
pub const fn settle_spending(record: Option<&mut TokenRecord>, now: i64, spend: Spend) {
    settle_priced_spending(record, now, spend, spend.actual_microusd);
}

pub(crate) const fn settle_priced_spending(
    record: Option<&mut TokenRecord>,
    now: i64,
    spend: Spend,
    list_microusd: u64,
) {
    let Some(record) = record else {
        return;
    };
    settle_token_usage(Some(record), spend.reserved_tokens, spend.actual_tokens);
    if let Some(budget) = record.budget.as_mut() {
        budget.settle_both(
            now,
            spend.reserved_microusd,
            list_microusd,
            spend.actual_microusd,
        );
    }
}

#[cfg(test)]
#[path = "storage_spend_tests.rs"]
mod tests;
