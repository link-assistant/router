//! A server application reaches an ordinary OpenAI-compatible provider with
//! its own budgeted `openai-chat` token (issue #840).
//!
//! Before the `openai-chat` client kind existed, a provider could only list
//! CLI adapters in `supported_clients`, so a plain HTTP client was refused
//! with 403 "the stored provider has no tested adapter for this signed client
//! request". These tests start the real binary, issue the token through the
//! management API and send the request a server application sends: Bearer
//! auth and Chat Completions, with no CLI fingerprint.

#![cfg(unix)]

use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use link_assistant_router::providers::{ProviderStore, ProviderUpsert};

#[path = "support/free_port.rs"]
mod free_port;
use free_port::free_port;

const TOKEN_SECRET: &str = "openai-chat-e2e-secret";
const ADMIN_KEY: &str = "openai-chat-e2e-admin";
const MODEL: &str = "gpt-oss-120b";

struct RouterProcess(Child);

impl Drop for RouterProcess {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// An OpenAI-compatible upstream that lists one model and answers every Chat
/// Completions request, counting how many reached it.
async fn upstream(hits: Arc<AtomicUsize>) -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind fake provider");
    let address = listener.local_addr().expect("fake provider address");
    let app = axum::Router::new()
        .route(
            "/v1/models",
            axum::routing::get(|| async {
                axum::Json(serde_json::json!({"object": "list", "data": [{"id": MODEL}]}))
            }),
        )
        .route(
            "/v1/chat/completions",
            axum::routing::post(move || {
                hits.fetch_add(1, Ordering::SeqCst);
                std::future::ready(axum::Json(serde_json::json!({
                    "id": "chatcmpl-e2e",
                    "object": "chat.completion",
                    "created": 1,
                    "model": MODEL,
                    "choices": [{
                        "index": 0,
                        "message": {"role": "assistant", "content": "scored"},
                        "finish_reason": "stop"
                    }],
                    "usage": {"prompt_tokens": 3, "completion_tokens": 1, "total_tokens": 4}
                })))
            }),
        );
    tokio::spawn(async move { axum::serve(listener, app).await.expect("serve provider") });
    format!("http://{address}/v1")
}

/// Placeholder public endpoint the record is saved with before it is pointed
/// at the loopback fake.
const PUBLIC_BASE_URL: &str = "https://llm.example.com/v1";

/// Register the provider the way an operator does, listing only the server
/// application as its supported client.
fn seed_stored_provider(data: &std::path::Path, base_url: &str) {
    let store = ProviderStore::open(data, TOKEN_SECRET).expect("open provider store");
    store
        .upsert(ProviderUpsert {
            name: "neuraldeep".into(),
            kind: Some("openai-compatible".into()),
            base_url: PUBLIC_BASE_URL.into(),
            default_model: Some(MODEL.into()),
            models: Some(vec![MODEL.into()]),
            supported_clients: Some(vec!["openai-chat".into()]),
            api_key: Some("provider-key".into()),
            api_key_env: None,
            encrypted_api_key: None,
            enabled: Some(true),
            subscriber_id: None,
            cost_multiplier: None,
            acknowledge_intermediary_risk: None,
            acknowledge_unsupported_clients: None,
            if_absent: false,
        })
        .expect("install the provider");
    drop(store);
    // Saving refuses a loopback host unless this test process itself allows
    // private networks; the Router under test does (issue #669). Point the
    // stored record at the loopback fake, as the z.ai e2e test does.
    let path = data.join("providers.lenv");
    let stored = std::fs::read_to_string(&path).expect("read provider store");
    assert!(stored.contains(PUBLIC_BASE_URL), "{stored}");
    std::fs::write(&path, stored.replace(PUBLIC_BASE_URL, base_url))
        .expect("point the provider at the fake upstream");
}

