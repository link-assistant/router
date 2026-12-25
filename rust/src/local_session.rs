//! An unconfigured local launch owns both ends of a disposable Router session.
use std::fs;
use std::path::Path;
use std::process::{Command, ExitCode};
use std::sync::Arc;

use serde_json::{Value, json};
use tokio::net::TcpListener;

use super::{
    AnyError, ClientKind, DisposableRunDirectory, Preparation, RouterModel, RunDirectory,
    TemporaryClient, WithArgs, exit_code, write_codex_model_catalog,
};

#[path = "local_gateway.rs"]
mod gateway;
#[path = "local_providers.rs"]
mod providers;
#[cfg(test)]
#[path = "local_session_tests.rs"]
mod tests;

pub(super) fn automatic(args: &WithArgs) -> bool {
    providers::enabled() && local_default(args)
}

// Only invocation-level selections override the local default. A server.json
// file or stopped container is not evidence that a Router is listening.
fn local_default(args: &WithArgs) -> bool {
    !args.managed
        && args.server.is_none()
        && args.management_server.is_none()
        && args.token.is_none()
        && !args.token_stdin
        && !args.extend_global_config
        && !args.reset_to_default_configuration
        && (args.local
            || ["LINK_ASSISTANT_ROUTER_URL", "ROUTER_URL"]
                .iter()
                .all(|name| crate::operation_context::var_os(name).is_none()))
        && [
            "LINK_ASSISTANT_ROUTER_TOKEN",
            "LINK_ASSISTANT_TOKEN",
            "LINK_ASSISTANT_ROUTER_MANAGEMENT_URL",
            "ROUTER_MANAGEMENT_URL",
        ]
        .iter()
        .all(|name| crate::operation_context::var_os(name).is_none())
}

pub(super) async fn target(
    args: &WithArgs,
    automatic: bool,
) -> Option<crate::managed_server::ResolvedServer> {
    if !automatic && !args.local {
        return None;
    }
    let mut server = crate::managed_server::launch_router().await?;
    if automatic && let Some(token) = crate::token_secret::user::local_admin(&server) {
        server.token = Some(token);
        server.source = "local launcher credential";
    }
    if automatic && (args.client == ClientKind::Cursor || server.token.is_none()) {
        crate::logging::event(format_args!(
            "temporary_router local_listener_without_client_access client={}",
            args.client.command()
        ));
        return None;
    }
    server.run_max_requests = args.run_max_requests.or(server.run_max_requests);
    Some(server)
}

pub(super) async fn resolve_target(
    args: &WithArgs,
    discovered: Option<crate::managed_server::ResolvedServer>,
) -> Result<crate::managed_server::ResolvedServer, AnyError> {
    let explicit_token = if args.token_stdin {
        Some(crate::server_command::read_token()?)
    } else {
        args.token.clone()
    };
    crate::launcher_log::add_secret(explicit_token.as_deref());
    crate::launcher_log::record(
        "server_discovery",
        "resolving selected Router and checking its connection",
    );
    let mut server = if args.local || discovered.is_some() {
        let mut server = discovered.ok_or(concat!(
            "no router is listening on this machine; start one with `router serve`, ",
            "or drop --local to use the selected server"
        ))?;
        if let Some(token) = explicit_token {
            server.token = Some(token);
        }
        server
    } else {
        crate::managed_server::resolve(
            args.server.as_deref(),
            args.management_server.as_deref(),
            explicit_token,
            args.run_max_requests,
            args.managed,
        )
        .await?
    };
    if let Some(token) = crate::token_secret::user::local_admin(&server) {
        server.token = Some(token);
        server.source = "local launcher credential";
    }
    Ok(server)
}

