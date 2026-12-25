//! Offline regression cases. All upstream traffic stays on a fixture listener.
use std::ffi::{OsStr, OsString};
use std::sync::Mutex;
use std::time::Duration;

use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};
use clap::Parser as _;
use providers::{Provider, Route};

use super::*;
use crate::operation_context::{OperationContext, ProcessRunner};

fn args(name: &str) -> WithArgs {
    let invocation = ["router", "with", "--interactive", name]
        .into_iter()
        .map(OsString::from)
        .collect();
    let cli =
        crate::cli::Cli::try_parse_from(crate::cli::protect_client_arguments(invocation, true))
            .expect("client accepted");
    let Some(crate::cli::Command::With(args)) = cli.command else {
        panic!("with expected");
    };
    args
}

pub(super) async fn fixture(app: Router) -> (String, tokio::task::JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let task = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (base, task)
}

fn route(base: String) -> Route {
    Route {
        provider: Provider {
            name: "kilo",
            base,
            key: None,
        },
        model: "kilo-auto/free".into(),
        id: "kilo-free".into(),
    }
}

pub(super) fn answer() -> Json<Value> {
    Json(json!({
        "id":"completion","object":"chat.completion","model":"kilo-auto/free",
        "choices":[{"index":0,"message":{"role":"assistant","content":"Hi"},"finish_reason":"stop"}],
        "usage":{"prompt_tokens":1,"completion_tokens":1,"total_tokens":2}
    }))
}

#[tokio::test]
async fn discovery_serializes_parallel_launches_and_caches_negative_results() {
    let calls = Arc::new(Mutex::new(Vec::new()));
    let recorded = calls.clone();
    let app = Router::new()
        .route(
            "/models",
            get(|| async {
                Json(json!({"data":[
                    {"id":"paid"},{"id":"kilo-auto/free"},
                    {"id":"orcarouter/free"},{"id":"example-free"}
                ]}))
            }),
        )
        .route("/empty/models", get(|| async { Json(json!({})) }))
        .route(
            "/chat/completions",
            post(move |Json(body): Json<Value>| async move {
                recorded.lock().unwrap().push(body);
                answer()
            }),
        );
    let (base, task) = fixture(app).await;
    let home = tempfile::tempdir().unwrap();
    let root = home.path();
    let client = providers::transport().unwrap();
    let provider = route(base.clone()).provider;
    let at = |seconds| {
        let mut context = OperationContext::isolated(root);
        context.now = Some(chrono::DateTime::from_timestamp(seconds, 0).unwrap());
        context
    };
    let start = at(10);
    let (a, b) = tokio::join!(
        start.scope_async(provider.cached(root, &client)),
        start.scope_async(provider.cached(root, &client))
    );
    assert_eq!(a.unwrap(), ["kilo-auto/free"]);
    assert_eq!(b.unwrap(), ["kilo-auto/free"]);
    let week = 7 * 86_400;
    assert_eq!(
        at(9 + week)
            .scope_async(provider.cached(root, &client))
            .await
            .unwrap(),
        ["kilo-auto/free"]
    );
    assert_eq!(
        *calls.lock().unwrap(),
        [json!({
            "model":"kilo-auto/free","messages":[{"role":"user","content":"hi"}],
            "max_tokens":1,"stream":false
        })]
    );
    let empty = route(format!("{base}/empty")).provider;
    assert_eq!(
        at(10 + week)
            .scope_async(empty.cached(root, &client))
            .await
            .unwrap(),
        Vec::<String>::new()
    );
    assert_eq!(
        at(11 + week)
            .scope_async(provider.cached(root, &client))
            .await
            .unwrap(),
        Vec::<String>::new()
    );
    assert_eq!(
        at(10 + 2 * week)
            .scope_async(provider.cached(root, &client))
            .await
            .unwrap(),
        ["kilo-auto/free"]
    );
    assert_eq!(calls.lock().unwrap().len(), 2);
    let mut orca = route(base).provider;
    orca.name = "orcarouter";
    let selected = start.scope_async(orca.cached(root, &client)).await.unwrap();
    assert_eq!(selected, ["orcarouter/free", "example-free"]);
    assert_eq!(calls.lock().unwrap().len(), 4);
    task.abort();
    let _ = task.await;
}

