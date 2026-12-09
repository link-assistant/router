use super::*;
use crate::config::UpstreamProvider;
use crate::credential_recovery_store::PRIMARY_ACCOUNT;
use clap::Parser as _;

#[test]
fn parse_accepts_vendor_aliases_and_keeps_priority_order() {
    let disabled = DisabledSubscriptions::parse(&["chatgpt, claude", "codex"]).unwrap();
    assert_eq!(
        disabled.providers(),
        &[SubscriptionProvider::Claude, SubscriptionProvider::Codex]
    );
    assert!(disabled.contains(SubscriptionProvider::Codex));
    assert!(disabled.allows(SubscriptionProvider::Gemini));
}

#[test]
fn parse_treats_empty_and_none_as_nothing_disabled() {
    for value in ["", " ", "none", "off", "false", ",,"] {
        assert_eq!(
            DisabledSubscriptions::parse(&[value]).unwrap(),
            DisabledSubscriptions::none(),
            "{value:?}"
        );
    }
    assert_eq!(
        DisabledSubscriptions::parse::<&str>(&[]).unwrap(),
        DisabledSubscriptions::none()
    );
}

#[test]
fn parse_all_disables_every_vendor() {
    for value in ["all", "*", "ALL"] {
        let disabled = DisabledSubscriptions::parse(&[value]).unwrap();
        assert_eq!(
            disabled.providers(),
            &SubscriptionProvider::ALL,
            "{value:?}"
        );
    }
}

#[test]
fn parse_rejects_a_misspelled_vendor_instead_of_tracking_it() {
    let error = DisabledSubscriptions::parse(&["codx"]).unwrap_err();
    assert!(error.contains(ENV), "{error}");
    assert!(error.contains("codx"), "{error}");
}

#[test]
fn a_pinned_subscription_only_upstream_cannot_be_disabled() {
    let codex = DisabledSubscriptions::parse(&["codex"]).unwrap();
    let error = codex.check_upstream(UpstreamProvider::Codex).unwrap_err();
    assert!(error.contains("UPSTREAM_PROVIDER=codex"), "{error}");
    assert!(codex.check_upstream(UpstreamProvider::Auto).is_ok());
    // Anthropic also forwards caller API keys, so Claude may be disabled.
    let claude = DisabledSubscriptions::parse(&["claude"]).unwrap();
    assert!(claude.check_upstream(UpstreamProvider::Anthropic).is_ok());
}

fn config_for(
    home: &std::path::Path,
    data: &std::path::Path,
    extra: &[&str],
) -> crate::config::Config {
    let mut argv = vec![
        "router".to_string(),
        "--token-secret".to_string(),
        "test-secret".to_string(),
        "--home".to_string(),
        home.display().to_string(),
        "--data-dir".to_string(),
        data.display().to_string(),
    ];
    argv.extend(extra.iter().map(ToString::to_string));
    crate::cli::Cli::try_parse_from(argv)
        .expect("CLI")
        .into_config()
        .expect("config")
}

#[test]
fn cli_rejects_disabling_the_pinned_codex_upstream() {
    let home = tempfile::tempdir().unwrap();
    let error = crate::cli::Cli::try_parse_from([
        "router",
        "--token-secret",
        "test-secret",
        "--home",
        &home.path().display().to_string(),
        "--upstream-provider",
        "codex",
        "--disabled-subscriptions",
        "codex",
    ])
    .unwrap()
    .into_config()
    .unwrap_err();
    assert!(error.to_string().contains(ENV), "{error}");
}

/// Synthetic API-key-only deployment after prior Codex subscription use
/// (issue #874): the shared home still holds a valid Codex `auth.json`, and
/// the data directory still remembers a discovered Codex catalog. With Codex
/// disabled, nothing reads, registers, or reselects that account.
#[tokio::test]
async fn api_key_only_mode_ignores_a_previously_used_codex_subscription() {
    let home = tempfile::tempdir().unwrap();
    let data = tempfile::tempdir().unwrap();
    let codex_home = home.path().join(".codex");
    std::fs::create_dir_all(&codex_home).unwrap();
    std::fs::write(
        codex_home.join("auth.json"),
        r#"{"auth_mode":"chatgpt","tokens":{"access_token":"prior-access","refresh_token":"prior-refresh","account_id":"prior-account"}}"#,
    )
    .unwrap();
    // Prior subscription use left a discovered catalog in router state.
    crate::model_catalog::ModelCatalogCache::persistent(data.path())
        .record_success(SubscriptionProvider::Codex, vec!["gpt-prior".to_string()]);

    // Control: with the switch off the same host discovers the account.
    let enabled = config_for(home.path(), data.path(), &[]);
    let enabled_readers = enabled.subscription_readers();
    let codex = enabled_readers
        .iter()
        .find(|reader| reader.provider() == SubscriptionProvider::Codex)
        .expect("Codex is discovered by default");
    assert_eq!(codex.read_token().unwrap().access_token, "prior-access");

    let config = config_for(
        home.path(),
        data.path(),
        &["--disabled-subscriptions", "codex"],
    );
    let readers = config.subscription_readers();
    assert!(
        readers
            .iter()
            .all(|reader| reader.provider() != SubscriptionProvider::Codex),
        "a disabled vendor must not get a reader"
    );
    assert!(config.subscription_pool_enabled(), "the Claude pool stays");

    let mut state = crate::app_state::AppState::for_tests(data.path());
    let catalogs = crate::model_catalog::ModelCatalogCache::persistent(data.path());
    state.model_catalogs = std::sync::Arc::new(catalogs);
    state.subscription_readers = readers;
    let clis = crate::app_state::VendorClis::default();
    state.register_credential_recovery_in(data.path(), &clis);
    let store = state
        .subscription_cache
        .store_for_subscription(SubscriptionProvider::Codex, PRIMARY_ACCOUNT);
    assert!(
        store.is_none(),
        "no refresh authority may be registered for a disabled vendor"
    );
    let models = state.model_catalogs.models(SubscriptionProvider::Codex);
    assert!(models.is_empty(), "the remembered catalog must stay inert");
    let routed = crate::model_routing::route_subscription_model(&state, "gpt-prior").await;
    assert!(
        routed.is_err(),
        "the remembered Codex model must not be reselected"
    );
    // The credential file is left untouched for the other client sharing it.
    let stored = std::fs::read_to_string(codex_home.join("auth.json")).unwrap();
    assert!(stored.contains("prior-refresh"));
}

#[test]
fn disabling_the_pool_vendor_disables_the_pool() {
    let home = tempfile::tempdir().unwrap();
    let data = tempfile::tempdir().unwrap();
    let config = config_for(
        home.path(),
        data.path(),
        &["--disabled-subscriptions", "all"],
    );
    assert!(config.subscription_readers().is_empty());
    assert!(!config.subscription_pool_enabled());
}
