//! Monetary budgets for client tokens (issue #835).
//!
//! A token may carry a dollar limit that is spent across every model it
//! reaches. Money is held as integer micro-USD so the record stays `Eq`, sums
//! are exact, and the store never rounds a balance differently from one
//! process to the next.
//!
//! Enforcement mirrors the `max_tokens` reservation contract
//! ([`crate::token_reservation`]): admission reserves the request's worst
//! case -- the estimated prompt plus its declared output cap, priced at the
//! model's rates -- inside the same locked read-modify-write that admits the
//! request, and settlement swaps that reservation for the cost the upstream
//! actually reported. Concurrent requests therefore cannot spend past the
//! limit together: each one must fit beside everything already reserved.

use serde::{Deserialize, Serialize};

/// Micro-USD in one US dollar.
pub const MICROUSD_PER_USD: u64 = 1_000_000;

/// Tokens a per-million price is quoted for.
const TOKENS_PER_PRICE_UNIT: u128 = 1_000_000;

/// Seconds in one budget day. Daily periods begin at 00:00 UTC.
pub const DAY_SECONDS: i64 = 86_400;

/// When a token's spent amount returns to zero.
#[derive(
    Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema,
)]
#[serde(rename_all = "lowercase")]
pub enum BudgetReset {
    /// The limit is a lifetime total for the token.
    #[default]
    None,
    /// The spent amount resets at every 00:00 UTC.
    Daily,
}

impl BudgetReset {
    /// Parse the wire spelling used by the management API and the CLI.
    #[must_use]
    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "none" => Some(Self::None),
            "daily" => Some(Self::Daily),
            _ => None,
        }
    }

    /// The wire spelling.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::None => "none",
            Self::Daily => "daily",
        }
    }
}

/// Which ledger a dollar limit enforces.
#[derive(
    Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema,
)]
#[serde(rename_all = "lowercase")]
pub enum BudgetBasis {
    /// Enforce the model's list price.
    #[default]
    List,
    /// Enforce the price after applying the selected provider's multiplier.
    Actual,
}

impl BudgetBasis {
    /// The wire spelling.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::List => "list",
            Self::Actual => "actual",
        }
    }

    pub(crate) const fn select<T: Copy>(self, list: T, actual: T) -> T {
        match self {
            Self::List => list,
            Self::Actual => actual,
        }
    }
}

/// A finite, non-negative multiplier applied to a provider's list cost.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(try_from = "f64", into = "f64")]
pub struct CostMultiplier(f64);

// The private field and checked deserialization exclude NaN.
impl Eq for CostMultiplier {}

impl TryFrom<f64> for CostMultiplier {
    type Error = &'static str;

    fn try_from(value: f64) -> Result<Self, Self::Error> {
        if value.is_finite() && value >= 0.0 {
            Ok(Self(value))
        } else {
            Err("cost_multiplier must be finite and non-negative")
        }
    }
}

impl From<CostMultiplier> for f64 {
    fn from(value: CostMultiplier) -> Self {
        value.0
    }
}

impl CostMultiplier {
    pub(crate) const FREE: Self = Self(0.0);
    pub(crate) const LIST: Self = Self(1.0);

    #[allow(
        clippy::cast_possible_truncation,
        clippy::cast_precision_loss,
        clippy::cast_sign_loss
    )]
    pub(crate) fn apply(self, list: u64) -> u64 {
        if self == Self::LIST {
            return list;
        }
        (list as f64 * self.0).round() as u64
    }
}

/// A token's dollar limit and what the current period has spent against it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema)]
pub struct TokenBudget {
    /// The limit, in micro-USD.
    pub limit_microusd: u64,
    /// When the spent amount resets.
    #[serde(default)]
    pub reset: BudgetReset,
    /// Which ledger is enforced by the limit.
    #[serde(default)]
    pub basis: BudgetBasis,
    /// List cost settled during the current period, in micro-USD.
    #[serde(default)]
    pub spent_microusd: u64,
    /// Actual cost in micro-USD. Old records use their historical list spend.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub spent_actual_microusd: Option<u64>,
    /// Cost reserved on the selected basis by requests that have yet to settle.
    #[serde(default)]
    pub reserved_microusd: u64,
    /// Unix time the current period began (00:00 UTC for a daily budget).
    #[serde(default)]
    pub period_started_at: i64,
}

impl TokenBudget {
    /// A fresh budget whose first period contains `now`.
    #[must_use]
    pub const fn new(limit_microusd: u64, reset: BudgetReset, now: i64) -> Self {
        Self {
            limit_microusd,
            reset,
            basis: BudgetBasis::List,
            spent_microusd: 0,
            spent_actual_microusd: Some(0),
            reserved_microusd: 0,
            period_started_at: period_start(reset, now),
        }
    }