fn router(data: &std::path::Path, home: &std::path::Path) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_link-assistant-router"));
    command
        .env("TOKEN_SECRET", TOKEN_SECRET)
        .env("TOKEN_ADMIN_KEY", ADMIN_KEY)
        .env("HOME", home)
        .env_remove("CODEX_HOME")
        .env_remove("CLAUDE_CONFIG_DIR")
        .env_remove("GEMINI_HOME")
        .env_remove("GEMINI_CLI_HOME")
        .env_remove("XDG_CONFIG_HOME")
        .env_remove("QWEN_HOME")
        .env("DATA_DIR", data)
        .env("CLAUDE_CODE_HOME", home.join("claude"))
        .env("STORAGE_POLICY", "memory")
        // The fake provider listens on loopback (issue #669).
        .env("UPSTREAM_ALLOW_PRIVATE_NETWORKS", "loopback")
        .env("DISABLE_LOGIN_API", "true");
    command
}

/// Wait for this Router's own `ok` from `/api/health`; `false` if it exited
/// first, as it does when another listener took its port.
async fn wait_for_health(client: &reqwest::Client, base: &str, child: &mut Child) -> bool {
    let deadline = Instant::now() + Duration::from_secs(60);
    while matches!(child.try_wait(), Ok(None)) {
        if let Ok(response) = client.get(format!("{base}/api/health")).send().await
            && response.status() == reqwest::StatusCode::OK
        {
            return true;
        }
        assert!(
            Instant::now() < deadline,
            "Router never accepted connections"
        );
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    false
}

/// Start a Router configured by `configure`, retrying when a parallel test
/// took its port first.
async fn start(
    client: &reqwest::Client,
    configure: impl Fn() -> Command,
) -> (RouterProcess, String) {
    for _ in 0..5 {
        let port = free_port();
        let child = configure()
            .arg("serve")
            .env("ROUTER_HOST", "127.0.0.1")
            .env("ROUTER_PORT", port.to_string())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .expect("start Router");
        let mut process = RouterProcess(child);
        let base = format!("http://127.0.0.1:{port}");
        if wait_for_health(client, &base, &mut process.0).await {
            return (process, base);
        }
    }
    panic!("Router never accepted connections on a port of its own")
}

async fn issue(
    client: &reqwest::Client,
    base: &str,
    request: serde_json::Value,
) -> serde_json::Value {
    let response = client
        .post(format!("{base}/api/management/tokens/client"))
        .bearer_auth(ADMIN_KEY)
        .json(&request)
        .send()
        .await
        .expect("issue a client token");
    assert_eq!(response.status(), reqwest::StatusCode::OK, "{request}");
    let issued: serde_json::Value = response.json().await.expect("token JSON");
    // The response, budgeted or not, must match the published contract, which
    // `ROUTER_VALIDATE_HTTP_CONTRACTS=1` enforces for generated clients.
    link_assistant_router::contracts::validation::http(
        &axum::http::Method::POST,
        "/api/management/tokens/client",
        200,
        &issued,
    )
    .unwrap_or_else(|error| panic!("client token contract: {error}\n{issued}"));
    issued
}

/// Send the request a server application sends and return its status and body.
async fn chat(
    client: &reqwest::Client,
    url: &str,
    token: &str,
) -> (reqwest::StatusCode, serde_json::Value) {
    let response = client
        .post(url)
        .bearer_auth(token)
        .header("user-agent", "python-httpx/0.28.1")
        .json(&serde_json::json!({
            "model": MODEL,
            "messages": [{"role": "user", "content": "Score this resume."}]
        }))
        .send()
        .await
        .unwrap_or_else(|error| panic!("POST {url}: {error}"));
    let status = response.status();
    (status, response.json().await.unwrap_or_default())
}

/// The token is honored on the `OpenAI` service and nowhere else, and a
/// refused request never reaches the provider.
async fn assert_server_application_reaches_the_provider(
    client: &reqwest::Client,
    base: &str,
    hits: &AtomicUsize,
) {
    let budgeted = issue(
        client,
        base,
        serde_json::json!({
            "client_kind": "openai-chat",
            "ttl_hours": 1,
            "budget_usd": 2.5,
            "budget_reset": "daily"
        }),
    )
    .await;
    assert_eq!(budgeted["client_kind"], "openai-chat", "{budgeted}");
    assert_eq!(budgeted["budget_usd"], 2.5, "{budgeted}");
    assert_eq!(budgeted["budget_reset"], "daily", "{budgeted}");
    assert_eq!(budgeted["budget_basis"], "list", "{budgeted}");

    let issued = issue(
        client,
        base,
        serde_json::json!({"client_kind": "openai-chat", "ttl_hours": 1}),
    )
    .await;
    let token = issued["token"].as_str().expect("token");

    let (status, body) = chat(
        client,
        &format!("{base}/api/services/openai/v1/chat/completions"),
        token,
    )
    .await;
    assert_eq!(status, reqwest::StatusCode::OK, "{body}");
    assert_eq!(body["choices"][0]["message"]["content"], "scored");
    assert_eq!(hits.load(Ordering::SeqCst), 1);

    for mount in ["codex", "qwen"] {
        let (status, body) = chat(
            client,
            &format!("{base}/api/services/{mount}/v1/chat/completions"),
            token,
        )
        .await;
        assert_eq!(status, reqwest::StatusCode::FORBIDDEN, "{mount}: {body}");
    }
    let response = client
        .post(format!("{base}/api/services/openai/v1/responses"))
        .bearer_auth(token)
        .json(&serde_json::json!({"model": MODEL, "input": "Score this resume."}))
        .send()
        .await
        .expect("POST responses");
    assert_eq!(response.status(), reqwest::StatusCode::FORBIDDEN);
    assert_eq!(
        hits.load(Ordering::SeqCst),
        1,
        "a refused request must not reach the provider"
    );
}

/// The issue's case: an operator-registered provider in automatic routing.
#[tokio::test]
async fn a_stored_provider_serves_an_openai_chat_token() {
    let home = tempfile::tempdir().expect("home");
    let data = tempfile::tempdir().expect("data");
    let hits = Arc::new(AtomicUsize::new(0));
    seed_stored_provider(data.path(), &upstream(Arc::clone(&hits)).await);
    let client = reqwest::Client::new();
    let (_router, base) = start(&client, || {
        let mut command = router(data.path(), home.path());
        command.env("UPSTREAM_PROVIDER", "auto");
        command
    })
    .await;
    assert_server_application_reaches_the_provider(&client, &base, &hits).await;

    // The application may list the models its token reaches.
    let issued = issue(
        &client,
        &base,
        serde_json::json!({"client_kind": "openai-chat", "ttl_hours": 1}),
    )
    .await;
    let response = client
        .get(format!("{base}/api/services/openai/v1/models"))
        .bearer_auth(issued["token"].as_str().expect("token"))
        .send()
        .await
        .expect("GET models");
    assert_eq!(response.status(), reqwest::StatusCode::OK);
    let catalog: serde_json::Value = response.json().await.expect("catalog JSON");
    assert!(
        catalog["data"]
            .as_array()
            .is_some_and(|data| data.iter().any(|model| model["id"] == MODEL)),
        "{catalog}"
    );
}

/// The same token against a fixed OpenAI-compatible upstream, which forwards
/// with the mount-neutral path and so must check the mount up front.
#[tokio::test]
async fn a_fixed_openai_compatible_upstream_serves_an_openai_chat_token() {
    let home = tempfile::tempdir().expect("home");
    let data = tempfile::tempdir().expect("data");
    let hits = Arc::new(AtomicUsize::new(0));
    let provider = upstream(Arc::clone(&hits)).await;
    let client = reqwest::Client::new();
    let (_router, base) = start(&client, || {
        let mut command = router(data.path(), home.path());
        command
            .env("UPSTREAM_PROVIDER", "openai-compatible")
            .env("OPENAI_COMPATIBLE_BASE_URL", &provider)
            .env("OPENAI_COMPATIBLE_MODEL", MODEL)
            .env("OPENAI_COMPATIBLE_API_KEY", "provider-key")
            .env("OPENAI_COMPATIBLE_SUPPORTED_CLIENTS", "openai-chat");
        command
    })
    .await;
    assert_server_application_reaches_the_provider(&client, &base, &hits).await;
}