#[test]
fn github_actions_and_opt_out_never_load_cached_or_network_routes() {
    for (name, value) in [
        ("GITHUB_ACTIONS", "true"),
        ("CI", "1"),
        ("ROUTER_FREE_PROVIDERS", "0"),
    ] {
        let home = tempfile::tempdir().unwrap();
        let mut context = OperationContext::isolated(home.path());
        context.set_env(name, value);
        assert!(!context.scope(providers::enabled));
        assert!(!context.scope(|| automatic(&args("claude"))));
    }
}

#[tokio::test]
async fn session_authenticates_all_dialects_and_rejects_unprobed_models() {
    let app = Router::new().route(
        "/chat/completions",
        post(
            |headers: axum::http::HeaderMap, Json(body): Json<Value>| async move {
                assert_eq!(body["model"], "kilo-auto/free");
                assert!(body.get("models").is_none());
                assert!(body.get("metadata").is_none());
                assert!(body.get("safety_identifier").is_none());
                assert!(!body.to_string().contains("private-device"));
                assert!(headers.get("authorization").is_none());
                assert!(headers.get("x-api-key").is_none());
                answer()
            },
        ),
    );
    let (base, upstream) = fixture(app).await;
    let client = providers::transport().unwrap();
    let mut launch = args("pi");
    launch.run_max_requests = Some(5);
    let session = Arc::new(
        gateway::Session::new(
            &launch,
            client.clone(),
            "private".into(),
            vec![route(base)],
            "kilo-free".into(),
        )
        .unwrap(),
    );
    let (url, server) = fixture(gateway::router(Arc::downgrade(&session))).await;
    let catalog = format!("{url}/api/models");
    assert_eq!(
        client.get(&catalog).send().await.unwrap().status(),
        StatusCode::UNAUTHORIZED
    );
    let chat = format!("{url}/api/services/openai/v1/chat/completions");
    let send = |model| {
        client
            .post(&chat)
            .bearer_auth("private")
            .json(&json!({
                "model":model, "messages":[{"role":"user","content":"hello"}]
            }))
            .send()
    };
    assert_eq!(send("paid").await.unwrap().status(), StatusCode::FORBIDDEN);
    let messages = json!([{"role":"user","content":"hello"}]);
    for (path, body, pointer) in [
        (
            "/api/services/openai/v1/chat/completions",
            json!({
                "model":"kilo-free","models":["paid"],"messages":messages
            }),
            "/choices/0/message/content",
        ),
        (
            "/api/services/anthropic/v1/messages",
            json!({
                "model":"kilo-free","max_tokens":20,
                "messages":[
                    {"role":"user","content":"hello"},
                    {"role":"system","content":[{"type":"text","text":"reminder"}]}
                ],
                "system":[{"type":"text","text":"Test","cache_control":{"type":"ephemeral"}}],
                "metadata":{"user_id":"private-device".repeat(10)}
            }),
            "/content/0/text",
        ),
        (
            "/api/services/codex/v1/responses",
            json!({
                "model":"kilo-free","input":"hello","store":false
            }),
            "/output/0/content/0/text",
        ),
        (
            "/api/services/gemini/v1beta/models/kilo-free:generateContent",
            json!({
                "contents":[{"role":"user","parts":[{"text":"hello"}]}]
            }),
            "/candidates/0/content/parts/0/text",
        ),
        (
            "/mcp",
            json!({"jsonrpc":"2.0","id":1,"method":"tools/call",
                "params":{"name":"ask_router","arguments":{"prompt":"hello"}}
            }),
            "/result/content/0/text",
        ),
    ] {
        let reply: Value = client
            .post(format!("{url}{path}"))
            .header("x-api-key", "private")
            .json(&body)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(
            reply.pointer(pointer).and_then(Value::as_str),
            Some("Hi"),
            "{path}: {reply}"
        );
    }
    assert_eq!(
        send("kilo-free").await.unwrap().status(),
        StatusCode::TOO_MANY_REQUESTS
    );
    drop(session);
    assert_eq!(
        client.get(catalog).send().await.unwrap().status(),
        StatusCode::GONE
    );
    server.abort();
    upstream.abort();
    let _ = tokio::join!(server, upstream);
}

