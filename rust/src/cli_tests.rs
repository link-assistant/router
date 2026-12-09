use super::*;

#[test]
fn models_explain_parses_an_exact_selector_and_client() {
    let cli = Cli::try_parse_from([
        "router",
        "models",
        "explain",
        "provider/model-v1",
        "--client",
        "codex",
        "--server",
        "https://router.example",
    ])
    .unwrap();
    let Some(Command::Models {
        op: ModelOp::Explain { id, client, target },
    }) = cli.command
    else {
        panic!("expected models explain");
    };
    assert_eq!(id, "provider/model-v1");
    assert_eq!(client, crate::clients::ClientKind::Codex);
    assert_eq!(target.server.as_deref(), Some("https://router.example"));
}
use crate::config::{default_gonka_model, default_openai_compatible_base_url};
use clap::CommandFactory as _;

#[test]
fn deploy_accepts_an_ssh_server_and_public_inference_port() {
    let cli = Cli::try_parse_from([
        "router",
        "deploy",
        "--server",
        "deploy@example.test",
        "--public-port",
        "8443",
    ])
    .expect("remote deployment arguments parse");
    let Some(Command::Deploy(args)) = cli.command else {
        panic!("deploy command expected");
    };
    assert_eq!(args.server.as_deref(), Some("deploy@example.test"));
    assert_eq!(args.public_port, Some(8443));
}

#[test]
fn local_deploy_force_is_explicit_and_cannot_hide_in_status_or_remote_runs() {
    let cli = Cli::try_parse_from(["router", "deploy", "--force-update"])
        .expect("local force setting parses");
    let Some(Command::Deploy(deploy_args)) = cli.command else {
        panic!("deploy command expected");
    };
    assert!(deploy_args.force_update);

    for incompatible in ["--status", "--down", "--server"] {
        let mut argv = vec!["router", "deploy", "--force-update", incompatible];
        if incompatible == "--server" {
            argv.push("host");
        }
        assert!(
            Cli::try_parse_from(argv).is_err(),
            "accepted {incompatible}"
        );
    }
}

#[test]
fn login_cli_defaults_to_bare_tui() {
    let cli = Cli::try_parse_from(["link-assistant-router"]).unwrap();
    assert_eq!(cli.login_cli_args.len(), 0);
    assert_eq!(cli.upstream_provider, "auto");
}

#[test]
fn proxied_client_override_is_repeatable_and_comma_delimited() {
    let cli = Cli::try_parse_from([
        "router",
        "--allow-proxied-client",
        "codex,codex",
        "--token-secret",
        "test-secret",
    ])
    .unwrap();
    assert_eq!(cli.proxied_client_overrides, ["codex", "codex"]);
    let config = cli.into_config().expect("reviewed proxy contract");
    assert_eq!(
        config.subscription_entitlement_policy.proxied_clients(),
        [crate::clients::ClientKind::Codex]
    );
}

#[test]
fn primary_listener_configuration_is_repeatable() {
    let config = Cli::try_parse_from([
        "router",
        "--token-secret",
        "test-secret",
        "--listener",
        "127.0.0.1:8081=combined,http",
        "--listener",
        "127.0.0.1:8443=inference-only,tls",
    ])
    .expect("explicit primary listeners should parse")
    .into_config()
    .expect("explicit primary listeners should validate");
    assert_eq!(
        config.listeners,
        [
            crate::primary_listener::PrimaryListenerConfig {
                address: ([127, 0, 0, 1], 8081).into(),
                kind: crate::route_contract::ListenerKind::Combined,
                transport: crate::primary_listener::ListenerTransport::Http,
            },
            crate::primary_listener::PrimaryListenerConfig {
                address: ([127, 0, 0, 1], 8443).into(),
                kind: crate::route_contract::ListenerKind::InferenceOnly,
                transport: crate::primary_listener::ListenerTransport::Tls,
            },
        ]
    );
}

#[test]
fn malformed_primary_listener_is_rejected_during_configuration() {
    let cli = Cli::try_parse_from([
        "router",
        "--token-secret",
        "test-secret",
        "--listener",
        "127.0.0.1:8443=admin,plaintext",
    ])
    .expect("listener syntax is validated with the rest of configuration");

    let error = cli
        .into_config()
        .expect_err("only canonical primary route sets and transports are accepted");
    assert!(
        error.to_string().contains("127.0.0.1:8443=admin,plaintext"),
        "{error}"
    );
}

