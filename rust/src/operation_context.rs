//! Injectable environment, filesystem roots, clock and subprocess runner.
use std::collections::BTreeMap;
use std::ffi::{OsStr, OsString};
use std::path::PathBuf;
use std::process::{Command, Output};
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// A process dependency; tests can return fixtures without spawning commands.
pub trait ProcessRunner: Send + Sync {
    /// Execute an external dependency with a finite deadline.
    fn output(&self, command: &mut Command, deadline: Duration) -> std::io::Result<Output>;

    /// Start an owned background dependency; override to launch a test fixture.
    fn spawn(&self, command: &mut Command) -> std::io::Result<std::process::Child> {
        command.spawn()
    }
}

/// Output accumulated by the operation; never redirected process-wide.
#[derive(Default)]
pub(crate) struct CapturedOutput {
    pub stdout: String,
    pub stderr: String,
    pub data: Option<serde_json::Value>,
}

/// Parameters scoped to one library operation. Clones share dependency objects.
#[derive(Clone)]
pub struct OperationContext {
    /// Environment snapshot; reads do not mutate the process environment.
    pub environment: BTreeMap<OsString, OsString>,
    /// Optional filesystem home root.
    pub home: Option<PathBuf>,
    /// Optional persistent Router state root.
    pub data_dir: Option<PathBuf>,
    /// Working directory for subprocesses and relative operation paths.
    pub working_directory: PathBuf,
    /// Injected timestamp; `None` uses the actual clock.
    pub now: Option<chrono::DateTime<chrono::Utc>>,
    /// Injected external dependency runner; `None` uses native bounded execution.
    pub process_runner: Option<Arc<dyn ProcessRunner>>,
    /// Finite deadline for noninteractive external dependencies.
    pub process_deadline: Duration,
    /// Router daemon used by host deployments. Libraries must select a real CLI binary.
    /// When absent, scoped `ROUTER_BIN` or the running Router CLI is used.
    pub daemon_executable: Option<PathBuf>,
    pub(crate) output: Arc<Mutex<CapturedOutput>>,
    pub(crate) deployment_instance: Arc<Mutex<Option<String>>>,
    pub(crate) deployment_settings: Arc<Mutex<crate::deploy_local::runtime_env::LocalSettings>>,
}

impl Default for OperationContext {
    fn default() -> Self {
        Self {
            environment: std::env::vars_os().collect(),
            home: None,
            data_dir: None,
            working_directory: std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")),
            now: None,
            process_runner: None,
            process_deadline: Duration::from_secs(60),
            daemon_executable: None,
            output: Arc::new(Mutex::new(CapturedOutput::default())),
            deployment_instance: Arc::default(),
            deployment_settings: Arc::default(),
        }
    }
}

impl OperationContext {
    /// Use an isolated home/state directory while preserving required PATH.
    #[must_use]
    pub fn isolated(root: impl Into<PathBuf>) -> Self {
        let root = root.into();
        let mut context = Self {
            home: Some(root.clone()),
            data_dir: Some(root.join("router-data")),
            ..Self::default()
        };
        for name in [
            "HOME",
            "USERPROFILE",
            "XDG_CONFIG_HOME",
            "XDG_DATA_HOME",
            "XDG_CACHE_HOME",
            "CLAUDE_CONFIG_DIR",
            "CODEX_HOME",
        ] {
            context.environment.remove(OsStr::new(name));
        }
        context
            .environment
            .insert("HOME".into(), root.into_os_string());
        context
    }

    /// Scope a synchronous preparation step without changing global dependencies.
    pub fn scope<T>(&self, operation: impl FnOnce() -> T) -> T {
        ACTIVE.sync_scope(self.clone(), operation)
    }

    /// Scope asynchronous dependencies for a lower-level operation.
    pub async fn scope_async<T>(&self, operation: impl std::future::Future<Output = T>) -> T {
        ACTIVE.scope(self.clone(), operation).await
    }

    /// Override one environment dependency without changing global state.
    pub fn set_env(&mut self, name: impl Into<OsString>, value: impl Into<OsString>) {
        self.environment.insert(name.into(), value.into());
    }
}

tokio::task_local! {
    pub(crate) static ACTIVE: OperationContext;
}

pub(crate) fn current() -> Option<OperationContext> {
    ACTIVE.try_with(Clone::clone).ok()
}

/// Read a variable from the current operation, or the native environment.
pub fn var_os(name: impl AsRef<OsStr>) -> Option<OsString> {
    ACTIVE
        .try_with(|context| context.environment.get(name.as_ref()).cloned())
        .unwrap_or_else(|_| std::env::var_os(name.as_ref()))
}

/// Read a Unicode environment dependency.
pub fn var(name: impl AsRef<OsStr>) -> Result<String, std::env::VarError> {
    var_os(name.as_ref())
        .ok_or(std::env::VarError::NotPresent)
        .and_then(|value| value.into_string().map_err(std::env::VarError::NotUnicode))
}

