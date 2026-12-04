//! Operator price overrides for dollar budgets (issue #835).
//!
//! The `pricing` section sets a model's input, cached-input, and output
//! prices in US dollars per million tokens. An override wins over the price
//! the model catalog reports, which lets an operator price a model the
//! catalog does not cover or correct a stale catalog rate without a restart.
//!
//! ```toml
//! [[pricing.model]]
//! name = "example-small-model"
//! input-per-mtok = 0.15
//! cached-input-per-mtok = 0.075
//! output-per-mtok = 0.6
//! ```
//!
//! A `name` ending in `*` matches every model with that prefix; the longest
//! matching prefix wins and an exact name always beats a prefix.

use std::collections::HashMap;

use schemars::JsonSchema;
use serde::Deserialize;

use crate::token_budget::{CostMultiplier, ModelPrice};

#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub(super) struct Pricing {
    /// Per-model prices in US dollars per million tokens.
    model: Vec<Price>,
    /// Actual-cost multipliers by exact provider name.
    provider: Vec<ProviderPrice>,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields, rename_all = "kebab-case")]
struct ProviderPrice {
    name: String,
    cost_multiplier: CostMultiplier,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields, rename_all = "kebab-case")]
struct Price {
    /// The model id the client sends, or a prefix ending in `*`.
    name: String,
    /// Uncached prompt tokens, USD per million.
    input_per_mtok: f64,
    /// Prompt tokens served from the provider cache, USD per million.
    /// Defaults to the input price.
    #[serde(default)]
    cached_input_per_mtok: Option<f64>,
    /// Generated tokens, USD per million.
    output_per_mtok: f64,
}

/// Compiled price overrides.
#[derive(Debug, Default)]
pub struct Prices {
    exact: HashMap<String, ModelPrice>,
    /// Prefix overrides, longest first.
    prefixes: Vec<(String, ModelPrice)>,
    providers: HashMap<String, CostMultiplier>,
}

impl Pricing {
    pub(super) fn compile(self) -> Result<Prices, &'static str> {
        let mut prices = Prices::default();
        for price in self.model {
            let name = price.name.trim();
            if name.is_empty() || name == "*" {
                return Err("pricing model name must name a model or a model prefix");
            }
            let value = ModelPrice::from_usd(
                price.input_per_mtok,
                price.cached_input_per_mtok,
                price.output_per_mtok,
            )
            .ok_or("pricing rates must be finite, non-negative dollar amounts")?;
            let duplicate = if let Some(prefix) = name.strip_suffix('*') {
                if prices.prefixes.iter().any(|(known, _)| known == prefix) {
                    true
                } else {
                    prices.prefixes.push((prefix.to_owned(), value));
                    false
                }
            } else {
                prices.exact.insert(name.to_owned(), value).is_some()
            };
            if duplicate {
                return Err("pricing lists a model more than once");
            }
        }
        prices
            .prefixes
            .sort_by_key(|(prefix, _)| std::cmp::Reverse(prefix.len()));
        for provider in self.provider {
            let name = provider.name.trim();
            if name.is_empty() {
                return Err("pricing provider name must name a provider");
            }
            if prices
                .providers
                .insert(name.to_owned(), provider.cost_multiplier)
                .is_some()
            {
                return Err("pricing lists a provider more than once");
            }
        }
        Ok(prices)
    }
}

impl Prices {
    pub(super) fn provider_multiplier(&self, name: &str) -> Option<CostMultiplier> {
        self.providers.get(name).copied()
    }

    /// The override for `model`, if one applies.
    pub fn get(&self, model: &str) -> Option<ModelPrice> {
        self.exact.get(model).copied().or_else(|| {
            self.prefixes
                .iter()
                .find(|(prefix, _)| model.starts_with(prefix.as_str()))
                .map(|(_, price)| *price)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn compile(value: serde_json::Value) -> Result<Prices, &'static str> {
        serde_json::from_value::<Pricing>(value)
            .expect("pricing shape")
            .compile()
    }

    #[test]
    fn exact_names_beat_the_longest_prefix() {
        let prices = compile(json!({"model": [
            {"name": "gpt-*", "input-per-mtok": 1.0, "output-per-mtok": 2.0},
            {"name": "gpt-4o*", "input-per-mtok": 3.0, "output-per-mtok": 4.0},
            {"name": "gpt-4o-mini", "input-per-mtok": 0.15,
             "cached-input-per-mtok": 0.075, "output-per-mtok": 0.6},
        ]}))
        .expect("valid pricing");
        assert_eq!(
            prices.get("gpt-4o-mini"),
            Some(ModelPrice {
                input: 150_000,
                cached_input: 75_000,
                output: 600_000
            })
        );
        assert_eq!(
            prices.get("gpt-4o").map(|price| price.input),
            Some(3_000_000)
        );
        assert_eq!(
            prices.get("gpt-5").map(|price| price.output),
            Some(2_000_000)
        );
        // A missing cached rate is charged as uncached input.
        assert_eq!(
            prices.get("gpt-5").map(|price| price.cached_input),
            Some(1_000_000)
        );
        assert_eq!(prices.get("claude-sonnet"), None);
    }

    #[test]
    fn invalid_rates_and_duplicates_are_refused() {
        for model in [
            json!({"name": "a", "input-per-mtok": -1.0, "output-per-mtok": 1.0}),
            json!({"name": "", "input-per-mtok": 1.0, "output-per-mtok": 1.0}),
            json!({"name": "*", "input-per-mtok": 1.0, "output-per-mtok": 1.0}),
        ] {
            assert!(compile(json!({"model": [model]})).is_err());
        }
        let twice = json!({"name": "a", "input-per-mtok": 1.0, "output-per-mtok": 1.0});
        assert!(compile(json!({"model": [twice.clone(), twice]})).is_err());
    }
}