pub(super) fn configure_extra(
    command: &mut Command,
    root: &Path,
    request: &Preparation<'_>,
) -> Result<(), AnyError> {
    let models = request.models;
    if request.client == ClientKind::Pi {
        let directory = root.join(".pi/agent");
        fs::create_dir_all(&directory)?;
        let config = json!({"providers":{"link-assistant":{
            "api":"openai-completions",
            "baseUrl":super::endpoint(request.base_url, request.client.integration().endpoint_suffix),
            "apiKey":"$LINK_ASSISTANT_TOKEN",
            "models":models.iter().map(|m| json!({"id":m.id})).collect::<Vec<_>>()
        }}});
        crate::durable_file::atomic_write_owner_only(
            &directory.join("models.json"),
            &serde_json::to_vec(&config)?,
        )?;
        command
            .env("PI_CODING_AGENT_DIR", directory)
            .args(["--provider", "link-assistant"]);
    } else {
        let custom = models
            .iter()
            .map(|model| {
                (
                    model.id.clone(),
                    json!({
                        "modelName": model.id, "toolFormatterType":"TOOL_FORMATTER_TYPE_NONE"
                    }),
                )
            })
            .collect::<serde_json::Map<String, Value>>();
        let settings = json!({
            "modelProvider":"gemini", "customModelsConfig":{"customModels":custom}
        });
        command
            .env("AGY_CLI_DISABLE_AUTO_UPDATE", "true")
            .arg("--settings")
            .arg(settings.to_string());
    }
    Ok(())
}

fn cursor(request: &Preparation<'_>) -> Result<TemporaryClient, AnyError> {
    let directory = RunDirectory::Disposable(DisposableRunDirectory::create(&format!(
        "link-assistant-router-with-{}-",
        std::process::id()
    ))?);
    let home = directory.path().join(".cursor");
    fs::create_dir_all(&home)?;
    let config = json!({"mcpServers":{"link-assistant":{
        "type":"http","url":format!("{}/mcp", request.base_url),
        "headers":{"Authorization":format!("Bearer {}", request.token)}
    }}});
    crate::durable_file::atomic_write_owner_only(
        &home.join("mcp.json"),
        &serde_json::to_vec(&config)?,
    )?;
    let command = crate::operation_context::client_command(request.client.command());
    Ok(TemporaryClient {
        directory,
        command,
        codex_bridge: None,
    })
}

fn prepare(request: &Preparation<'_>, model: &str) -> Result<TemporaryClient, AnyError> {
    let mut temporary = if request.client == ClientKind::Cursor {
        cursor(request)?
    } else {
        TemporaryClient::prepare_for_session(request, true)?
    };
    let root = temporary.directory.path();
    let command = &mut temporary.command;
    command
        .env("HOME", root)
        .env("USERPROFILE", root)
        .env("XDG_CONFIG_HOME", root.join(".config"))
        .env("XDG_DATA_HOME", root.join(".local/share"))
        .env("XDG_STATE_HOME", root.join(".local/state"))
        .env("XDG_CACHE_HOME", root.join(".cache"))
        .env_remove("CURSOR_CONFIG_DIR")
        .env_remove("CURSOR_DATA_DIR")
        .env_remove("GROK_HOME")
        .env_remove("OPENROUTER_API_KEY")
        .env_remove("GOOGLE_GENAI_USE_VERTEXAI")
        .env_remove("GOOGLE_GENAI_USE_GCA")
        .env_remove("GOOGLE_API_KEY")
        .env_remove("CLAUDE_CODE_USE_BEDROCK")
        .env_remove("CLAUDE_CODE_USE_VERTEX")
        .env_remove("CLAUDE_CODE_USE_FOUNDRY")
        .env_remove("CLAUDE_CODE_OAUTH_TOKEN")
        .env_remove("OPENCODE_CONFIG_CONTENT");
    let base = super::endpoint(
        request.base_url,
        request.client.integration().endpoint_suffix,
    );
    match request.client {
        ClientKind::Codex => {
            let path = write_codex_model_catalog(root, request.models, None, Some(model))?;
            let catalog = serde_json::to_string(&path)?;
            let config = format!(
                "model_provider = \"link-assistant\"\nmodel_catalog_json = {catalog}\n\
                 [model_providers.link-assistant]\nname = \"Link.Assistant\"\n\
                 base_url = \"{base}\"\nenv_key = \"LINK_ASSISTANT_TOKEN\"\n\
                 wire_api = \"responses\"\nsupports_websockets = false\n"
            );
            fs::write(root.join(".codex/config.toml"), config)?;
            command
                .env_remove("CODEX_ACCESS_TOKEN")
                .env_remove("OPENAI_API_KEY");
        }
        ClientKind::ClaudeCode => {
            // Chat cannot apply Anthropic context edits or replay signed thinking.
            command
                .env("CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS", "1")
                .env("CLAUDE_CODE_DISABLE_THINKING", "1");
            for key in crate::clients::CLAUDE_MODEL_ENV {
                command.env(key, model);
            }
        }
        ClientKind::GrokCli => {
            let home = root.join(".grok");
            fs::create_dir_all(&home)?;
            let config = format!(
                "[model.\"{model}\"]\nmodel = \"{model}\"\nbase_url = \"{base}\"\n\
                 api_key = \"{}\"\napi_backend = \"chat_completions\"\n\
                 [models]\nsession_summary = \"{model}\"\nimage_description = \"{model}\"\n\
                 [features]\nremote_fetch = false\n",
                request.token
            );
            crate::durable_file::atomic_write_owner_only(
                &home.join("config.toml"),
                config.as_bytes(),
            )?;
        }
        _ => {}
    }
    Ok(temporary)
}

