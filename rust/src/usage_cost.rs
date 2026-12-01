//! Reported usage split by price class, for dollar budgets (issue #835).
//!
//! [`crate::usage`] counts every token a response reports; a dollar budget
//! also needs to know which tokens were uncached prompt, cached prompt, and
//! output, because each class has its own price.
//!
//! - Anthropic: `input_tokens` plus `cache_creation_input_tokens` are uncached
//!   input (cache writes are charged at the input rate),
//!   `cache_read_input_tokens` is cached input, `output_tokens` is output.
//! - `OpenAI` Chat and Responses: `prompt_tokens` / `input_tokens` include the
//!   cached `*_tokens_details.cached_tokens`, which are split out;
//!   `completion_tokens` / `output_tokens` are output.
//! - Gemini: `promptTokenCount` includes `cachedContentTokenCount`; output is
//!   `candidatesTokenCount` plus `thoughtsTokenCount`.
//!
//! Whatever a response's total counts beyond these parts is charged at the
//! dearest rate by [`crate::token_budget::ModelPrice::cost`].

use serde_json::Value;

use crate::token_budget::{ModelPrice, PricedUsage};

/// The money side of a request admitted against a dollar budget.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MoneyReservation {
    /// The model's prices at admission.
    pub price: ModelPrice,
    /// Micro-USD reserved for the request's worst case.
    pub reserved_microusd: u64,
}

/// Usage parts seen so far in one response, each the largest value reported.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct CostParts {
    /// All prompt tokens, cached or not.
    pub input: u64,
    /// The cached share of `input`.
    pub cached_input: u64,
    /// Generated tokens.
    pub output: u64,
}

impl CostParts {
    /// Fold one vendor payload into the parts seen so far.
    pub fn add(&mut self, value: &Value) {
        if let Some(parts) = parts(value) {
            self.input = self.input.max(parts.input);
            self.cached_input = self.cached_input.max(parts.cached_input);
            self.output = self.output.max(parts.output);
        }
    }

    /// Split a settled token count into price classes.
    ///
    /// `output` is the output to charge (at least the reported output, more
    /// when the stream was cut short and the output was estimated), and
    /// `tokens` the total the token budget is charged.
    #[must_use]
    pub fn priced(&self, output: u64, tokens: u64) -> PricedUsage {
        let output = output.max(self.output);
        let cached_input = self.cached_input.min(self.input);
        PricedUsage {
            input: self.input - cached_input,
            cached_input,
            output,
            unclassified: tokens.saturating_sub(self.input.saturating_add(output)),
        }
    }
}

fn number(value: &Value, pointer: &str) -> u64 {
    value.pointer(pointer).and_then(Value::as_u64).unwrap_or(0)
}

fn first(value: &Value, pointers: &[&str]) -> u64 {
    pointers
        .iter()
        .find_map(|pointer| value.pointer(pointer).and_then(Value::as_u64))
        .unwrap_or(0)
}

fn parts(value: &Value) -> Option<CostParts> {
    if let Some(usage) = value.get("usage").filter(|usage| usage.is_object()) {
        let anthropic_cached = number(usage, "/cache_read_input_tokens");
        let input = first(usage, &["/input_tokens", "/prompt_tokens"])
            .saturating_add(number(usage, "/cache_creation_input_tokens"))
            .saturating_add(anthropic_cached);
        let cached_input = anthropic_cached.max(first(
            usage,
            &[
                "/prompt_tokens_details/cached_tokens",
                "/input_tokens_details/cached_tokens",
            ],
        ));
        let output = first(usage, &["/output_tokens", "/completion_tokens"]);
        return Some(CostParts {
            input,
            cached_input,
            output,
        });
    }
    if let Some(usage) = value.get("usageMetadata").filter(|usage| usage.is_object()) {
        return Some(CostParts {
            input: number(usage, "/promptTokenCount"),
            cached_input: number(usage, "/cachedContentTokenCount"),
            output: number(usage, "/candidatesTokenCount")
                .saturating_add(number(usage, "/thoughtsTokenCount")),
        });
    }
    value
        .get("response")
        .or_else(|| value.get("message"))
        .and_then(parts)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn split(values: &[Value], tokens: u64) -> PricedUsage {
        let mut parts = CostParts::default();
        for value in values {
            parts.add(value);
        }
        parts.priced(0, tokens)
    }

    #[test]
    fn anthropic_stream_splits_cache_reads_from_input() {
        let usage = split(
            &[
                json!({"type": "message_start", "message": {"usage": {"input_tokens": 10,
                    "cache_creation_input_tokens": 5, "cache_read_input_tokens": 100,
                    "output_tokens": 1}}}),
                json!({"type": "message_delta", "usage": {"output_tokens": 40}}),
            ],
            155,
        );
        assert_eq!(
            usage,
            PricedUsage {
                input: 15,
                cached_input: 100,
                output: 40,
                unclassified: 0
            }
        );
    }

    #[test]
    fn openai_and_gemini_cached_tokens_are_part_of_the_prompt() {
        let chat = json!({"usage": {"prompt_tokens": 100, "completion_tokens": 20,
            "total_tokens": 120, "prompt_tokens_details": {"cached_tokens": 60}}});
        assert_eq!(
            split(&[chat], 120),
            PricedUsage {
                input: 40,
                cached_input: 60,
                output: 20,
                unclassified: 0
            }
        );
        let gemini = json!({"response": {"usageMetadata": {"promptTokenCount": 50,
            "cachedContentTokenCount": 10, "candidatesTokenCount": 5,
            "thoughtsTokenCount": 7, "totalTokenCount": 70}}});
        assert_eq!(
            split(&[gemini], 70),
            PricedUsage {
                input: 40,
                cached_input: 10,
                output: 12,
                unclassified: 8
            }
        );
    }

    #[test]
    fn a_bare_total_is_unclassified_and_an_estimate_raises_output() {
        let mut parts = CostParts::default();
        parts.add(&json!({"usage": {"total_tokens": 30}}));
        assert_eq!(parts.priced(0, 30).unclassified, 30);
        parts.add(&json!({"usage": {"input_tokens": 10, "output_tokens": 2}}));
        assert_eq!(
            parts.priced(25, 35),
            PricedUsage {
                input: 10,
                cached_input: 0,
                output: 25,
                unclassified: 0
            }
        );
    }
}