#[test]
fn usage_cli_accepts_public_provider_names_and_json() {
    for (name, expected) in [
        (
            "anthropic",
            crate::subscription_usage::UsageProvider::Anthropic,
        ),
        ("openai", crate::subscription_usage::UsageProvider::OpenAi),
        ("z-ai", crate::subscription_usage::UsageProvider::ZAi),
        ("lefine", crate::subscription_usage::UsageProvider::Lefine),
        ("gemini", crate::subscription_usage::UsageProvider::Gemini),
        ("qwen", crate::subscription_usage::UsageProvider::Qwen),
    ] {
        let cli = Cli::try_parse_from(["router", "usage", name, "--json"]).unwrap();
        let Some(Command::Usage(args)) = cli.command else {
            panic!("expected usage command for {name}");
        };
        assert_eq!(args.provider, Some(expected));
        assert!(args.json);
    }
}

#[test]
fn server_selection_accepts_separate_inference_and_management_ca_bundles() {
    let cli = Cli::try_parse_from([
        "router",
        "server",
        "use",
        "https://router.example",
        "--ca-cert",
        "/secure/inference.pem",
        "--management-server",
        "https://router-admin.example",
        "--management-ca-cert",
        "/secure/management.pem",
    ])
    .expect("selected Router CA options should parse");
    let Some(Command::Server {
        op:
            ServerOp::Use {
                ca_cert,
                management_ca_cert,
                ..
            },
    }) = cli.command
    else {
        panic!("expected server use command");
    };
    assert_eq!(
        ca_cert.as_deref(),
        Some(std::path::Path::new("/secure/inference.pem"))
    );
    assert_eq!(
        management_ca_cert.as_deref(),
        Some(std::path::Path::new("/secure/management.pem"))
    );

    let Err(error) = Cli::try_parse_from([
        "router",
        "server",
        "use",
        "https://router.example",
        "--management-ca-cert",
        "/secure/management.pem",
    ]) else {
        panic!("management CA without a management origin must be rejected");
    };
    assert!(error.to_string().contains("--management-server"));
}

#[test]
fn every_declared_default_is_visible_in_its_long_help() {
    fn check(command: &clap::Command, path: &str) {
        let help = command.clone().render_long_help().to_string();
        for argument in command.get_arguments() {
            if argument.get_default_values().is_empty() || argument.is_hide_default_value_set() {
                continue;
            }
            let rendered = argument
                .get_default_values()
                .iter()
                .map(|value| value.to_string_lossy())
                .collect::<Vec<_>>()
                .join(", ");
            if rendered.is_empty() {
                continue;
            }
            assert!(
                help.contains(&format!("[default: {rendered}]")),
                "{path} --{} must render its declared default {rendered:?}",
                argument.get_long().unwrap_or("<positional>")
            );
        }
        for subcommand in command.get_subcommands() {
            check(subcommand, &format!("{path} {}", subcommand.get_name()));
        }
    }

    check(&Cli::command(), "link-assistant-router");
}

#[test]
fn sensitive_environment_values_are_hidden_from_help() {
    fn check(command: &clap::Command) {
        for argument in command.get_arguments() {
            let Some(environment) = argument.get_env() else {
                continue;
            };
            let environment = environment.to_string_lossy().to_ascii_uppercase();
            if (["_TOKEN", "_SECRET", "_PRIVATE_KEY", "_API_KEY"]
                .iter()
                .any(|marker| environment.ends_with(marker))
                || environment.ends_with("_KEY") && !environment.contains("PUBLIC_KEY"))
                && !environment.ends_with("_ENV")
            {
                assert!(
                    argument.is_hide_env_values_set(),
                    "environment value {environment} must be hidden from help"
                );
            }
        }
        for subcommand in command.get_subcommands() {
            check(subcommand);
        }
    }

    check(&Cli::command());
}

