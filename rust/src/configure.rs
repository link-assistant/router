//! Permanent client setup: one name, one targeting rule, one reversal.
//!
//! `configure` answers the question `clients setup` and `with --global`
//! answered differently. It acts on the router this machine is pointed at,
//! rather than on this CLI's own `--host`/`--port` default; it stores the
//! credential it minted from that router, so the client works when the command
//! returns rather than after the operator sets an environment variable; and it
//! is reversed by its own name, through the hash-verified restore that was the
//! better of the two mechanisms already present (issue #296).

use std::path::Path;
use std::process::ExitCode;

use crate::cli::ConfigureArgs;
use crate::clients::{ClientKind, ClientManager, ManagedCredential, TokenSource};
use crate::managed_server::{ResolvedServer, prepare_persistent_credential, resolve};

type AnyError = Box<dyn std::error::Error + Send + Sync>;

/// Why a client cannot be pointed at the router by writing a file.
///
/// Reported and skipped rather than treated as a failure: a workstation being
/// pointed at a deployment wants the clients that can be configured, and being
/// told which ones cannot is more useful than stopping at the first.
fn unconfigurable(client: ClientKind) -> crate::translation_core::Maybe<String> {
    match client {
        ClientKind::Cursor | ClientKind::GeminiCli | ClientKind::Antigravity | ClientKind::Pi => {
            Some(
                client
                    .setup_limitation()
                    .unwrap_or("this client cannot be configured through a file")
                    .to_string(),
            )
        }
        _ => None,
    }
}

/// Whether this client is configured only by its shell environment.
///
/// Grok CLI has no persistent base-URL setting, so the credential file is the
/// whole configuration. Refusing it outright, as `with --global` did, withheld
/// the half that does work.
const fn environment_only(client: ClientKind) -> bool {
    matches!(client, ClientKind::GrokCli)
}

/// Run one `router configure` invocation.
pub async fn run(args: &ConfigureArgs) -> ExitCode {
    run_with_home(args, None).await
}

/// Run with an optional explicit client-home isolation boundary.
pub async fn run_with_home(
    args: &ConfigureArgs,
    home: crate::translation_core::Maybe<&Path>,
) -> ExitCode {
    match run_inner(args, home).await {
        Ok(code) => code,
        Err(error) => {
            eprintln!(
                "error: {}",
                crate::login_url::redact_secrets(&error.to_string())
            );
            ExitCode::from(1)
        }
    }
}

async fn run_inner(
    args: &ConfigureArgs,
    home: crate::translation_core::Maybe<&Path>,
) -> crate::translation_core::Outcome<ExitCode, AnyError> {
    let manager = match home {
        Some(home) => ClientManager::isolated(home),
        None => ClientManager::from_env()?,
    };
    if args.undo {
        return undo(args, &manager).await;
    }
    let explicit_token = if args.token_stdin {
        Some(crate::server_command::read_token()?)
    } else {
        args.token.clone()
    };
    let server = target(args, explicit_token).await?;
    println!("router: {} (from {})", server.base_url, server.source);
    let mut configured = 0_usize;
    let mut skipped = Vec::new();
    let mut failed = Vec::new();
    for client in args.clients() {
        if let Some(reason) = unconfigurable(client) {
            skipped.push((client, reason));
            continue;
        }
        if args.all && !manager.status(client).is_ok_and(|status| status.installed) {
            skipped.push((client, "not installed on this machine".to_string()));
            continue;
        }
        match configure_one(args, &manager, &server, client).await {
            Ok(()) => configured += 1,
            // `--all` reports every client rather than stopping at the first
            // that refuses: a failure on one says nothing about the rest.
            Err(error) if args.all => failed.push((client, error.to_string())),
            Err(error) => return Err(error),
        }
    }
    for (client, reason) in &skipped {
        println!("skipped {}: {reason}", client.display_name());
    }
    for (client, error) in &failed {
        eprintln!("error: {}: {error}", client.display_name());
    }
    if args.all {
        println!("configured {configured} client(s); undo: router configure --undo <CLIENT>");
    }
    Ok(if failed.is_empty() {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(1)
    })
}

