//! The persisted form of a token's dollar budget (issue #835).
//!
//! One JSON string field, like `model_policy`, so the Links Notation record
//! stays a flat set of scalars and a store written before budgets existed
//! keeps loading: an absent or null field is "no budget".

use crate::token_budget::TokenBudget;

pub(super) fn encode(budget: &TokenBudget) -> String {
    serde_json::to_string(budget).expect("token budget is JSON serializable")
}

pub(super) fn decode(raw: Option<&str>) -> Result<Option<TokenBudget>, String> {
    raw.map(|raw| serde_json::from_str(raw).map_err(|error| format!("budget: {error}")))
        .transpose()
}
