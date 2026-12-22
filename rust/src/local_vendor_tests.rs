//! Exercise the real session with a loopback route injected after discovery.
//! Never override the CI ban on querying free providers.
use std::process::Output;
use std::sync::atomic::{AtomicBool, Ordering};

use axum::http::HeaderMap;
use axum::response::{IntoResponse as _, Response};
use portable_pty::CommandBuilder;

use super::*;

#[path = "../tests/common/tiers.rs"]
mod tiers;

const PROMPT: &str = "What is the disposable fixture answer?";
const REPLY: &str = "ROUTER_TEMP_OK";

fn completion(stream: bool) -> Response {
    if !stream {
        let Json(mut body) = answer();
        body["choices"][0]["message"]["content"] = json!(REPLY);
        return Json(body).into_response();
    }
    let chunk = |delta: Value, finish: Value| {
        json!({
            "id":"chatcmpl-offline","object":"chat.completion.chunk","created":0,
            "model":"kilo-auto/free",
            "choices":[{"index":0,"delta":delta,"finish_reason":finish}]
        })
    };
    let first = chunk(json!({"role":"assistant","content":REPLY}), Value::Null);
    let last = chunk(json!({}), json!("stop"));
    (
        [("content-type", "text/event-stream")],
        format!("data: {first}\n\ndata: {last}\n\ndata: [DONE]\n\n"),
    )
        .into_response()
}

fn context(home: &Path) -> OperationContext {
    let mut context = OperationContext::isolated(home);
    let mut git = Command::new("git");
    crate::verification_client::environment(&mut git, home);
    context.environment.clear();
    for (key, value) in git.get_envs() {
        if let Some(value) = value {
            context.set_env(key, value);
        }
    }
    context.working_directory = home.join("workspace");
    git.args(["init", "--quiet"])
        .arg(&context.working_directory);
    let output = crate::bounded_process::output(&mut git, Duration::from_secs(10)).unwrap();
    assert!(output.status.success());
    context
}

fn enabled(name: &str) -> bool {
    let tier = tiers::Tier::RealClientOffline;
    if !tiers::opt_in(tier, "ROUTER_REAL_CLIENT_TESTS") {
        return false;
    }
    if !crate::clients::command_exists(name) {
        let variable = format!("ROUTER_REAL_CLIENT_{}_VERSION", name.to_ascii_uppercase());
        assert!(
            tiers::protected(&variable).is_none(),
            "missing pinned {name}"
        );
        tiers::unavailable(tier, &tiers::current_test(), &format!("{name} missing"));
        return false;
    }
    true
}

async fn exchange(name: &str) {
    if !enabled(name) {
        return;
    }
    let home = tempfile::tempdir().unwrap();
    let context = context(home.path());
    let received = Arc::new(AtomicBool::new(false));
    let observed = received.clone();
    let app = Router::new().route(
        "/chat/completions",
        post(
            move |headers: HeaderMap, Json(body): Json<Value>| async move {
                assert_eq!(body["model"], "kilo-auto/free");
                assert!(!headers.contains_key("authorization"));
                if body["messages"].to_string().contains(PROMPT) {
                    observed.store(true, Ordering::Relaxed);
                }
                completion(body["stream"] == true)
            },
        ),
    );
    let (base, task) = fixture(app).await;
    let mut invocation = args(name);
    invocation.interactive = false;
    invocation.non_interactive = true;
    invocation.client_args = vec![PROMPT.into()];
    let client = providers::transport().unwrap();
    let result = context
        .scope_async(launch(&invocation, client, vec![route(base)]))
        .await;
    task.abort();
    let _ = task.await;
    let status = result.unwrap();
    let data = context.output.lock().unwrap().data.clone().unwrap();
    let diagnostics = crate::login_url::redact_secrets(&data.to_string());
    let excerpt = diagnostics.chars().take(2000).collect::<String>();
    assert_eq!(status, ExitCode::SUCCESS, "{name} {excerpt}");
    assert!(received.load(Ordering::Relaxed), "{name} {excerpt}");
    assert!(
        data["stdout"].as_str().unwrap().contains(REPLY),
        "{name} {excerpt}"
    );
}

struct Terminal;

impl ProcessRunner for Terminal {
    fn output(&self, command: &mut Command, deadline: Duration) -> std::io::Result<Output> {
        let mut builder = CommandBuilder::new(command.get_program());
        builder.env_clear();
        builder.args(command.get_args());
        builder.cwd(command.get_current_dir().unwrap());
        for (key, value) in command.get_envs() {
            if let Some(value) = value {
                builder.env(key, value);
            }
        }
        builder.env("TERM", "xterm-256color");
        let pty = crate::login_pty::PtySession::spawn(builder)?;
        let ready = pty.wait_for_screen(
            |text| {
                let screen = text.to_ascii_lowercase();
                let prompts = ["kilo-free", "trust", "theme", "type your", "ask anything"];
                prompts.iter().any(|marker| screen.contains(marker))
                    || (command.get_program() == "cursor-agent"
                        && (screen.contains("log in") || screen.contains("sign in")))
            },
            Duration::ZERO,
            deadline,
        );
        assert!(
            ready.is_ok() && pty.is_running(),
            "expected a live TUI or first-run prompt, got {:?} {}",
            ready.err(),
            pty.transcript_tail(1000)
        );
        // Drop terminates the entire PTY process group. The adapter reports
        // successful observation of startup, not a natural vendor exit.
        drop(pty);
        Ok(Output {
            status: std::process::ExitStatus::default(),
            stdout: vec![],
            stderr: vec![],
        })
    }
}

async fn terminal(name: &str) {
    if !enabled(name) {
        return;
    }
    let home = tempfile::tempdir().unwrap();
    let mut context = context(home.path());
    context.process_runner = Some(Arc::new(Terminal));
    context.process_deadline = Duration::from_secs(30);
    context.environment.remove(OsStr::new("CI"));
    let (base, task) = fixture(Router::new()).await;
    let client = providers::transport().unwrap();
    let result = context
        .scope_async(launch(&args(name), client, vec![route(base)]))
        .await;
    task.abort();
    let _ = task.await;
    assert_eq!(result.unwrap(), ExitCode::SUCCESS);
}

macro_rules! vendor {
    ($name:literal, $request:ident, $tui:ident) => {
        #[tokio::test]
        async fn $request() {
            exchange($name).await;
        }

        #[tokio::test]
        async fn $tui() {
            terminal($name).await;
        }
    };
}

vendor!("claude", claude_request, claude_tui);
vendor!("codex", codex_request, codex_tui);
vendor!("gemini", gemini_request, gemini_tui);
vendor!("qwen", qwen_request, qwen_tui);
vendor!("opencode", opencode_request, opencode_tui);
vendor!("agent", agent_request, agent_tui);
vendor!("grok", grok_request, grok_tui);
vendor!("agy", agy_request, agy_tui);
vendor!("pi", pi_request, pi_tui);

// Cursor requires a native account for chat. Never automate a login or
// submit a prompt to its proprietary service in the offline tier.
#[tokio::test]
async fn cursor_tui() {
    terminal("cursor-agent").await;
}