#[derive(Default)]
struct FakeChild {
    homes: Mutex<Vec<std::path::PathBuf>>,
    endpoint: Mutex<Option<std::net::SocketAddr>>,
}

impl ProcessRunner for FakeChild {
    fn output(&self, command: &mut Command, _: Duration) -> std::io::Result<std::process::Output> {
        let env = command
            .get_envs()
            .collect::<std::collections::HashMap<_, _>>();
        let home = Path::new(env[OsStr::new("HOME")].unwrap());
        assert!(home.is_dir());
        for (name, _) in crate::operation_context::KEYED_GATEWAYS {
            let key = format!("ROUTER_FREE_{}_KEY", name.to_ascii_uppercase());
            assert!(env.get(OsStr::new(&key)).copied().flatten().is_none());
        }
        let client = command.get_program().to_str().unwrap();
        let argv = command.get_args().collect::<Vec<_>>();
        assert!(!argv.iter().any(|arg| *arg == "--print" || *arg == "exec"));
        match client {
            "cursor-agent" => {
                assert!(home.join(".cursor/mcp.json").is_file());
                for name in ["CURSOR_CONFIG_DIR", "CURSOR_DATA_DIR"] {
                    assert!(env.get(OsStr::new(name)).copied().flatten().is_none());
                }
            }
            "pi" => {
                use std::io::{Read as _, Write as _};

                let directory = Path::new(env[OsStr::new("PI_CODING_AGENT_DIR")].unwrap());
                assert_eq!(directory, home.join(".pi/agent"));
                let source = fs::read(directory.join("models.json"))?;
                let config: Value = serde_json::from_slice(&source).unwrap();
                let provider = &config["providers"]["link-assistant"];
                let reference = provider["apiKey"].as_str().unwrap();
                assert_eq!(reference, "$LINK_ASSISTANT_TOKEN");
                let key = reference.strip_prefix('$').unwrap();
                let base = provider["baseUrl"].as_str().unwrap();
                let url = reqwest::Url::parse(base).unwrap();
                let address = url.socket_addrs(|| None).unwrap()[0];
                assert!(address.ip().is_loopback());
                let token = env[OsStr::new(key)].unwrap().to_str().unwrap();
                assert!(!config.to_string().contains(token));
                let timeout = Duration::from_secs(5);
                let mut stream = std::net::TcpStream::connect_timeout(&address, timeout)?;
                stream.set_read_timeout(Some(timeout))?;
                stream.set_write_timeout(Some(timeout))?;
                write!(
                    stream,
                    "GET /api/models HTTP/1.1\r\nHost: {address}\r\nAuthorization: Bearer {token}\r\nConnection: close\r\n\r\n"
                )?;
                let mut response = String::new();
                stream.take(16384).read_to_string(&mut response)?;
                assert!(response.starts_with("HTTP/1.1 200"));
                assert!(response.contains("kilo-free"));
                *self.endpoint.lock().unwrap() = Some(address);
            }
            "agy" => assert!(argv.contains(&OsStr::new("--settings"))),
            "agent" => assert!(argv.contains(&OsStr::new("--interactive"))),
            "codex" => assert!(home.join(".codex/config.toml").is_file()),
            "grok" => assert!(home.join(".grok/config.toml").is_file()),
            "gemini" => assert!(home.join(".gemini/settings.json").is_file()),
            "qwen" => assert!(home.join(".qwen/settings.json").is_file()),
            "opencode" => assert!(home.join(".config/opencode/opencode.json").is_file()),
            "claude" => {
                for key in [
                    "CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS",
                    "CLAUDE_CODE_DISABLE_THINKING",
                ] {
                    assert_eq!(env[OsStr::new(key)], Some(OsStr::new("1")));
                }
                assert_eq!(
                    env[OsStr::new("ANTHROPIC_MODEL")],
                    Some(OsStr::new("kilo-free"))
                );
                let settings: Value = serde_json::from_str(argv[1].to_str().unwrap()).unwrap();
                assert_eq!(settings["modelPicker"]["options"][0]["model"], "kilo-free");
                assert_eq!(
                    settings["modelPicker"]["options"][1]["model"],
                    "kilo-free-second"
                );
                assert_eq!(settings["modelPicker"]["replaceBuiltInOptions"], true);
            }
            _ => panic!("unexpected program {client}"),
        }
        self.homes.lock().unwrap().push(home.to_owned());
        Ok(std::process::Output {
            status: std::process::ExitStatus::default(),
            stdout: Vec::new(),
            stderr: Vec::new(),
        })
    }
}