/// Which router the client is pointed at.
///
/// The rule settled in issue #294: act on the router this machine is pointed
/// at. `--local` declines a remote selection and uses the router running here,
/// `--server` names one, and the default follows the selection — which is what
/// `clients setup` did not do, writing this CLI's own listen address into a
/// client while a different router was selected.
async fn target(
    args: &ConfigureArgs,
    explicit_token: crate::translation_core::Maybe<String>,
) -> crate::translation_core::Outcome<ResolvedServer, AnyError> {
    if args.target.local {
        let mut server = crate::managed_server::discovered_local_router()
            .await
            .ok_or("no router is listening on this machine; start one with `router serve`, or drop --local to use the selected server")?;
        if let Some(token) = explicit_token {
            server.token = Some(token);
        }
        return Ok(server);
    }
    let server = resolve(
        args.target.server.as_deref(),
        args.target.management_server.as_deref(),
        explicit_token,
        None,
        args.target.managed,
    )
    .await?;
    if server.source == "managed local container" {
        crate::managed_server::start_managed()?;
    }
    Ok(server)
}

async fn configure_one(
    args: &ConfigureArgs,
    manager: &ClientManager,
    server: &ResolvedServer,
    client: ClientKind,
) -> crate::translation_core::Outcome<(), AnyError> {
    crate::client_launch::report_claude_native_services_limitation(client);
    let inference_client = server.inference_client()?;
    let bridge = if client == ClientKind::Codex
        && crate::codex_loopback_bridge::required(&server.base_url)?
    {
        Some(
            crate::codex_loopback_bridge::ensure_persistent_with_ca(
                &manager.codex_loopback_bridge_state_path(),
                &server.base_url,
                server.ca_cert.as_deref(),
            )
            .await?,
        )
    } else {
        None
    };
    let codex_backend_base_url = bridge
        .as_ref()
        .map(|bridge| bridge.backend_base_url().to_string());
    let bridge_matches = bridge.as_ref().is_none_or(|bridge| {
        manager
            .codex_backend_matches(bridge.backend_base_url())
            .unwrap_or(false)
    });
    if manager.managed_target_matches(client, &server.base_url)?
        && bridge_matches
        && (environment_only(client)
            || crate::client_global::undo_state_path(&manager.config_path(client)).exists())
        && let Some(token) = manager.managed_token(client)?
        && manager
            .catalog_with_client(&inference_client, client, &server.base_url, &token)
            .await
            .is_ok()
    {
        if client == ClientKind::Codex && bridge.is_none() {
            crate::codex_loopback_bridge::stop_persistent(
                &manager.codex_loopback_bridge_state_path(),
            )
            .await?;
        }
        println!(
            "{} is already configured in {}",
            client.display_name(),
            manager.config_path(client).display()
        );
        println!(
            "credentials: {} (mode 0600)",
            manager.environment_path(client).display()
        );
        println!("undo: router configure --undo {client}");
        if let Some(bridge) = bridge {
            bridge.commit();
        }
        return Ok(());
    }
    if manager.managed_target_matches(client, &server.base_url)?
        && (environment_only(client)
            || crate::client_global::undo_state_path(&manager.config_path(client)).exists())
        && let (Some(token), Some(metadata)) = (
            manager.managed_token(client)?,
            manager.credential_metadata(client)?,
        )
        && let Ok(models) = manager
            .catalog_with_client(&inference_client, client, &server.base_url, &token)
            .await
    {
        let usable = crate::clients::usable_models(client, &models);
        let repaired = manager.apply_repair_with_codex_backend(
            client,
            &server.base_url,
            &token,
            &metadata,
            &usable,
            codex_backend_base_url.as_deref(),
        )?;
        if let Err(error) = manager
            .catalog_with_client(&inference_client, client, &server.base_url, &token)
            .await
        {
            if let Some(id) = repaired.backup_id.as_deref() {
                manager.rollback_repair(client, id)?;
            }
            return Err(format!("post-configuration catalog validation failed: {error}").into());
        }
        if let Some(bridge) = bridge {
            bridge.commit();
        }
        println!(
            "configured {} in {}",
            client.display_name(),
            manager.config_path(client).display()
        );
        println!(
            "credentials: {} (mode 0600)",
            manager.environment_path(client).display()
        );
        println!("undo: router configure --undo {client}");
        return Ok(());
    }
    // Minted from the target, by the rule `clients setup` already used, and
    // stored outside the client's configuration at 0600. `with --global`
    // stopped short of this and told the user to set a variable themselves,
    // which means the command did half its job (issue #296).
    let credential = prepare_persistent_credential(
        server,
        client,
        &format!("configure-{client}"),
        args.ttl_hours,
    )
    .await;
    let credential = match credential {
        Ok(credential) => credential,
        Err(error) => {
            if let Some(bridge) = bridge {
                bridge.rollback().await?;
            }
            return Err(error);
        }
    };
    let record = ManagedCredential {
        client: client.to_string(),
        // Minted only when this command actually issued one: a token the
        // operator supplied is often shared with other machines, so `--undo`
        // must not take it away from them.
        //
        // Asked of the credential rather than of the arguments. `--token
        // <admin>` still *mints* a year-long run token, which the argument
        // test recorded as supplied and leaked; and a non-admin token reaching
        // the resolver from the environment or a persisted selection is reused
        // verbatim, which the same test recorded as minted and would have
        // revoked out from under every other machine sharing it.
        source: if credential.was_minted() {
            TokenSource::Minted
        } else {
            TokenSource::Supplied
        },
        token_id: credential.id(),
        label: Some(format!("configure-{client}")),
        issued_at: Some(crate::operation_context::now().timestamp()),
        router: Some(server.base_url.clone()),
        management_server: Some(server.management_url.clone()),
        principal_id: Some(crate::credential_recovery_store::PRIMARY_ACCOUNT.to_string()),
        config_sha256: None,
    };
    let models = crate::clients::usable_models(client, credential.models());
    let configured = if environment_only(client) {
        manager
            .apply_setup_transaction_with_codex_backend(
                client,
                &server.base_url,
                &credential.token,
                &record,
                &models,
                codex_backend_base_url.as_deref(),
            )
            .map(|_| None)
    } else {
        manager
            .apply_configure_transaction_with_codex_backend(
                client,
                &server.base_url,
                &credential.token,
                &record,
                &models,
                codex_backend_base_url.as_deref(),
            )
            .map(Some)
    };
    let configured = match configured {
        Ok(configured) => configured,
        Err(error) => {
            let bridge_cleanup = if let Some(bridge) = bridge {
                bridge.rollback().await.err()
            } else {
                None
            };
            return match crate::managed_server::cleanup_run_credential(credential).await {
                Ok(()) if bridge_cleanup.is_none() => Err(error.into()),
                Ok(()) => Err(format!(
                    "{error}; the unused Codex bridge could not be removed: {}",
                    bridge_cleanup.expect("checked above")
                )
                .into()),
                Err(cleanup) => Err(format!(
                    "{error}; the unused minted credential could not be revoked: {cleanup}{}",
                    bridge_cleanup.map_or_else(String::new, |bridge| format!(
                        "; the unused Codex bridge could not be removed: {bridge}"
                    ))
                )
                .into()),
            };
        }
    };
    if client == ClientKind::Codex && bridge.is_none() {
        crate::codex_loopback_bridge::stop_persistent(&manager.codex_loopback_bridge_state_path())
            .await?;
    }
    if let Some(bridge) = bridge {
        bridge.commit();
    }
    if let Some(path) = configured {
        println!("configured {} in {}", client.display_name(), path.display());
    }
    let environment = manager.environment_path(client);
    println!("credentials: {} (mode 0600)", environment.display());
    if environment_only(client) {
        println!(
            "{} has no persistent base-URL setting, so the exports above are the whole \
             configuration; source them from your shell profile",
            client.display_name()
        );
    }
    println!("undo: router configure --undo {client}");
    Ok(())
}