#[test]
fn cli_defaults_round_trip_to_config() {
    let cli = Cli {
        management: ManagementArgs::default(),
        model_catalog_sources: ModelCatalogArgs::default(),
        command: None,
        home: None,
        host: "127.0.0.1".into(),
        port: 9090,
        listeners: vec![],
        verbose: false,
        token_secret: Some("k".into()),
        claude_code_home: Some("/tmp/c".into()),
        upstream_base_url: "https://api.anthropic.com".into(),
        api_format: None,
        routing_mode: "direct".into(),
        storage_policy: "memory".into(),
        data_dir: Some(std::path::PathBuf::from("/tmp/d")),
        claude_cli_bin: None,
        codex_cli_bin: None,
        upstream_provider: "anthropic".into(),
        gonka_private_key: None,
        gonka_api_key: None,
        gonka_source_url: None,
        gonka_model: default_gonka_model(),
        bridge_model: None,
        bridge_model_policy: None,
        audit_log: None,
        request_log: None,
        request_log_max_bytes: crate::request_log::DEFAULT_MAX_BYTES,
        request_log_max_total_bytes: crate::request_log::DEFAULT_MAX_TOTAL_BYTES,
        max_proxy_request_bytes: crate::config::DEFAULT_MAX_PROXY_REQUEST_BYTES,
        crater_forgefed_inbox: None,
        crater_forgefed_actor: None,
        crater_forgefed_target: None,
        crater_poll_interval_ms: 1000,
        crater_poll_timeout_secs: 120,
        openai_compatible_provider_name: "litellm".into(),
        openai_compatible_base_url: default_openai_compatible_base_url(),
        openai_compatible_api_key: None,
        openai_compatible_api_key_env: None,
        openai_compatible_model: None,
        openai_compatible_models: vec![],
        openai_compatible_supported_clients: vec![],
        activitypub_actor_base_url: Some("https://router.example".into()),
        activitypub_public_key_pem: None,
        disable_openai_api: false,
        disable_anthropic_api: false,
        disable_metrics: false,
        inference_only: false,
        additional_account_dirs: vec![],
        disabled_subscriptions: vec![],
        vendor_refreshed_subscriptions: vec![],
        account_routing_strategy: "round-robin".into(),
        account_cooldown_secs: 60,
        session_affinity_ttl_secs: 3600,
        account_request_limits: vec![],
        experimental_compatibility: false,
        subscription_bridge_overrides: vec![],
        proxied_client_overrides: vec![],
        admin_port: None,
        admin_host: "127.0.0.1".into(),
        admin_claim_ttl_secs: crate::admin::DEFAULT_CANDIDATE_TTL_SECS,
        admin_key: None,
        allow_anonymous_admin: false,
        emergency: crate::cli::EmergencyArgs::default(),
        pool: crate::cli::PoolArgs::default(),
        telegram_bot_token: None,
        vk_bot_token: None,
        vk_group_id: None,
        chat_admin_secret_ttl_secs: crate::chat_admin::DEFAULT_SECRET_TTL_SECS,
        chat_admin_rate_limit_per_minute: crate::chat_admin::DEFAULT_RATE_LIMIT_PER_MINUTE,
        mpp_enable: false,
        mpp_amount: "0.00".into(),
        mpp_currency: "USD".into(),
        mpp_recipient: None,
        mpp_method: None,
        disable_login_api: false,
        login_cli_command: "claude".into(),
        login_cli_args: vec![],
        login_session_ttl_secs: 900,
        login_max_sessions: 4,
    };
    let cfg = cli.into_config().unwrap();
    assert_eq!(cfg.listen_addr.port(), 9090);
    assert_eq!(cfg.routing_mode, RoutingMode::Direct);
    assert_eq!(cfg.storage_policy, StoragePolicy::Memory);
    assert!(cfg.enable_openai_api);
    assert!(cfg.enable_anthropic_api);
    assert!(cfg.enable_metrics);
    assert_eq!(
        cfg.max_proxy_request_bytes,
        crate::config::DEFAULT_MAX_PROXY_REQUEST_BYTES
    );
}

#[test]
fn explicit_home_is_the_credential_boundary_for_every_provider() {
    let cli = Cli::try_parse_from([
        "router",
        "--token-secret",
        "test-secret",
        "--home",
        "/tmp/router-isolated-home",
        "--claude-code-home",
        "/tmp/router-explicit-claude",
        "auth",
        "status",
        "--local",
    ])
    .expect("CLI");
    let config = cli.into_config().expect("config");

    assert_eq!(
        config.credential_home(SubscriptionProvider::Claude),
        PathBuf::from("/tmp/router-explicit-claude")
    );
    assert_eq!(
        config.credential_home(SubscriptionProvider::Codex),
        PathBuf::from("/tmp/router-isolated-home/.codex")
    );
    assert_eq!(
        config.credential_home(SubscriptionProvider::Gemini),
        PathBuf::from("/tmp/router-isolated-home/.gemini")
    );
    assert_eq!(
        config.credential_home(SubscriptionProvider::Qwen),
        PathBuf::from("/tmp/router-isolated-home/.qwen")
    );
    assert!(config.isolated_client_home);
}