#[tokio::test]
async fn every_bare_terminal_launch_has_an_isolated_home_until_child_exit() {
    let home = tempfile::tempdir().unwrap();
    let child = Arc::new(FakeChild::default());
    let mut context = OperationContext::isolated(home.path());
    context.process_runner = Some(child.clone());
    context.set_env("CURSOR_CONFIG_DIR", "personal-config");
    context.set_env("CURSOR_DATA_DIR", "personal-data");
    context.set_env("PI_CODING_AGENT_DIR", "personal-pi");
    for (name, _) in crate::operation_context::KEYED_GATEWAYS {
        let key = format!("ROUTER_FREE_{}_KEY", name.to_ascii_uppercase());
        context.set_env(key, "never-inherit");
    }
    assert_eq!(args("antigravity").client, ClientKind::Antigravity);
    for kind in ClientKind::ALL {
        let invocation = args(kind.command());
        let mut routes = vec![route("http://127.0.0.1:1".into())];
        if kind == ClientKind::ClaudeCode {
            let mut second = route("http://127.0.0.1:1".into());
            second.id = "kilo-free-second".into();
            second.model = "another:free".into();
            routes.push(second);
        }
        let result = context
            .scope_async(launch(&invocation, providers::transport().unwrap(), routes))
            .await;
        assert_eq!(result.unwrap(), ExitCode::SUCCESS, "{kind}");
        let directory = child.homes.lock().unwrap().pop().unwrap();
        assert!(!directory.exists(), "{kind}");
        if kind == ClientKind::Pi {
            let address = child.endpoint.lock().unwrap().take().unwrap();
            assert!(
                std::net::TcpStream::connect_timeout(&address, Duration::from_secs(1)).is_err()
            );
        }
    }
}

#[tokio::test]
async fn temporary_streams_finish_in_the_client_dialect() {
    use axum::response::IntoResponse as _;

    let app = Router::new().route(
        "/chat/completions",
        post(|Json(body): Json<Value>| async move {
            if body["stream"] == false {
                return answer().into_response();
            }
            let chunk = json!({
                "object":"chat.completion.chunk",
                "choices":[{"index":0,"delta":{"content":"Hi"},"finish_reason":"stop"}]
            });
            format!("data: {chunk}\n\ndata: [DONE]\n\n").into_response()
        }),
    );
    let (base, upstream) = fixture(app).await;
    let client = providers::transport().unwrap();
    let mut launch = args("codex");
    launch.fixed_run_ttl = true;
    launch.run_ttl_hours = 1;
    let session = Arc::new(
        gateway::Session::new(
            &launch,
            client.clone(),
            "private".into(),
            vec![route(base)],
            "kilo-free".into(),
        )
        .unwrap(),
    );
    let (url, server) = fixture(gateway::router(Arc::downgrade(&session))).await;
    let messages = json!([{"role":"user","content":"hello"}]);
    for (path, body, end) in [
        (
            "openai/v1/chat/completions",
            json!({"model":"kilo-free","messages":messages,"stream":true}),
            "[DONE]",
        ),
        (
            "anthropic/v1/messages",
            json!({"model":"kilo-free","messages":messages,"max_tokens":20,"stream":true}),
            "message_stop",
        ),
        (
            "codex/v1/responses",
            json!({"model":"kilo-free","input":"hello","store":false,"stream":true}),
            "response.completed",
        ),
        (
            "gemini/v1beta/models/kilo-free:streamGenerateContent",
            json!({"contents":[{"role":"user","parts":[{"text":"hello"}]}]}),
            "candidates",
        ),
    ] {
        let reply = client
            .post(format!("{url}/api/services/{path}"))
            .header("x-goog-api-key", "private")
            .json(&body)
            .send()
            .await
            .unwrap();
        assert_eq!(reply.status(), StatusCode::OK, "{path}");
        assert_eq!(reply.headers()["content-type"], "text/event-stream");
        let text = reply.text().await.unwrap();
        assert!(text.contains("Hi") && text.contains(end), "{path}: {text}");
    }
    let models: Value = client
        .get(format!("{url}/api/services/gemini/v1beta/models"))
        .bearer_auth("private")
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(models["models"][0]["name"], "models/kilo-free");
    server.abort();
    upstream.abort();
    let _ = tokio::join!(server, upstream);
}