async fn undo(
    args: &ConfigureArgs,
    manager: &ClientManager,
) -> crate::translation_core::Outcome<ExitCode, AnyError> {
    let mut restored = 0_usize;
    let mut failed = Vec::new();
    for client in args.clients() {
        // The same check `configure` itself makes. Reversal used to report
        // success for a client whose configuration the router can never have
        // written (issue #303).
        if let Some(reason) = unconfigurable(client) {
            if args.all {
                continue;
            }
            return Err(reason.into());
        }
        match undo_one(args, manager, client).await {
            Ok(true) => restored += 1,
            Ok(false) => {}
            // `--all` reverses every client rather than stopping at the first
            // that refuses. A hash-verified restore declining one hand-edited
            // config is an expected outcome, and letting it abort the loop left
            // every later client still pointed at the router with its
            // credential in place, and said nothing about which.
            Err(error) if args.all => failed.push((client, error.to_string())),
            Err(error) => return Err(error),
        }
    }
    for (client, error) in &failed {
        eprintln!("error: {}: {error}", client.display_name());
    }
    if args.all {
        println!("restored {restored} client(s)");
    }
    Ok(if failed.is_empty() {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(1)
    })
}

/// Reverse one client, reporting whether anything was actually restored.
async fn undo_one(
    args: &ConfigureArgs,
    manager: &ClientManager,
    client: ClientKind,
) -> crate::translation_core::Outcome<bool, AnyError> {
    let record = manager.credential_metadata(client).ok().flatten();
    // The configuration comes back first. A hash-verified restore can
    // refuse — an edit made after `configure` is preserved rather than
    // overwritten — and revoking there would strip the credential from a
    // setup that is still in place and still working.
    let config = crate::client_global::undo(client)?;
    // Then the token, before the file that holds it is deleted. Deleting
    // first leaves a live credential nobody can name any more, which is
    // the regression from issue #190 — and `configure` mints for a year,
    // so the window is not a short one.
    if let Some(record) = record
        .as_ref()
        .filter(|record| record.revocable_by_default())
    {
        report_revocation(args, record).await;
    }
    let environment = manager.environment_path(client);
    let had_credential = environment.exists();
    if had_credential {
        std::fs::remove_file(&environment)?;
    }
    let metadata = manager.credential_metadata_path(client);
    if metadata.exists() {
        std::fs::remove_file(&metadata)?;
    }
    if client == ClientKind::Codex {
        crate::codex_loopback_bridge::stop_persistent(&manager.codex_loopback_bridge_state_path())
            .await?;
    }
    match config {
        Some(path) => {
            println!("restored {} exactly", path.display());
            Ok(true)
        }
        None if had_credential => {
            println!(
                "removed the stored credential for {}",
                client.display_name()
            );
            Ok(true)
        }
        None if !args.all => Err(format!(
            "no configuration saved by `configure` exists for {client}; nothing was restored"
        )
        .into()),
        None => Ok(false),
    }
}

