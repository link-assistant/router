//! Tracing filter construction shared by the binary and regression tests.

use tracing_subscriber::EnvFilter;

mod child;
mod process;
pub(crate) mod redaction;
pub(crate) mod runtime_debug;
pub(crate) use child::supervise;
pub use process::run_launcher;
pub(crate) use process::{
    FILE_DIAGNOSTICS, child_exit, data_dir, diagnostic, event, event_file, run,
};

/// Construct and announce the bounded request-log destination.
#[must_use]
pub fn request_log(
    data_dir: &std::path::Path,
    configured_path: crate::translation_core::Maybe<&std::path::Path>,
    max_bytes: u64,
    max_total_bytes: u64,
) -> std::sync::Arc<crate::request_log::RequestLog> {
    let path =
        configured_path.map_or_else(|| data_dir.join("requests"), std::path::Path::to_path_buf);
    // Both numbers, because the per-token one was announced alone and read as
    // the store's size (issue #331).
    let total = if max_total_bytes == 0 {
        String::from("uncapped")
    } else {
        format!("{max_total_bytes} bytes")
    };
    tracing::info!(
        "Request log: {} (max {max_bytes} bytes per token, {total} in total)",
        path.display()
    );
    std::sync::Arc::new(
        crate::request_log::RequestLog::new(path, max_bytes)
            .with_total_limit(max_total_bytes)
            .with_error_log_from_env(),
    )
}

/// Install the process-wide tracing subscriber.
pub fn init(verbose: bool) {
    process::install(&crate::config::default_data_dir(), verbose, Vec::new())
        .expect("install persistent operational logging");
}

/// Build the lazy compatibility logger used by existing proxy code.
#[must_use]
pub fn build_lazy(_verbose: bool) -> log_lazy::LogLazy {
    // Tracing owns the reloadable filter; cloned compatibility loggers must
    // not permanently suppress debug events before they reach that filter.
    log_lazy::LogLazy::with_sink(log_lazy::levels::ALL, |level, message| match level {
        log_lazy::Level::FATAL | log_lazy::Level::ERROR => tracing::error!("{message}"),
        log_lazy::Level::WARN => tracing::warn!("{message}"),
        log_lazy::Level::INFO => tracing::info!("{message}"),
        log_lazy::Level::DEBUG => tracing::debug!("{message}"),
        _ => tracing::trace!("{message}"),
    })
}

/// Build the tracing filter, treating `RUST_LOG` as an override and the CLI
/// verbosity as a fallback only.
#[must_use]
pub fn env_filter(
    verbose: bool,
    rust_log: crate::translation_core::Maybe<&crate::translation_core::Str>,
) -> EnvFilter {
    let fallback = if verbose { "debug" } else { "info" };
    rust_log
        .filter(|value| !value.trim().is_empty())
        .and_then(|value| EnvFilter::try_new(value).ok())
        .unwrap_or_else(|| EnvFilter::new(fallback))
}

/// Safe HTTP failure context without response body or headers.
pub(crate) const fn http_failure(status: u16) -> &'static crate::translation_core::Str {
    match status {
        401 | 403 | 407 => "authentication_or_authorization",
        402 => "billing",
        408 | 504 => "transport_timeout",
        429 => "rate_limited",
        400 | 422 => "invalid_request",
        404 => "routing_not_found",
        500..=599 => "upstream_server_error",
        _ => "http_error",
    }
}

/// Show only failures from quiet launches on a terminal. The surrounding
/// logger applies the same redaction used for file diagnostics.
pub(crate) fn terminal_error(message: &str) -> bool {
    message.starts_with("error: ") || message.starts_with("cannot initialize operational log at ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use tracing::level_filters::LevelFilter;

    #[test]
    fn rust_log_takes_precedence_over_default_level() {
        let filter = env_filter(false, Some("trace"));
        assert_eq!(filter.max_level_hint(), Some(LevelFilter::TRACE));
    }

    #[test]
    fn verbosity_is_only_used_without_a_valid_environment_filter() {
        assert_eq!(
            env_filter(false, None).max_level_hint(),
            Some(LevelFilter::INFO)
        );
        assert_eq!(
            env_filter(true, Some("not a valid directive[[")).max_level_hint(),
            Some(LevelFilter::DEBUG)
        );
    }

    #[test]
    fn quiet_launches_surface_preflight_failures_without_narrating_normal_startup() {
        assert!(terminal_error("error: client executable missing"));
        assert!(!terminal_error("note: configuration is isolated"));
        assert!(!terminal_error("server discovery"));
    }
}