#[tokio::test]
async fn cursor_control_messages_are_free_and_horde_serves_only_text_tools() {
    let app = Router::new().route(
        "/chat/completions",
        post(|Json(body): Json<Value>| async move {
            assert!(body.get("stream").is_none());
            assert_eq!(body["max_tokens"], 512);
            assert_eq!(body["messages"][0]["content"], "question");
            answer()
        }),
    );
    let (base, upstream) = fixture(app).await;
    let client = providers::transport().unwrap();
    let mut launch = args("cursor-agent");
    launch.run_max_requests = Some(1);
    let mut horde = route(base);
    horde.provider.name = "aihorde";
    horde.id = "aihorde-free".into();
    let session = Arc::new(
        gateway::Session::new(
            &launch,
            client.clone(),
            "private".into(),
            vec![horde],
            "aihorde-free".into(),
        )
        .unwrap(),
    );
    let (url, server) = fixture(gateway::router(Arc::downgrade(&session))).await;
    let send = |path: &str, body: Value| {
        client
            .post(format!("{url}{path}"))
            .bearer_auth("private")
            .json(&body)
            .send()
    };
    for (method, pointer, expected) in [
        ("initialize", "/result/capabilities/tools", json!({})),
        ("ping", "/result", json!({})),
        ("tools/list", "/result/tools/0/name", json!("ask_router")),
        ("other", "/error/code", json!(-32601)),
    ] {
        let body = json!({"jsonrpc":"2.0","id":2,"method":method});
        let reply: Value = send("/mcp", body).await.unwrap().json().await.unwrap();
        assert_eq!(reply["id"], 2);
        assert_eq!(reply.pointer(pointer), Some(&expected));
    }
    let ready = json!({"jsonrpc":"2.0","method":"notifications/initialized"});
    let status = send("/mcp", ready).await.unwrap().status();
    assert_eq!(status, StatusCode::ACCEPTED);
    let chat = json!({"model":"aihorde-free","messages":[]});
    let rejected = send("/api/services/openai/v1/chat/completions", chat).await;
    assert_eq!(rejected.unwrap().status(), StatusCode::BAD_REQUEST);
    let call = json!({"id":3,"method":"tools/call","params":{
        "name":"ask_router","arguments":{"prompt":"question"}
    }});
    let reply: Value = send("/mcp", call).await.unwrap().json().await.unwrap();
    assert_eq!(reply["result"]["content"][0]["text"], "Hi");
    server.abort();
    upstream.abort();
    let _ = tokio::join!(server, upstream);
}

