//! Explicit per-vendor subscription switches (issue #874).
//!
//! By default the router keeps a reader for every vendor subscription so
//! automatic routing can discover whatever a host has mounted. An API-key
//! deployment that shares a host — or a data directory — with an earlier
//! subscription deployment needs the opposite guarantee: a disabled vendor is
//! never discovered, read, refreshed, tracked, or reselected, no matter what
//! the persistent router state remembers about it.
//!
//! The switch removes the vendor's readers at the single place every server
//! surface obtains them ([`crate::config::Config::subscription_readers`]) and
//! drops the vendor's account pool. Persisted catalog, refresh-recovery and
//! rejection records are only ever consulted through a registered reader or a
//! pool account, so they become inert without being deleted: re-enabling the
//! vendor restores the previous behavior.

use crate::subscription::SubscriptionProvider;

/// Environment variable naming the disabled vendors.
pub const ENV: &str = "DISABLED_SUBSCRIPTIONS";

/// Environment variable naming vendors whose own client is the only party
/// allowed to spend the shared refresh token (see [`crate::subscription`]'s
/// shared-auth contract).
pub const VENDOR_REFRESH_ENV: &str = "VENDOR_REFRESHED_SUBSCRIPTIONS";

/// Vendors whose subscription credentials the router must ignore.
pub type DisabledSubscriptions = SubscriptionSet;

/// A set of vendors selected by one operator switch.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SubscriptionSet(Vec<SubscriptionProvider>);

impl SubscriptionSet {
    /// The empty set — the historical default of every switch.
    #[must_use]
    pub const fn none() -> Self {
        Self(Vec::new())
    }

    /// Parse `codex`, `claude,codex`, `all`, `none`, or an empty value of
    /// [`ENV`].
    ///
    /// Provider aliases accepted by [`SubscriptionProvider::from_str_opt`] are
    /// accepted here too. Unknown names are an error rather than a silent
    /// no-op: an operator who mistypes `codx` must not keep tracking Codex.
    ///
    /// # Errors
    ///
    /// Returns an operator-readable message naming an unknown vendor.
    pub fn parse<S: AsRef<str>>(values: &[S]) -> Result<Self, String> {
        Self::parse_for(ENV, values)
    }

    /// [`Self::parse`] for the switch named `variable`.
    ///
    /// # Errors
    ///
    /// Returns an operator-readable message naming an unknown vendor.
    pub fn parse_for<S: AsRef<str>>(variable: &str, values: &[S]) -> Result<Self, String> {
        let mut selected = Vec::new();
        for value in values
            .iter()
            .flat_map(|value| value.as_ref().split(','))
            .map(str::trim)
            .filter(|value| !value.is_empty())
        {
            match value.to_ascii_lowercase().as_str() {
                "none" | "off" | "false" => {}
                "all" | "*" => selected.extend(SubscriptionProvider::ALL),
                other => match SubscriptionProvider::from_str_opt(other) {
                    Some(provider) => selected.push(provider),
                    None => return Err(unknown_entry(variable, value)),
                },
            }
        }
        let mut unique = Vec::new();
        for provider in SubscriptionProvider::ALL {
            if selected.contains(&provider) {
                unique.push(provider);
            }
        }
        Ok(Self(unique))
    }

    /// Whether `provider` is in the set.
    #[must_use]
    pub fn contains(&self, provider: SubscriptionProvider) -> bool {
        self.0.contains(&provider)
    }

    /// Whether `provider` is outside the set: for [`ENV`], whether it may be
    /// discovered and tracked.
    #[must_use]
    pub fn allows(&self, provider: SubscriptionProvider) -> bool {
        !self.contains(provider)
    }

    /// Selected vendors in priority order.
    #[must_use]
    pub fn providers(&self) -> &[SubscriptionProvider] {
        &self.0
    }

    /// Refuse a configuration that pins the upstream to a disabled vendor
    /// whose upstream accepts only subscription credentials.
    ///
    /// Silently serving a disabled subscription, or silently serving nothing,
    /// would both hide the conflict from the operator. The Anthropic upstream
    /// stays valid with Claude disabled because it also forwards caller API
    /// keys.
    ///
    /// # Errors
    ///
    /// Returns an operator-readable message describing the conflict.
    pub fn check_upstream(&self, upstream: crate::config::UpstreamProvider) -> Result<(), String> {
        match upstream.subscription_provider() {
            Some(provider)
                if provider != SubscriptionProvider::Claude && self.contains(provider) =>
            {
                Err(format!(
                    "UPSTREAM_PROVIDER={} requires the {provider} subscription, but {ENV} disables it",
                    upstream.as_str()
                ))
            }
            _ => Ok(()),
        }
    }
}

impl crate::config::Config {
    /// Apply `VENDOR_REFRESHED_SUBSCRIPTIONS`: the named vendors' own clients
    /// become the only parties that spend their shared refresh tokens, so the
    /// router never races them for a rotating credential.
    ///
    /// # Errors
    ///
    /// Returns [`crate::config::ConfigError::InvalidDisabledSubscriptions`]
    /// naming an unknown vendor.
    pub fn refresh_subscriptions_by_vendor<S: AsRef<str>>(
        &mut self,
        values: &[S],
    ) -> Result<(), crate::config::ConfigError> {
        let parsed = SubscriptionSet::parse_for(VENDOR_REFRESH_ENV, values);
        let selected = parsed.map_err(crate::config::ConfigError::InvalidDisabledSubscriptions)?;
        self.vendor_refreshed_subscriptions = selected;
        Ok(())
    }
}

fn unknown_entry(variable: &str, value: &str) -> String {
    format!("{variable} entry {value:?} is not one of: claude, codex, gemini, qwen, all, none")
}

#[cfg(test)]
#[path = "subscription_switch_tests.rs"]
mod tests;