pub(super) async fn run(args: &WithArgs) -> Result<ExitCode, AnyError> {
    let program = args.client.command();
    if !crate::clients::command_exists(program) {
        return Err(
            format!("install {program} and add it to PATH before starting a session").into(),
        );
    }
    let client = providers::transport()?;
    crate::operation_output::write_passthrough(
        true,
        format_args!(
            "Router is checking free models. Free providers may retain prompts and code for training. Use --server or ROUTER_FREE_PROVIDERS=0 to opt out.\n"
        ),
    );
    let routes = providers::discover(&client, args.client == ClientKind::Cursor).await?;
    launch(args, client, routes).await
}

async fn launch(
    args: &WithArgs,
    client: reqwest::Client,
    mut routes: Vec<providers::Route>,
) -> Result<ExitCode, AnyError> {
    let forwarded = if args.client == ClientKind::Cursor {
        None
    } else {
        crate::client_launch::forwarded_model(&args.client_args)?
    };
    let explicit = args
        .model
        .as_deref()
        .or(forwarded.as_deref())
        .map(|s| s.strip_prefix("link-assistant/").unwrap_or(s));
    let first = routes.first().ok_or(
        "no free model passed discovery (results cached for seven days). Select a Router with --server or use --verbose for details"
    )?;
    let model = explicit.unwrap_or(&first.id).to_owned();
    if explicit.is_some() || args.pick_model {
        routes.retain(|route| route.id == model || args.allowed_models.contains(&route.id));
    }
    for id in std::iter::once(&model).chain(&args.allowed_models) {
        if !routes.iter().any(|route| route.id == *id) {
            return Err(format!("model {id} is not available in the temporary catalog").into());
        }
    }
    let models = routes
        .iter()
        .map(|route| RouterModel {
            id: route.id.clone(),
            owned_by: route.provider.name.to_owned(),
            ..RouterModel::default()
        })
        .collect::<Vec<_>>();
    let token = format!("la_sk_{}", uuid::Uuid::new_v4().simple());
    crate::launcher_log::add_secret(Some(&token));
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let base_url = format!("http://{}", listener.local_addr()?);
    let mut plan = crate::client_launch::plan(
        args,
        Some(&model),
        crate::client_launch::attached_to_a_terminal(),
    );
    if args.client == ClientKind::Cursor {
        crate::operation_output::write_passthrough(
            true,
            format_args!(
                "Cursor uses its own login for chat. The ask_router MCP tool uses this temporary Router.\n"
            ),
        );
        if plan.one_shot
            && !args
                .client_args
                .iter()
                .any(|arg| arg == "-p" || arg == "--print")
        {
            plan.arguments.insert(0, "-p".into());
        }
    }
    let temporary = prepare(
        &Preparation {
            client: args.client,
            base_url: &base_url,
            token: &token,
            model_override: Some(&model),
            models: &models,
            isolated_config: true,
            extend_user_configuration: false,
            one_shot: plan.one_shot,
            user_model_selection: None,
            profile_root: None,
            codex_reasoning_effort: None,
            codex_backend_base_url: None,
            ca_cert: None,
            user_claude_settings: None,
        },
        &model,
    )?;
    let session = Arc::new(gateway::Session::new(args, client, token, routes, model)?);
    let app = gateway::router(Arc::downgrade(&session));
    crate::logging::event(format_args!(
        "temporary_router endpoint={base_url} client={}",
        args.client.command()
    ));
    // Dropping serve closes the listening socket. Existing connections hold
    // only a weak reference and cannot authorize requests after child exit.
    tokio::select! {
        result = axum::serve(listener, app).into_future() => {
            result?;
            Err("temporary Router stopped before its client".into())
        }
        status = temporary.launch(&plan.arguments, None) => Ok(exit_code(status?)),
    }
}