#[tokio::test]
async fn invalid_input_and_provider_errors_stay_local_and_redacted() {
    use axum::response::IntoResponse as _;

    let app = Router::new().route(
        "/chat/completions",
        post(|Json(body): Json<Value>| async move {
            if body["model"] == "rate-limited" {
                let status = StatusCode::TOO_MANY_REQUESTS;
                return (status, "private upstream detail").into_response();
            }
            Json(json!({"unexpected":"private upstream detail"})).into_response()
        }),
    );
    let (base, upstream) = fixture(app).await;
    let client = providers::transport().unwrap();
    let mut limited = route(base.clone());
    limited.id = "limited".into();
    limited.model = "rate-limited".into();
    let session = Arc::new(
        gateway::Session::new(
            &args("pi"),
            client.clone(),
            "private".into(),
            vec![limited, route(base)],
            "kilo-free".into(),
        )
        .unwrap(),
    );
    let (url, server) = fixture(gateway::router(Arc::downgrade(&session))).await;
    let chat = format!("{url}/api/services/openai/v1/chat/completions");
    let read = client.get(&chat).bearer_auth("private");
    let reply = read.send().await.unwrap();
    assert_eq!(reply.status(), StatusCode::METHOD_NOT_ALLOWED);
    let invalid = client
        .post(&chat)
        .bearer_auth("private")
        .body("invalid")
        .send()
        .await
        .unwrap();
    assert_eq!(invalid.status(), StatusCode::BAD_REQUEST);
    for (path, body, expected) in [
        (
            "openai/v1/chat/completions",
            json!({"model":"limited"}),
            StatusCode::TOO_MANY_REQUESTS,
        ),
        (
            "openai/v1/chat/completions",
            json!({"model":"kilo-free"}),
            StatusCode::BAD_GATEWAY,
        ),
        (
            "codex/v1/responses",
            json!({"model":"kilo-free","previous_response_id":"old"}),
            StatusCode::BAD_REQUEST,
        ),
        ("other", json!({}), StatusCode::NOT_FOUND),
    ] {
        let reply = client
            .post(format!("{url}/api/services/{path}"))
            .bearer_auth("private")
            .json(&body)
            .send()
            .await
            .unwrap();
        assert_eq!(reply.status(), expected);
        assert!(!reply.text().await.unwrap().contains("private upstream"));
    }
    server.abort();
    upstream.abort();
    let _ = tokio::join!(server, upstream);
}

#[tokio::test]
async fn missing_clients_disabled_discovery_and_unknown_models_stop_before_spawn() {
    let home = tempfile::tempdir().unwrap();
    let mut context = OperationContext::isolated(home.path());
    context.set_env("PATH", home.path());
    context.set_env("GITHUB_ACTIONS", "true");
    let mut invocation = args("pi");
    let missing = context.scope_async(run(&invocation)).await.unwrap_err();
    assert!(missing.to_string().contains("install pi"));
    fs::write(home.path().join("pi"), []).unwrap();
    let empty = context.scope_async(run(&invocation)).await.unwrap_err();
    assert!(empty.to_string().contains("no free model"));
    assert!(!home.path().join(".config").exists());
    invocation.model = Some("unlisted".into());
    let client = providers::transport().unwrap();
    let routes = vec![route("http://127.0.0.1:1".into())];
    let failure = launch(&invocation, client, routes).await.unwrap_err();
    assert!(failure.to_string().contains("unlisted"));
}