#[test]
fn cli_invalid_routing_mode_rejected() {
    let cli = Cli {
        management: ManagementArgs::default(),
        model_catalog_sources: ModelCatalogArgs::default(),
        command: None,
        home: None,
        host: "0.0.0.0".into(),
        port: 8080,
        listeners: vec![],
        verbose: false,
        token_secret: Some("k".into()),
        claude_code_home: Some("/tmp/c".into()),
        upstream_base_url: "https://api.anthropic.com".into(),
        api_format: None,
        routing_mode: "bogus".into(),
        storage_policy: "memory".into(),
        data_dir: None,
        claude_cli_bin: None,
        codex_cli_bin: None,
        upstream_provider: "anthropic".into(),
        gonka_private_key: None,
        gonka_api_key: None,
        gonka_source_url: None,
        gonka_model: default_gonka_model(),
        bridge_model: None,
        bridge_model_policy: None,
        audit_log: None,
        request_log: None,
        request_log_max_bytes: crate::request_log::DEFAULT_MAX_BYTES,
        request_log_max_total_bytes: crate::request_log::DEFAULT_MAX_TOTAL_BYTES,
        max_proxy_request_bytes: crate::config::DEFAULT_MAX_PROXY_REQUEST_BYTES,
        crater_forgefed_inbox: None,
        crater_forgefed_actor: None,
        crater_forgefed_target: None,
        crater_poll_interval_ms: 1000,
        crater_poll_timeout_secs: 120,
        openai_compatible_provider_name: "litellm".into(),
        openai_compatible_base_url: default_openai_compatible_base_url(),
        openai_compatible_api_key: None,
        openai_compatible_api_key_env: None,
        openai_compatible_model: None,
        openai_compatible_models: vec![],
        openai_compatible_supported_clients: vec![],
        activitypub_actor_base_url: None,
        activitypub_public_key_pem: None,
        disable_openai_api: false,
        disable_anthropic_api: false,
        disable_metrics: false,
        inference_only: false,
        additional_account_dirs: vec![],
        disabled_subscriptions: vec![],
        vendor_refreshed_subscriptions: vec![],
        account_routing_strategy: "round-robin".into(),
        account_cooldown_secs: 60,
        session_affinity_ttl_secs: 3600,
        account_request_limits: vec![],
        experimental_compatibility: false,
        subscription_bridge_overrides: vec![],
        proxied_client_overrides: vec![],
        admin_port: None,
        admin_host: "127.0.0.1".into(),
        admin_claim_ttl_secs: crate::admin::DEFAULT_CANDIDATE_TTL_SECS,
        admin_key: None,
        allow_anonymous_admin: false,
        emergency: crate::cli::EmergencyArgs::default(),
        pool: crate::cli::PoolArgs::default(),
        telegram_bot_token: None,
        vk_bot_token: None,
        vk_group_id: None,
        chat_admin_secret_ttl_secs: crate::chat_admin::DEFAULT_SECRET_TTL_SECS,
        chat_admin_rate_limit_per_minute: crate::chat_admin::DEFAULT_RATE_LIMIT_PER_MINUTE,
        mpp_enable: false,
        mpp_amount: "0.00".into(),
        mpp_currency: "USD".into(),
        mpp_recipient: None,
        mpp_method: None,
        disable_login_api: false,
        login_cli_command: "claude".into(),
        login_cli_args: vec![],
        login_session_ttl_secs: 900,
        login_max_sessions: 4,
    };
    let r = cli.into_config();
    assert!(matches!(r, Err(ConfigError::InvalidRoutingMode)));
}

/// The auth op a command line parses to, for the `auth gh` targeting tests.
fn auth_op_of(args: &[&str]) -> AuthOp {
    let cli = Cli::try_parse_from(args).expect("the command line must parse");
    match cli.command {
        Some(Command::Auth { op, .. }) => op,
        other => panic!("expected an auth command, got {other:?}"),
    }
}

/// `auth gh` takes the same target flags every other `auth` subcommand does.
///
/// It was the only one of the five that accepted none, so `--server` was
/// rejected outright and there was no way to say which deployment a GitHub
/// credential was meant for (issue #283).
#[test]
fn auth_gh_accepts_a_target_like_its_siblings() {
    let op = auth_op_of(&[
        "link-assistant-router",
        "auth",
        "gh",
        "--server",
        "http://router.example:8080",
        "--status",
    ]);

    let AuthOp::Gh { target, .. } = &op else {
        panic!("expected auth gh, got {op:?}");
    };
    assert_eq!(target.server.as_deref(), Some("http://router.example:8080"));
    assert!(!target.local);
}

