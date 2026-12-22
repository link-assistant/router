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
    assert_eq!(names, ["kilo", "naga-ac", "openrouter", "llm7", "aihorde"]);
    assert_eq!(list[2].key.as_deref(), Some("dedicated"));
    assert_eq!(list[4].key.as_deref(), Some("0000000000"));
    assert!(list[0].key.is_none());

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