/// Read the operation clock.
#[must_use]
pub fn now() -> chrono::DateTime<chrono::Utc> {
    ACTIVE
        .try_with(|context| context.now)
        .ok()
        .flatten()
        .unwrap_or_else(chrono::Utc::now)
}

/// Preserve native wall-clock precision while honoring the scoped timestamp.
pub(crate) fn system_time() -> std::time::SystemTime {
    ACTIVE
        .try_with(|context| context.now)
        .ok()
        .flatten()
        .map_or_else(std::time::SystemTime::now, Into::into)
}

/// Resolve filesystem paths against the caller's working directory.
pub fn current_dir() -> std::io::Result<PathBuf> {
    ACTIVE
        .try_with(|context| context.working_directory.clone())
        .or_else(|_| std::env::current_dir())
}

/// Create a dependency command using the operation environment and directory.
/// A later explicit `env_clear()` remains authoritative (verification relies on it).
pub fn command(program: impl AsRef<OsStr>) -> Command {
    let mut command = Command::new(program);
    if let Some(context) = current() {
        command
            .env_clear()
            .envs(&context.environment)
            .current_dir(&context.working_directory);
    }
    command
}

/// Origins and names for dedicated credentials withheld from vendor clients.
pub(crate) const KEYED_GATEWAYS: &[(&str, &str)] = &[
    ("openrouter", "https://openrouter.ai/api/v1"),
    ("anyapi", "https://api.anyapi.ai/v1"),
    ("bazaarlink", "https://bazaarlink.ai/api/v1"),
    ("gizmo", "https://api.gizmoplatforms.com/api/v1"),
    ("gonkabroker", "https://proxy.gonkabroker.com/v1"),
    ("infron", "https://llm.onerouter.pro/v1"),
    ("kenari", "https://kenari.id/v1"),
    ("lucidity", "https://composite.lucidity.sh/v1"),
    ("meldport", "https://api.meldport.com/v1"),
    ("mixlayer", "https://mixlayer.ai/v1"),
    ("numes", "https://api.numes.ai/api/v1"),
    ("orcarouter", "https://api.orcarouter.ai/v1"),
    ("routeway", "https://api.routeway.ai/v1"),
    ("tokenharbor", "https://tokenharbor.ai/v1"),
    ("unorouter", "https://api.unorouter.com/v1"),
    ("xkiro", "https://api.xkiro.com/v1"),
];

/// Build a vendor-client command without Router administrative authority.
///
/// Callers install only their freshly prepared client credential afterwards.
/// The scoped operation environment itself remains unchanged for cleanup.
pub fn client_command(program: impl AsRef<OsStr>) -> Command {
    let mut command = command(program);
    for (name, _) in KEYED_GATEWAYS {
        command.env_remove(format!("ROUTER_FREE_{}_KEY", name.to_ascii_uppercase()));
    }
    command
        .env_remove("ROUTER_FREE_NAGAAI_KEY")
        .env_remove("LINK_ASSISTANT_ROUTER_TOKEN")
        .env_remove("LINK_ASSISTANT_TOKEN")
        .env_remove("TOKEN_SECRET");
    command
}

/// Execute an external dependency with the operation's finite deadline.
pub fn process_output(command: &mut Command) -> std::io::Result<Output> {
    let deadline = current().map_or(Duration::from_secs(60), |context| context.process_deadline);
    bounded_output(command, deadline)
}

/// Bound an external dependency with an explicit deadline and injectable runner.
pub fn bounded_output(command: &mut Command, deadline: Duration) -> std::io::Result<Output> {
    if let Some(runner) = current().and_then(|context| context.process_runner) {
        runner.output(command, deadline)
    } else {
        crate::bounded_process::output(command, deadline)
    }
}

/// Bound a small dependency response while retaining the injected operation runner.
/// Native pipes retain at most maximum+1 bytes each; fixtures must obey their runner contract.
pub fn bounded_output_limited(
    command: &mut Command,
    deadline: Duration,
    maximum: usize,
) -> std::io::Result<Output> {
    if maximum == 0 || maximum > 8 * 1024 * 1024 {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "dependency byte cap must be within 1..=8 MiB",
        ));
    }
    if let Some(runner) = current().and_then(|context| context.process_runner) {
        let output = runner.output(command, deadline)?;
        if output.stdout.len() > maximum || output.stderr.len() > maximum {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "dependency output exceeds its explicit byte cap",
            ));
        }
        Ok(output)
    } else {
        crate::bounded_process::output_limited(command, deadline, maximum)
    }
}

/// Start a background dependency through the operation runner, preserving its pipes.
pub fn spawn_process(command: &mut Command) -> std::io::Result<std::process::Child> {
    if let Some(runner) = current().and_then(|context| context.process_runner) {
        runner.spawn(command)
    } else {
        command.spawn()
    }
}