    /// Select which ledger the limit enforces.
    #[must_use]
    pub const fn with_basis(mut self, basis: BudgetBasis) -> Self {
        self.basis = basis;
        self
    }

    /// Actual spend, using the previous ledger for records written before dual accounting.
    #[must_use]
    pub const fn actual_spent(&self) -> u64 {
        match self.spent_actual_microusd {
            Some(spent) => spent,
            None => self.spent_microusd,
        }
    }

    /// Start a new period when the current one has ended.
    ///
    /// Only the period spend returns to zero: reservations still belong to
    /// requests in flight and are released by their own settlement.
    pub const fn roll(&mut self, now: i64) {
        if let Some(reset_at) = self.reset_at()
            && now >= reset_at
        {
            self.spent_microusd = 0;
            self.spent_actual_microusd = Some(0);
            self.period_started_at = period_start(self.reset, now);
        }
    }

    /// When the current period ends, if it ever does.
    #[must_use]
    pub const fn reset_at(&self) -> Option<i64> {
        match self.reset {
            BudgetReset::None => None,
            BudgetReset::Daily => Some(self.period_started_at.saturating_add(DAY_SECONDS)),
        }
    }

    /// Spend on the ledger enforced by the budget.
    #[must_use]
    pub const fn spent_for_basis(&self) -> u64 {
        self.basis.select(self.spent_microusd, self.actual_spent())
    }

    /// Spent plus reserved.
    #[must_use]
    pub const fn committed(&self) -> u64 {
        self.spent_for_basis()
            .saturating_add(self.reserved_microusd)
    }

    /// What is left for new requests, after spend and open reservations.
    #[must_use]
    pub const fn remaining(&self) -> u64 {
        self.limit_microusd.saturating_sub(self.committed())
    }

    /// Whether a request whose worst case costs `quote` still fits.
    ///
    /// `>= limit` (not `>`) keeps an exhausted budget refusing even a request
    /// that is quoted at nothing.
    #[must_use]
    pub const fn fits(&self, quote: u64) -> bool {
        let committed = self.committed();
        committed < self.limit_microusd && quote <= self.limit_microusd - committed
    }

    /// Reserve `quote` for an admitted request.
    pub const fn reserve(&mut self, quote: u64) {
        self.reserved_microusd = self.reserved_microusd.saturating_add(quote);
    }

    /// Release `reserved` and record `actual` against the current period.
    pub const fn settle(&mut self, now: i64, reserved: u64, actual: u64) {
        self.settle_both(now, reserved, actual, actual);
    }

    /// Release the selected reservation and record both costs.
    pub(crate) const fn settle_both(&mut self, now: i64, reserved: u64, list: u64, actual: u64) {
        self.roll(now);
        self.reserved_microusd = self.reserved_microusd.saturating_sub(reserved);
        self.spent_actual_microusd = Some(self.actual_spent().saturating_add(actual));
        self.spent_microusd = self.spent_microusd.saturating_add(list);
    }

    /// The budget a replacement credential inherits on rotation.
    ///
    /// The period's spend carries over, so a rotation can never hand the
    /// holder fresh money. Reservations stay behind: the requests that made
    /// them settle against the credential they were admitted under. A new
    /// `limit` or `reset` replaces the stored one; changing the reset starts
    /// a period of the new kind that contains `now`.
    #[must_use]
    pub fn carried(&self, limit: Option<u64>, reset: Option<BudgetReset>, now: i64) -> Self {
        let mut next = self.clone();
        next.roll(now);
        next.reserved_microusd = 0;
        if let Some(limit) = limit {
            next.limit_microusd = limit;
        }
        if let Some(reset) = reset
            && reset != next.reset
        {
            next.reset = reset;
            next.period_started_at = period_start(reset, now);
        }
        next
    }

    /// Reconcile two copies of one budget, keeping the one that has spent more.
    ///
    /// A later period supersedes an earlier one; within one period the larger
    /// spend and reservation win, so a lagging projection can never hand a
    /// client back money it already used.
    pub fn merge(&mut self, other: &Self) {
        if other.period_started_at > self.period_started_at {
            self.period_started_at = other.period_started_at;
            self.spent_microusd = other.spent_microusd;
            self.spent_actual_microusd = other.spent_actual_microusd;
        } else if other.period_started_at == self.period_started_at {
            self.spent_actual_microusd = Some(self.actual_spent().max(other.actual_spent()));
            self.spent_microusd = self.spent_microusd.max(other.spent_microusd);
        }
        self.reserved_microusd = self.reserved_microusd.max(other.reserved_microusd);
        self.limit_microusd = self.limit_microusd.min(other.limit_microusd);
    }
}

