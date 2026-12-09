//! The recovery ladder against a credential shared with a vendor client
//! (issue #874).
//!
//! A stock vendor client (Codex, Claude Code) refreshes the same file the
//! router reads without honouring the router's sidecar lock. The router must
//! never overwrite a rotation that client committed, and must not spend the
//! refresh token at all when the operator made the client its only refresher.

use super::*;

/// Write a stub vendor client that saves `access`/`refresh` with an hour left.
#[cfg(unix)]
fn stub_vendor_cli(home: &std::path::Path, access: &str, refresh: &str) -> std::path::PathBuf {
    use std::os::unix::fs::PermissionsExt as _;

    let stub = home.join("stub-vendor-cli");
    let document = serde_json::json!({
        "claudeAiOauth": {
            "accessToken": access,
            "refreshToken": refresh,
            "expiresAt": NOW_MS + 3_600_000,
            "scopes": ["user:inference"],
        }
    });
    let script = format!(
        "#!/bin/sh\ncat > \"$CLAUDE_CONFIG_DIR/.credentials.json\" <<'JSON'\n{document}\nJSON\n"
    );
    std::fs::write(&stub, script).expect("write stub");
    std::fs::set_permissions(&stub, std::fs::Permissions::from_mode(0o755)).expect("chmod stub");
    stub
}

fn stored_refresh_token(reader: &SubscriptionReader) -> Option<String> {
    CredentialStore::reload(reader).and_then(|token| token.refresh_token)
}

/// The vendor client commits its own rotation while the router's exchange is
/// in flight. The router's link is the one that must give way: overwriting
/// the vendor's rotation would leave the client holding a refresh token the
/// router has already replaced on disk.
#[tokio::test]
async fn a_rotation_the_vendor_committed_during_the_exchange_is_kept() {
    let home = tempfile::tempdir().expect("temp home");
    seed_credential(home.path(), "access-1", "refresh-1", NOW_MS - 1);
    let reader = SubscriptionReader::new(SubscriptionProvider::Claude, home.path());

    // The vendor client rotates and commits just before the endpoint answers.
    let vendor_home = home.path().to_path_buf();
    let vendor_commits =
        move |_: usize| seed_credential(&vendor_home, "access-2", "refresh-2", NOW_MS + 3_600_000);
    let rotation = r#"{"access_token":"access-3","refresh_token":"refresh-3","expires_in":3600}"#;
    let (url, received, server) =
        scripted_endpoint(vec![Answer::new(200, rotation)], vendor_commits).await;

    let cache = TokenCache::new();
    cache.register_reader("primary", &reader);
    let fresh = cache
        .get_fresh_for_at(
            &reqwest::Client::new(),
            &url,
            SubscriptionProvider::Claude,
            "primary",
            token("access-1", "refresh-1", NOW_MS - 1),
            NOW_MS,
        )
        .await;
    drain(server).await;

    assert_eq!(received.lock().unwrap().len(), 1);
    assert_eq!(fresh.access_token, "access-2");
    assert_eq!(stored_refresh_token(&reader).as_deref(), Some("refresh-2"));
    assert_eq!(cache.last_refresh_error(SubscriptionProvider::Claude), None);
    assert_eq!(
        cache.last_recovery(SubscriptionProvider::Claude),
        Some(
            "another client committed a newer credential during the exchange; it was adopted \
             instead of being overwritten"
        )
    );
}

/// With `VENDOR_REFRESHED_SUBSCRIPTIONS`, the vendor client refreshes and the
/// router adopts the result without making a single exchange of its own.
#[cfg(unix)]
#[tokio::test]
async fn a_vendor_refreshed_credential_is_refreshed_by_the_vendor_client_only() {
    let home = tempfile::tempdir().expect("temp home");
    seed_credential(home.path(), "access-1", "refresh-1", NOW_MS - 1);
    let reader = SubscriptionReader::new(SubscriptionProvider::Claude, home.path())
        .with_vendor_refresh(true);
    let (url, received, server) = scripted_endpoint(vec![], |_| {}).await;
    let stub = stub_vendor_cli(home.path(), "access-from-vendor", "refresh-from-vendor");

    let cache = TokenCache::new();
    cache.register_reader("primary", &reader);
    let cli = crate::vendor_cli_refresh::VendorCli::claude(&stub, home.path());
    cache.register_vendor_cli("primary", Arc::new(cli));
    let fresh = cache
        .get_fresh_for_at(
            &reqwest::Client::new(),
            &url,
            SubscriptionProvider::Claude,
            "primary",
            token("access-1", "refresh-1", NOW_MS - 1),
            NOW_MS,
        )
        .await;
    drain(server).await;

    assert_eq!(fresh.access_token, "access-from-vendor");
    assert!(
        received.lock().unwrap().is_empty(),
        "the router spent no link"
    );
    assert_eq!(
        stored_refresh_token(&reader).as_deref(),
        Some("refresh-from-vendor")
    );
    assert_eq!(
        cache.last_recovery(SubscriptionProvider::Claude),
        Some(
            "the router does not spend this refresh token; the vendor client refreshed the \
             credential and it was adopted"
        )
    );
}

/// Without a vendor client to delegate to, a vendor-refreshed credential is
/// left exactly as it is and the reason names the setting responsible.
#[tokio::test]
async fn a_vendor_refreshed_credential_is_never_exchanged_by_the_router() {
    let home = tempfile::tempdir().expect("temp home");
    seed_credential(home.path(), "access-1", "refresh-1", NOW_MS - 1);
    let reader = SubscriptionReader::new(SubscriptionProvider::Claude, home.path())
        .with_vendor_refresh(true);
    let (url, received, server) = scripted_endpoint(vec![], |_| {}).await;

    let cache = TokenCache::new();
    cache.register_reader("primary", &reader);
    let fresh = cache
        .get_fresh_for_at(
            &reqwest::Client::new(),
            &url,
            SubscriptionProvider::Claude,
            "primary",
            token("access-1", "refresh-1", NOW_MS - 1),
            NOW_MS,
        )
        .await;
    drain(server).await;

    assert_eq!(fresh.access_token, "access-1");
    assert!(
        received.lock().unwrap().is_empty(),
        "the router spent no link"
    );
    assert_eq!(stored_refresh_token(&reader).as_deref(), Some("refresh-1"));
    let error = cache
        .last_refresh_error(SubscriptionProvider::Claude)
        .expect("the refusal is reported");
    assert!(error.contains("VENDOR_REFRESHED_SUBSCRIPTIONS"), "{error}");
}