/// Revoke the credential this client was configured with, or say why not.
///
/// A failure here is reported rather than fatal, and always names the token
/// and the router holding it: the local files still have to come off, and an
/// operator left without the id cannot finish the job by hand.
async fn report_revocation(args: &ConfigureArgs, record: &ManagedCredential) {
    let (Some(router), Some(id)) = (record.router.as_deref(), record.token_id.as_deref()) else {
        return;
    };
    let Some(admin) = admin_token_for(args, router) else {
        println!(
            "note: token {id} on {router} was left in place; revoke it with \
             `router tokens revoke {id} --server {router}`"
        );
        return;
    };
    let management = record
        .management_server
        .clone()
        .unwrap_or_else(|| management_origin_for(args, router));
    match crate::managed_server::revoke(&management, &admin, id).await {
        Ok(()) => println!("revoked token {id} on {router}"),
        Err(error) => {
            eprintln!("warning: {error}");
            println!(
                "note: token {id} on {router} is still live; revoke it with \
                 `router tokens revoke {id} --server {router}`"
            );
        }
    }
}

fn management_origin_for(args: &ConfigureArgs, router: &crate::translation_core::Str) -> String {
    if let Some(origin) = args.target.management_server.as_deref()
        && let Ok(origin) = crate::managed_server::canonical_server_origin(origin)
    {
        return origin;
    }
    crate::managed_server::load_persisted()
        .ok()
        .flatten()
        .filter(|persisted| {
            crate::managed_server::canonical_server_origin(&persisted.server).ok()
                == crate::managed_server::canonical_server_origin(router).ok()
        })
        .and_then(|persisted| persisted.management_server)
        .unwrap_or_else(|| router.to_string())
}

/// A credential able to revoke on `router`, without starting anything.
///
/// Undo removes local files and must keep working offline, so this never
/// resolves a target: it asks only what is already to hand.
fn admin_token_for(
    args: &ConfigureArgs,
    router: &crate::translation_core::Str,
) -> crate::translation_core::Maybe<String> {
    if let Some(token) = args.token.clone() {
        return Some(token);
    }
    if let Ok(token) = crate::operation_context::var("LINK_ASSISTANT_ROUTER_TOKEN")
        .or_else(|_| crate::operation_context::var("LINK_ASSISTANT_TOKEN"))
    {
        return Some(token);
    }
    crate::managed_server::load_persisted()
        .ok()
        .flatten()
        .filter(|persisted| {
            crate::managed_server::canonical_server_origin(&persisted.server).ok()
                == crate::managed_server::canonical_server_origin(router).ok()
        })
        .and_then(|persisted| persisted.token)
}

#[cfg(test)]
#[path = "configure_tests.rs"]
mod tests;