#[tokio::test]
async fn temporary_codex_requests_use_authenticated_bounded_decoding() {
    let app = Router::new().route("/chat/completions", post(async || answer()));
    let (base, upstream) = fixture(app).await;
    let client = providers::transport().unwrap();
    let session = Arc::new(
        gateway::Session::new(
            &args("codex"),
            client.clone(),
            "private".into(),
            vec![route(base)],
            "kilo-free".into(),
        )
        .unwrap(),
    );
    let (url, server) = fixture(gateway::router(Arc::downgrade(&session))).await;
    let send = |service: &str, key: &str, bytes: Vec<u8>| {
        client
            .post(format!("{url}/api/services/{service}/v1/responses"))
            .bearer_auth(key)
            .header("content-encoding", "zstd")
            .body(bytes)
            .send()
    };
    for (service, key, status) in [
        ("codex", "wrong", StatusCode::UNAUTHORIZED),
        ("openai", "private", StatusCode::UNSUPPORTED_MEDIA_TYPE),
        ("codex", "private", StatusCode::BAD_REQUEST),
    ] {
        let response = send(service, key, vec![1]).await.unwrap();
        assert_eq!(response.status(), status);
    }
    let body = br#"{"model":"kilo-free","input":"hello","store":false}"#;
    let encoded = zstd::encode_all(body.as_slice(), 1).unwrap();
    let response = send("codex", "private", encoded).await.unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let reply: Value = response.json().await.unwrap();
    assert_eq!(reply["output"][0]["content"][0]["text"], "Hi");
    for task in [server, upstream] {
        task.abort();
        let _ = task.await;
    }
}

#[cfg(unix)]
#[path = "local_vendor_tests.rs"]
mod disposable_vendor;

#[tokio::test]
async fn stale_selection_and_managed_state_do_not_mask_a_live_local_router() {
    use crate::managed_server::{PersistedServer, claim_state_root, save_persisted};

    let home = tempfile::tempdir().unwrap();
    let _guard = claim_state_root(home.path().to_owned());
    let mut context = OperationContext::isolated(home.path());
    context.environment.clear();
    context.set_env("HOME", home.path());
    let (base, task) = fixture(Router::new().route("/api/health", get(|| async { "ok" }))).await;
    context.set_env("ROUTER_PORT", base.rsplit_once(':').unwrap().1);
    let stale = PersistedServer {
        server: "http://127.0.0.1:18080".into(),
        token: Some("never-forward".into()),
        ..PersistedServer::default()
    };
    let path = save_persisted(&stale).unwrap();
    let original = fs::read(&path).unwrap();
    fs::write(
        path.with_file_name("managed-server.json"),
        r#"{"port":18080}"#,
    )
    .unwrap();
    let mut invocation = args("claude");
    for local in [false, true] {
        invocation.local = local;
        assert!(context.scope(|| local_default(&invocation)));
        let server = context
            .scope_async(crate::managed_server::launch_router())
            .await
            .unwrap();
        assert_eq!(server.base_url, base);
        assert!(server.token.is_none());
        assert!(
            context
                .scope_async(target(&invocation, true))
                .await
                .is_none()
        );
    }
    assert_eq!(fs::read(path).unwrap(), original);
    save_persisted(&PersistedServer {
        server: base.clone(),
        token: Some("local-only".into()),
        ..PersistedServer::default()
    })
    .unwrap();
    context.set_env("ROUTER_URL", "https://remote.invalid");
    context.set_env("LINK_ASSISTANT_ROUTER_TOKEN", "remote-only");
    let reused = context
        .scope_async(target(&invocation, true))
        .await
        .unwrap();
    assert_eq!(reused.base_url, base);
    assert_eq!(reused.token.as_deref(), Some("local-only"));
    task.abort();
    let _ = task.await;
}

#[test]
fn explicit_targets_and_profile_operations_prevent_free_discovery() {
    let home = tempfile::tempdir().unwrap();
    let mut context = OperationContext::isolated(home.path());
    context.environment.clear();
    let mut invocation = args("claude");
    assert!(context.scope(|| local_default(&invocation)));
    invocation.managed = true;
    assert!(!context.scope(|| local_default(&invocation)));
    invocation.managed = false;
    invocation.server = Some("https://example.test".into());
    assert!(!context.scope(|| local_default(&invocation)));
    invocation.server = None;
    invocation.token_stdin = true;
    assert!(!context.scope(|| local_default(&invocation)));
    invocation.token_stdin = false;
    invocation.extend_global_config = true;
    assert!(!context.scope(|| local_default(&invocation)));
    invocation.extend_global_config = false;
    context.set_env("ROUTER_URL", "https://example.test");
    assert!(!context.scope(|| local_default(&invocation)));
    invocation.local = true;
    assert!(context.scope(|| local_default(&invocation)));
}