/// Storing against a selected router refuses; only the read-only query answers.
///
/// A router reads its GitHub credential from its own data directory at startup
/// and exposes no endpoint that accepts one, so there is nothing to store
/// remotely. Acting locally under a success message left a workstation holding
/// a token it never needed while the targeted deployment had none — the failure
/// that costs an operator a leaked token, which a plain error does not.
#[test]
fn only_a_read_only_gh_query_answers_for_a_selected_router() {
    let describes = ["--status"];
    let refuses: [&[&str]; 3] = [
        &["--token-stdin"],
        &["--from-gh-config", "/tmp/gh"],
        &["--clear"],
    ];

    let op = auth_op_of(&[&["link-assistant-router", "auth", "gh"][..], &describes[..]].concat());
    assert_eq!(op.remote_gh(), Some(RemoteGh::DescribeLocal));

    for extra in refuses {
        let op = auth_op_of(&[&["link-assistant-router", "auth", "gh"][..], extra].concat());
        assert_eq!(
            op.remote_gh(),
            Some(RemoteGh::Refuse),
            "a credential must never be stored locally under another target: {extra:?}"
        );
    }
}

/// The rule is about `auth gh` alone; the other subcommands route remotely.
#[test]
fn only_gh_carries_the_remote_restriction() {
    for args in [
        &["link-assistant-router", "auth", "status"][..],
        &["link-assistant-router", "auth", "claude"][..],
        &["link-assistant-router", "auth", "codex"][..],
        &["link-assistant-router", "auth", "import", "claude"][..],
    ] {
        assert_eq!(
            auth_op_of(args).remote_gh(),
            None,
            "{args:?} must keep its ordinary remote path"
        );
    }
}

/// `auth import` acts locally only when asked to (issue #291).
///
/// `--server` parsed and was then discarded, so a selection, an explicit
/// `--server`, and `--local` all produced one behaviour — the flags claimed a
/// support that did not exist. Only `--local` and `--managed` may act here; a
/// bare invocation may still be remote, because a *persisted* selection counts
/// as naming a target and only resolution can tell.
#[test]
fn only_an_explicitly_local_import_skips_target_resolution() {
    let local: [&[&str]; 2] = [&["--local"], &["--managed"]];
    for extra in local {
        let op = auth_op_of(
            &[
                &["link-assistant-router", "auth", "import", "claude"][..],
                extra,
            ]
            .concat(),
        );
        assert_eq!(
            op.import_target(),
            Some(ImportTarget::Local),
            "{extra:?} asks for this machine explicitly"
        );
        assert!(!op.may_be_remote(), "{extra:?} must not resolve a server");
    }

    let remote: [&[&str]; 2] = [&[], &["--server", "http://router.example:8080"]];
    for extra in remote {
        let op = auth_op_of(
            &[
                &["link-assistant-router", "auth", "import", "claude"][..],
                extra,
            ]
            .concat(),
        );
        assert_eq!(
            op.import_target(),
            Some(ImportTarget::Remote),
            "{extra:?} may name another deployment"
        );
        assert!(
            op.may_be_remote(),
            "{extra:?} must resolve before importing"
        );
    }
}

/// `--all` follows the same rule: it is unqualified by construction.
#[test]
fn importing_everything_also_honours_the_target() {
    let op = auth_op_of(&["link-assistant-router", "auth", "import", "--all"]);
    assert!(op.may_be_remote());

    let op = auth_op_of(&[
        "link-assistant-router",
        "auth",
        "import",
        "--all",
        "--local",
    ]);
    assert!(!op.may_be_remote());
}

/// The per-provider spelling carries no target and stays local.
#[test]
fn the_per_provider_import_flags_carry_no_target() {
    let op = auth_op_of(&[
        "link-assistant-router",
        "auth",
        "claude",
        "--from-claude-home",
        "/tmp/src",
    ]);
    assert_eq!(op.import_target(), None);
    assert!(!op.may_be_remote());
}

#[test]
fn configurable_model_catalog_flags_are_accepted() {
    let parsed = Cli::try_parse_from([
        "router",
        "--token-secret",
        "catalog-test",
        "--model-catalog-sources",
        "first.json,second.json",
        "--model-catalog-refresh-secs",
        "30",
        "--local-model",
        "friendly=local:vendor-model",
        "serve",
    ]);
    assert!(
        parsed.is_ok(),
        "catalog configuration must be accepted: {:?}",
        parsed.err()
    );
    let config = parsed.unwrap().into_config().unwrap();
    assert_eq!(
        config.model_catalog_sources.sources,
        ["first.json", "second.json"]
    );
    assert_eq!(config.model_catalog_sources.refresh_secs, 30);
    assert_eq!(
        config.model_catalog_sources.local_models[0]
            .requested_selector
            .as_deref(),
        Some("friendly")
    );
    assert_eq!(
        config.model_catalog_sources.local_models[0]
            .upstream_request_model
            .as_deref(),
        Some("vendor-model")
    );
}
