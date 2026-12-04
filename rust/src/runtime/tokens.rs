//! Local token commands against the configured token store.

use std::process::ExitCode;

use super::build_shared_state;
use crate::cli::TokenOp;
use crate::clients::ClientKind;
use crate::config::Config;
use crate::credential_recovery_store::PRIMARY_ACCOUNT;
use crate::recover_admin_cli;
use crate::token::{ADMIN_SCOPE, IssueRequest, TokenManager};
use crate::token_budget::requested_budget;

pub(super) fn run_tokens(config: &Config, op: &TokenOp) -> ExitCode {
    let (store, _account_router) = match build_shared_state(config) {
        Ok(v) => v,
        Err(e) => {
            eprintln!("error: {e}");
            return ExitCode::from(1);
        }
    };
    // Required where signing happens, not per family. `list`, `show` and
    // `revoke` read and edit the store; none of them mints or validates a
    // token, and refusing to *start* without a secret they never use only
    // taught operators to keep a deployment's signing secret exported in their
    // shell (issue #308). Issuing and rotating still sign, so they still need
    // it — and `TokenManager` refuses the stand-in at the point of use anyway.
    if matches!(
        op,
        TokenOp::Issue { .. } | TokenOp::Rotate { .. } | TokenOp::RecoverAdmin { .. }
    ) && let Err(error) = link_assistant_router::token_secret::ensure_real(&config.token_secret)
    {
        eprintln!("error: {error}");
        return ExitCode::from(2);
    }
    let mgr = TokenManager::with_store(&config.token_secret, store);
    match op {
        TokenOp::Issue {
            ttl_hours,
            label,
            account,
            max_requests,
            max_tokens,
            rate_limit_per_minute,
            admin,
            github_repo,
            allowed_model,
            client,
            budget_usd,
            budget_reset,
            ..
        } => {
            let budget = match requested_budget(*budget_usd, *budget_reset, None) {
                Ok(budget) => budget,
                Err(message) => {
                    eprintln!("error: {message}");
                    return ExitCode::from(2);
                }
            };
            let client_kind = client.map(ClientKind::canonical_name);
            let principal_id = client_kind.map(|_| PRIMARY_ACCOUNT);
            let default_label = client_kind
                .filter(|_| label.is_empty())
                .map(|name| format!("client-{name}"));
            let request = IssueRequest {
                ttl_hours: *ttl_hours,
                label: default_label.as_deref().unwrap_or(label),
                account: principal_id.or(account.as_deref()),
                max_requests: *max_requests,
                max_tokens: *max_tokens,
                rate_limit_per_minute: *rate_limit_per_minute,
                scope: if *admin { ADMIN_SCOPE } else { "" },
                github_repos: github_repo.clone(),
                sliding_window_seconds: None,
                client_kind,
                principal_id,
                budget,
            };
            // Shared with the HTTP and chat surfaces (issue #194).
            if let Err(message) = request.validate() {
                eprintln!("error: {message}");
                return ExitCode::from(2);
            }
            let model_policy = link_assistant_router::model_contract::ModelAccessPolicy {
                allowed_models: allowed_model.clone(),
                ..Default::default()
            };
            if let Err(message) = model_policy.validate() {
                eprintln!("error: {message}");
                return ExitCode::from(2);
            }
            match mgr.issue_with_model_policy(&request, &model_policy) {
                Ok(t) => {
                    crate::operation_output::record(serde_json::json!({"token": t}));
                    println!("{t}");
                    ExitCode::SUCCESS
                }
                Err(e) => {
                    eprintln!("error: {e}");
                    ExitCode::from(1)
                }
            }
        }
        TokenOp::Rotate {
            id,
            ttl_hours,
            label,
            max_requests,
            max_tokens,
            rate_limit_per_minute,
            account,
            ..
        } => match mgr.rotate_token_with(
            id,
            &link_assistant_router::token::RotateOverrides {
                label: (!label.is_empty()).then_some(label.as_str()),
                ttl_hours: Some(*ttl_hours),
                max_requests: *max_requests,
                max_tokens: *max_tokens,
                rate_limit_per_minute: *rate_limit_per_minute,
                account: account.as_deref(),
                budget_limit_microusd: None,
                budget_reset: None,
                budget_basis: None,
            },
        ) {
            Ok(t) => {
                crate::operation_output::record(serde_json::json!({"token": t}));
                println!("{t}");
                eprintln!("revoked {id}");
                ExitCode::SUCCESS
            }
            Err(e) => {
                eprintln!("error: {e}");
                ExitCode::from(1)
            }
        },
        TokenOp::List { json, .. } => match mgr.list_tokens() {
            Ok(records) => {
                // Rendered by the shared printer, so the local and remote
                // tables cannot drift: an operator reading one has no way to
                // tell which machine answered (issue #293).
                let rows: Vec<serde_json::Value> = records
                    .into_iter()
                    .map(|record| serde_json::to_value(record).unwrap_or_default())
                    .collect();
                if *json {
                    println!(
                        "{}",
                        serde_json::to_string_pretty(&rows).unwrap_or_else(|_| "[]".to_string())
                    );
                } else {
                    link_assistant_router::token_report::print_table(&rows);
                }
                ExitCode::SUCCESS
            }
            Err(e) => {
                eprintln!("error: {e}");
                ExitCode::from(1)
            }
        },
        TokenOp::Revoke { id, .. } | TokenOp::Expire { id, .. } => match mgr.revoke_token(id) {
            Ok(()) => {
                println!("revoked {id}");
                ExitCode::SUCCESS
            }
            Err(e) => {
                eprintln!("error: {e}");
                ExitCode::from(1)
            }
        },
        TokenOp::RecoverAdmin {
            revoke_others,
            ttl_hours,
            label,
            json,
            ..
        } => recover_admin_cli::run(&mgr, *revoke_others, *ttl_hours, label, *json),
        TokenOp::Import {
            from,
            ids,
            replace,
            dry_run,
            json,
            ..
        } => link_assistant_router::token_import::run_cli(
            mgr.store().as_ref(),
            &config.data_dir,
            &link_assistant_router::token_import::ImportCommand {
                from,
                ids,
                replace: *replace,
                dry_run: *dry_run,
                json: *json,
            },
        ),
        TokenOp::Show { id, .. } => match mgr.list_tokens() {
            Ok(records) => records.into_iter().find(|r| r.id == *id).map_or_else(
                || {
                    eprintln!("not found: {id}");
                    ExitCode::from(2)
                },
                |r| {
                    println!("{}", serde_json::to_string_pretty(&r).unwrap_or_default());
                    ExitCode::SUCCESS
                },
            ),
            Err(e) => {
                eprintln!("error: {e}");
                ExitCode::from(1)
            }
        },
    }
}
