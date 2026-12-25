//! Exercise the full discovery loop with fixture origins, including failures.
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};

use super::super::tests::fixture;
use super::*;
use crate::operation_context::OperationContext;

#[tokio::test]
async fn catalogs_require_free_prices_and_an_answer_from_the_selected_origin() {
    let home = tempfile::tempdir().unwrap();
    let mut context = OperationContext::isolated(home.path());
    context.environment.clear();
    context.set_env("HOME", home.path());
    context.set_env("ROUTER_FREE_OPENROUTER_KEY", " dedicated ");
    context.set_env("ROUTER_FREE_ANYAPI_KEY", " ");
    context.set_env("OPENROUTER_API_KEY", "paid");
    let mut list = context.scope(|| providers(true));
    let names = list.iter().map(|p| p.name).collect::<Vec<_>>();
    assert_eq!(
        names,
        [
            "kilo",
            "kilocode",
            "naga-ac",
            "openrouter",
            "llm7",
            "aihorde"
        ]
    );
    assert_eq!(list[1].key.as_deref(), Some("anonymous"));
    assert_eq!(list[3].key.as_deref(), Some("dedicated"));
    assert_eq!(list[5].key.as_deref(), Some("0000000000"));
    assert!(!list[1].free_price(&json!({"id":"unsafe"})));
    assert!(list[1].free_price(&json!({
        "id":"marked","isFree":true,"pricing":{"prompt":0,"completion":"0"}
    })));
    assert!(list[0].key.is_none());
    context.set_env("ROUTER_FREE_MIXLAYER_KEY", "dedicated");
    let mixlayer = context
        .scope(|| providers(false))
        .into_iter()
        .find(|p| p.name == "mixlayer")
        .unwrap();
    assert_eq!(mixlayer.base, "https://mixlayer.ai/v1");
    assert!(mixlayer.eligible("example-free"));
    assert!(!mixlayer.eligible("example"));

    let app = Router::new()
        .route("/kilo/models", get(|| async { StatusCode::NOT_FOUND }))
        .route(
            "/naga-ac/models",
            get(|| async { Json(json!({"data":[{"id":"test:free"}]})) }),
        )
        .route(
            "/naga-ac/chat/completions",
            post(|| async { Json(json!({"choices":[]})) }),
        )
        .route(
            "/openrouter/models",
            get(|| async {
                Json(json!({"data":[
                    {"id":"paid:free","pricing":{"prompt":"0.001"}},
                    {"id":"no:free","isFree":false}
                ]}))
            }),
        )
        .route(
            "/llm7/models",
            get(|| async {
                Json(json!({"data":[
                    {"id":"unknown"},
                    {"id":"basic","pricing":{"prompt":0,"completion":"0.00"}}
                ]}))
            }),
        )
        .route(
            "/llm7/chat/completions",
            post(|| async { StatusCode::TOO_MANY_REQUESTS }),
        )
        .route(
            "/aihorde/models",
            get(|| async { Json(json!({"data":[{"id":"volunteer"}]})) }),
        )
        .route("/aihorde/chat/completions", post(horde));
    let (base, task) = fixture(app).await;
    for provider in &mut list {
        provider.base = format!("{base}/{}", provider.name);
    }
    let client = transport().unwrap();
    let routes = context
        .scope_async(discover_from(&client, list))
        .await
        .unwrap();
    assert_eq!(routes.len(), 1);
    assert_eq!(routes[0].id, "aihorde-free");
    assert_eq!(routes[0].model, "volunteer");
    let response = client
        .get(format!("{base}/aihorde/models"))
        .send()
        .await
        .unwrap();
    assert!(read_json(response, 1).await.is_err());
    task.abort();
    let _ = task.await;
}

async fn horde(headers: HeaderMap, Json(body): Json<Value>) -> Json<Value> {
    assert_eq!(headers["authorization"], "Bearer 0000000000");
    assert_eq!(body["max_tokens"], 16);
    assert!(body.get("stream").is_none());
    Json(json!({"choices":[{"message":{"role":"assistant","content":"Hi"}}]}))
}

#[tokio::test]
async fn each_free_model_is_checked_once_and_quota_preserves_earlier_successes() {
    let calls = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
    let recorded = calls.clone();
    let app = Router::new()
        .route(
            "/models",
            get(|| async {
                Json(json!({"data":[
                    {"id":"x/y:free"},{"id":"failed:free"},{"id":"x-y:free"},
                    {"id":"x/y:free"},{"id":"kilo-auto/free"},{"id":"paid:free"},
                    {"id":"paid:free","pricing":{"request":"1"}},
                    {"id":"limited:free"},{"id":"after:free"}
                ]}))
            }),
        )
        .route(
            "/chat/completions",
            post(move |Json(body): Json<Value>| async move {
                let model = body["model"].as_str().unwrap();
                recorded.lock().unwrap().push(model.to_owned());
                let status = match model {
                    "failed:free" => StatusCode::NOT_FOUND,
                    "limited:free" => StatusCode::TOO_MANY_REQUESTS,
                    _ => StatusCode::OK,
                };
                (status, super::super::tests::answer())
            }),
        );
    let (base, task) = fixture(app).await;
    let home = tempfile::tempdir().unwrap();
    let context = OperationContext::isolated(home.path());
    let client = transport().unwrap();
    for _ in 0..2 {
        let provider = Provider {
            name: "kilo",
            base: base.clone(),
            key: None,
        };
        let routes = context
            .scope_async(discover_from(&client, vec![provider]))
            .await
            .unwrap();
        assert_eq!(routes.len(), 3);
        assert_eq!(routes[0].id, "kilo-free");
        assert_eq!(routes[0].model, "kilo-auto/free");
        assert_eq!(routes[1].model, "x/y:free");
        assert_eq!(routes[2].model, "x-y:free");
        assert!(routes[1].id.starts_with("kilo-free-x-y-"));
        assert_ne!(routes[1].id, routes[2].id);
    }
    assert_eq!(
        *calls.lock().unwrap(),
        [
            "kilo-auto/free",
            "x/y:free",
            "failed:free",
            "x-y:free",
            "limited:free"
        ]
    );
    task.abort();
    let _ = task.await;
}