/// The first second of the period that contains `now`.
const fn period_start(reset: BudgetReset, now: i64) -> i64 {
    match reset {
        BudgetReset::None => now,
        BudgetReset::Daily => now.saturating_sub(now.rem_euclid(DAY_SECONDS)),
    }
}

/// Convert a dollar amount to micro-USD.
///
/// `None` for anything that is not a finite, non-negative amount that fits.
#[must_use]
#[allow(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    clippy::cast_precision_loss
)]
pub fn usd_to_microusd(usd: f64) -> Option<u64> {
    let micro = (usd * MICROUSD_PER_USD as f64).round();
    if micro.is_finite() && micro >= 0.0 && micro <= u64::MAX as f64 / 2.0 {
        Some(micro as u64)
    } else {
        None
    }
}

/// Convert micro-USD to dollars for display.
#[must_use]
#[allow(clippy::cast_precision_loss)]
pub fn microusd_to_usd(micro: u64) -> f64 {
    micro as f64 / MICROUSD_PER_USD as f64
}

/// Validate a requested budget limit: a finite dollar amount above zero.
pub fn limit_from_usd(usd: f64) -> Result<u64, String> {
    match usd_to_microusd(usd) {
        Some(micro) if usd > 0.0 && micro > 0 => Ok(micro),
        _ => Err(format!(
            "budget_usd must be a finite amount of at least 0.000001 USD, got {usd}"
        )),
    }
}

/// Build the budget requested at issuance, if the operator supplied a limit.
pub(crate) fn requested_budget(
    usd: Option<f64>,
    reset: Option<BudgetReset>,
    basis: Option<BudgetBasis>,
) -> Result<Option<TokenBudget>, String> {
    match usd {
        Some(usd) => Ok(Some(
            TokenBudget::new(
                limit_from_usd(usd)?,
                reset.unwrap_or_default(),
                crate::operation_context::now().timestamp(),
            )
            .with_basis(basis.unwrap_or_default()),
        )),
        None if reset.is_some() => Err("budget_reset needs budget_usd".to_string()),
        None if basis.is_some() => Err("budget_basis needs budget_usd".to_string()),
        None => Ok(None),
    }
}

/// A model's prices, in micro-USD per million tokens.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ModelPrice {
    /// Uncached prompt tokens (and cache writes).
    pub input: u64,
    /// Prompt tokens served from the provider's cache.
    pub cached_input: u64,
    /// Generated tokens, including reasoning tokens.
    pub output: u64,
}

impl ModelPrice {
    /// Build a price from per-million dollar rates.
    ///
    /// A missing cached-input rate is charged as uncached input, which can only
    /// overstate the cost.
    #[must_use]
    pub fn from_usd(input: f64, cached_input: Option<f64>, output: f64) -> Option<Self> {
        let input = usd_to_microusd(input)?;
        Some(Self {
            input,
            cached_input: cached_input.map_or(Some(input), usd_to_microusd)?,
            output: usd_to_microusd(output)?,
        })
    }

    /// The most a request of `input` prompt and `output` generated tokens can cost.
    #[must_use]
    pub fn quote(&self, input: u64, output: u64) -> u64 {
        let input_rate = self.input.max(self.cached_input);
        price(input, input_rate).saturating_add(price(output, self.output))
    }

    /// What reported usage cost.
    #[must_use]
    pub fn cost(&self, usage: &PricedUsage) -> u64 {
        // Tokens a provider reported without saying which side they were on
        // are charged at the dearer rate, so the spend is never understated.
        let dearest = self.input.max(self.cached_input).max(self.output);
        price(usage.input, self.input)
            .saturating_add(price(usage.cached_input, self.cached_input))
            .saturating_add(price(usage.output, self.output))
            .saturating_add(price(usage.unclassified, dearest))
    }
}

/// Reported usage split by the rate each part is charged at.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct PricedUsage {
    /// Uncached prompt tokens and cache writes.
    pub input: u64,
    /// Prompt tokens read from the provider's cache.
    pub cached_input: u64,
    /// Generated tokens.
    pub output: u64,
    /// Tokens the response counted only as a total.
    pub unclassified: u64,
}

/// `tokens` at `rate` micro-USD per million, rounded up to a whole micro-USD.
fn price(tokens: u64, rate: u64) -> u64 {
    let micro = (u128::from(tokens) * u128::from(rate)).div_ceil(TOKENS_PER_PRICE_UNIT);
    u64::try_from(micro).unwrap_or(u64::MAX)
}

#[cfg(test)]
#[path = "token_budget_tests.rs"]
mod tests;
