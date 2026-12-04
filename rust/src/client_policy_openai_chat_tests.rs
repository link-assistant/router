//! The `openai-chat` server-application client kind (issue #840).
//!
//! A server application speaking plain `OpenAI` Chat Completions has no CLI
//! fingerprint, so its token is checked by protocol evidence alone: a Bearer
//! request for Chat Completions on the `OpenAI` service mount.

use axum::http::HeaderMap;
use clap::ValueEnum as _;

use crate::client_policy::{
    ClientProtocol, EntitlementDecision, SubscriptionEntitlementPolicy,
    is_openai_chat_completions_path, protocol_matches_client, request_evidence,
};
use crate::clients::ClientKind;
use crate::providers::{ProviderStore, ProviderUpsert};
use crate::subscription::SubscriptionProvider;

fn bearer() -> HeaderMap {
    let mut headers = HeaderMap::new();
    headers.insert("authorization", "Bearer redacted".parse().unwrap());
    headers
}

#[test]
fn openai_chat_is_a_named_server_application_and_not_a_cli_adapter() {
    let client = ClientKind::from_str_opt("openai-chat").unwrap();
    assert_eq!(client, ClientKind::OpenAiChat);
    assert_eq!(client.canonical_name(), "openai-chat");
    assert_eq!(client.to_string(), "openai-chat");
    assert_eq!(ClientKind::from_str_opt(" OpenAI-Chat "), Some(client));
    assert!(client.is_server_application());
    for cli in ClientKind::ALL {
        assert!(!cli.is_server_application(), "{cli}");
    }
    assert!(!ClientKind::ALL.contains(&client));
    // No command-line selector (`with`, `setup`, `doctor`, …) offers it.
    assert!(!ClientKind::value_variants().contains(&client));
    assert!(client.to_possible_value().is_none());
    assert!(ClientKind::from_str("openai-chat", true).is_err());
}

#[test]
fn plain_bearer_chat_completions_on_the_openai_mount_is_the_evidence() {
    let headers = bearer();
    for path in [
        "/api/services/openai/v1/chat/completions",
        "/api/services/openai/v1/chat/completions/chatcmpl-1",
        "/api/services/openai/v1/chat/completions/chatcmpl-1/messages",
        "/v1/chat/completions",
    ] {
        assert!(
            request_evidence(
                ClientKind::OpenAiChat,
                ClientProtocol::OpenAIChat,
                path,
                &headers
            ),
            "{path}"
        );
    }
}

#[test]
fn other_mounts_protocols_and_unauthenticated_requests_are_not_evidence() {
    let headers = bearer();
    for path in [
        "/api/services/codex/v1/chat/completions",
        "/api/services/qwen/v1/chat/completions",
        "/api/services/openai/v1/chat/completionsx",
        "/api/services/openai/v1/responses",
        "/v1/responses",
    ] {
        assert!(!is_openai_chat_completions_path(path), "{path}");
        assert!(
            !request_evidence(
                ClientKind::OpenAiChat,
                ClientProtocol::OpenAIChat,
                path,
                &headers
            ),
            "{path}"
        );
    }
    for protocol in [
        ClientProtocol::OpenAIResponses,
        ClientProtocol::AnthropicMessages,
        ClientProtocol::GeminiNative,
    ] {
        assert!(!protocol_matches_client(ClientKind::OpenAiChat, protocol));
        assert!(!request_evidence(
            ClientKind::OpenAiChat,
            protocol,
            "/api/services/openai/v1/chat/completions",
            &headers
        ));
    }
    assert!(!request_evidence(
        ClientKind::OpenAiChat,
        ClientProtocol::OpenAIChat,
        "/api/services/openai/v1/chat/completions",
        &HeaderMap::new()
    ));
}

#[test]
fn openai_chat_may_list_the_openai_model_catalog_only() {
    let headers = bearer();
    assert!(request_evidence(
        ClientKind::OpenAiChat,
        ClientProtocol::Catalog,
        "/api/services/openai/v1/models",
        &headers
    ));
    assert!(!request_evidence(
        ClientKind::OpenAiChat,
        ClientProtocol::Catalog,
        "/api/services/codex/v1/models",
        &headers
    ));
}

#[test]
fn a_cli_token_still_needs_its_own_fingerprint_on_the_openai_mount() {
    // The new rule must not loosen the CLI adapters: a plain Bearer request
    // without OpenCode's user agent is not OpenCode evidence.
    assert!(!request_evidence(
        ClientKind::Opencode,
        ClientProtocol::OpenAIChat,
        "/api/services/openai/v1/chat/completions",
        &bearer()
    ));
}

#[test]
fn openai_chat_never_reaches_a_consumer_subscription() {
    let policy = SubscriptionEntitlementPolicy::default();
    for provider in SubscriptionProvider::ALL {
        assert_eq!(
            policy.decide(
                Some(ClientKind::OpenAiChat),
                provider,
                ClientProtocol::OpenAIChat
            ),
            EntitlementDecision::Denied,
            "{provider}"
        );
    }
    for value in ["openai-chat:claude", "openai-chat:codex"] {
        let error = SubscriptionEntitlementPolicy::parse([value]).unwrap_err();
        assert!(error.contains("cannot be overridden"), "{value}: {error}");
    }
}

#[test]
fn openai_chat_has_no_coding_plan_registry_or_launch_mechanics() {
    let registry = crate::zai_coding_plan::registry_for_client(ClientKind::OpenAiChat, &["glm-5"]);
    assert!(registry.is_err());
    assert!(ClientKind::OpenAiChat.setup_limitation().is_some());
}

#[test]
fn a_stored_provider_lists_openai_chat_in_supported_clients() {
    let dir = tempfile::tempdir().unwrap();
    let store = ProviderStore::open(dir.path(), "secret").unwrap();
    let record = store
        .upsert(ProviderUpsert {
            name: "neuraldeep".into(),
            kind: Some("openai-compatible".into()),
            base_url: "http://localhost:4000/v1".into(),
            default_model: Some("gpt-oss-120b".into()),
            models: Some(vec!["gpt-oss-120b".into()]),
            supported_clients: Some(vec!["openai-chat".into()]),
            api_key: Some("sk-test".into()),
            api_key_env: None,
            encrypted_api_key: None,
            enabled: Some(true),
            subscriber_id: None,
            cost_multiplier: None,
            acknowledge_intermediary_risk: None,
            acknowledge_unsupported_clients: None,
            if_absent: false,
        })
        .unwrap();
    assert_eq!(record.supported_clients, vec!["openai-chat"]);
    let resolved = store.resolve("neuraldeep").unwrap().unwrap();
    assert!(resolved.supports_client(ClientKind::OpenAiChat));
    assert!(!resolved.supports_client(ClientKind::Opencode));
}
