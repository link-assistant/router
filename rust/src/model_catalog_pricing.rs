//! Model prices read from discovered catalog records (issue #835).
//!
//! Catalogs that publish prices do so in one of two shapes, either at the top
//! of the record or under `pricing`:
//!
//! - per million tokens: `input_per_mtok`, `cached_input_per_mtok` (or
//!   `cache_read_per_mtok`), `output_per_mtok`, with an optional `currency`;
//! - per token, as OpenRouter-style gateways publish them: `prompt`,
//!   `completion`, and `input_cache_read`.
//!
//! Values may be JSON numbers or decimal strings. A price in a currency other
//! than USD is ignored rather than converted, since a dollar budget cannot be
//! charged in it.

use serde_json::{Map, Value};

use super::ModelCatalogCache;
use crate::token_budget::ModelPrice;

/// Tokens a per-token price is scaled by to quote it per million.
const PER_MILLION: f64 = 1_000_000.0;

impl ModelCatalogCache {
    /// The catalog price for `model`, from the first record that names it and
    /// publishes a complete USD price.
    #[must_use]
    pub fn model_price(&self, model: &str) -> Option<ModelPrice> {
        let entries = self
            .entries
            .read()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let mut statuses: Vec<_> = entries.iter().collect();
        // Stable order, so two processes price one model the same way.
        statuses.sort_by(|(left, _), (right, _)| {
            (left.0.to_string(), &left.1).cmp(&(right.0.to_string(), &right.1))
        });
        let price = statuses
            .into_iter()
            .flat_map(|(_, status)| &status.records)
            .filter(|record| names(record, model))
            .find_map(|record| record_price(&record.raw));
        drop(entries);
        price
    }
}

fn names(record: &super::CatalogRecord, model: &str) -> bool {
    let id = record.canonical_id.as_str();
    id == model
        || id.strip_prefix("models/") == Some(model)
        || record.raw.get("id").and_then(Value::as_str) == Some(model)
}

/// A complete price published by one catalog record.
pub fn record_price(raw: &Map<String, Value>) -> Option<ModelPrice> {
    let source = raw.get("pricing").and_then(Value::as_object).unwrap_or(raw);
    if let Some(currency) = source.get("currency").and_then(Value::as_str)
        && !currency.trim().eq_ignore_ascii_case("usd")
    {
        return None;
    }
    if let (Some(input), Some(output)) = (
        rate(source, "input_per_mtok"),
        rate(source, "output_per_mtok"),
    ) {
        let cached =
            rate(source, "cached_input_per_mtok").or_else(|| rate(source, "cache_read_per_mtok"));
        return ModelPrice::from_usd(input, cached, output);
    }
    let input = rate(source, "prompt")? * PER_MILLION;
    let output = rate(source, "completion")? * PER_MILLION;
    let cached = rate(source, "input_cache_read").map(|rate| rate * PER_MILLION);
    ModelPrice::from_usd(input, cached, output)
}

fn rate(source: &Map<String, Value>, key: &str) -> Option<f64> {
    let rate = match source.get(key)? {
        Value::Number(number) => number.as_f64(),
        Value::String(text) => text.trim().parse::<f64>().ok(),
        _ => None,
    }?;
    // Gateways publish `-1` for "variable price"; that bounds nothing.
    (rate.is_finite() && rate >= 0.0).then_some(rate)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn price(raw: &Value) -> Option<ModelPrice> {
        record_price(raw.as_object().expect("object"))
    }

    #[test]
    fn per_million_prices_parse_from_strings_and_numbers() {
        assert_eq!(
            price(
                &json!({"pricing": {"input_per_mtok": "5", "output_per_mtok": 25,
                "cache_read_per_mtok": "0.5", "currency": "USD"}})
            ),
            Some(ModelPrice {
                input: 5_000_000,
                cached_input: 500_000,
                output: 25_000_000
            })
        );
        // Top-level fields and a missing cached rate.
        assert_eq!(
            price(&json!({"input_per_mtok": 1, "output_per_mtok": 2})),
            Some(ModelPrice {
                input: 1_000_000,
                cached_input: 1_000_000,
                output: 2_000_000
            })
        );
    }

    #[test]
    fn per_token_gateway_prices_scale_to_per_million() {
        assert_eq!(
            price(
                &json!({"pricing": {"prompt": "0.00000015", "completion": "0.0000006",
                "input_cache_read": "0.000000075"}})
            ),
            Some(ModelPrice {
                input: 150_000,
                cached_input: 75_000,
                output: 600_000
            })
        );
    }

    #[test]
    fn incomplete_foreign_or_variable_prices_are_unknown() {
        assert_eq!(price(&json!({"pricing": {"input_per_mtok": "5"}})), None);
        assert_eq!(
            price(
                &json!({"pricing": {"input_per_mtok": 5, "output_per_mtok": 25, "currency": "EUR"}})
            ),
            None
        );
        assert_eq!(
            price(&json!({"pricing": {"prompt": "-1", "completion": "-1"}})),
            None
        );
        assert_eq!(price(&json!({"id": "plain"})), None);
    }
}
