// Issue #873: durable, opt-in recording of a Remote Control WebSocket session
// relayed through the native service relay, against a local mock upstream
// that drops the connection before the final frame.

const RECORDED_PATH: &str = "/api/services/codex/backend-api/wham/remote/control/server";
const GENERATED: &str = "synthetic generated content 873";
const PROMPT: &str = "synthetic prompt 873";

/// Run one Remote Control session; returns the data directory.
async fn remote_control_session(record: bool) -> tempfile::TempDir {
    use axum::extract::WebSocketUpgrade;
    use axum::routing::get;
    use tokio_tungstenite::tungstenite::client::IntoClientRequest as _;

    let upstream = axum::Router::new().route(
        "/remote",
        get(|upgrade: WebSocketUpgrade| async move {
            upgrade.on_upgrade(|mut socket| async move {
                // Wait for both client frames, then stream part of a
                // response and vanish without a close frame or the final
                // `response.completed` event.
                for _ in 0..2 {
                    if !matches!(socket.recv().await, Some(Ok(_))) {
                        return;
                    }
                }
                for message in [
                    Message::Text(r#"{"type":"response.created","response":{"id":"resp_873"}}"#.into()),
                    Message::Text(
                        serde_json::json!({"type": "response.output_text.delta", "delta": GENERATED})
                            .to_string()
                            .into(),
                    ),
                    Message::Binary(vec![8, 7, 3].into()),
                ] {
                    if socket.send(message).await.is_err() {
                        return;
                    }
                }
                drop(socket);
            })
        }),
    );
    let upstream_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let upstream_url = format!("http://{}/remote", upstream_listener.local_addr().unwrap());
    let upstream_server =
        tokio::spawn(async move { axum::serve(upstream_listener, upstream).await.unwrap() });

    let data = tempfile::tempdir().unwrap();
    let state = AppState::for_tests(data.path());
    if record {
        let recorder = crate::websocket_record::Recorder::from_lookup(data.path(), |name| {
            (name == crate::websocket_record::RECORD_ENV).then(|| "true".to_string())
        })
        .unwrap()
        .unwrap();
        state
            .request_log
            .install_websocket_recorder(Arc::new(recorder));
        assert!(state.request_log.websocket_recorder().is_some());
    }
    let router_state = state.clone();
    let router = axum::Router::new().route(
        RECORDED_PATH,
        get(move |request: Request| {
            let state = router_state.clone();
            let url = upstream_url.clone();
            async move {
                let headers =
                    crate::proxy::native_request_headers(request.headers(), "upstream-secret-873");
                upgrade_websocket(
                    state.clone(),
                    request,
                    Target {
                        client: state.client.clone(),
                        url,
                        headers,
                    },
                    None,
                )
                .await
            }
        }),
    );
    let router_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let router_address = router_listener.local_addr().unwrap();
    let router_server =
        tokio::spawn(async move { axum::serve(router_listener, router).await.unwrap() });

    let mut request = format!("ws://{router_address}{RECORDED_PATH}")
        .into_client_request()
        .unwrap();
    request.headers_mut().insert(
        "authorization",
        "Bearer la_rc_continuation_secret_873".parse().unwrap(),
    );
    let (mut socket, _) = tokio_tungstenite::connect_async(request).await.unwrap();
    socket
        .send(tungstenite::Message::Text(
            serde_json::json!({
                "type": "response.create",
                "input": PROMPT,
                "access_token": "client-access-token-873",
            })
            .to_string()
            .into(),
        ))
        .await
        .unwrap();
    socket
        .send(tungstenite::Message::Binary(vec![1, 2, 3].into()))
        .await
        .unwrap();
    let mut received = Vec::new();
    while let Ok(Some(Ok(message))) =
        tokio::time::timeout(std::time::Duration::from_secs(10), socket.next()).await
    {
        let closes = matches!(message, tungstenite::Message::Close(_));
        received.push(message);
        if closes {
            break;
        }
    }
    assert!(
        received.iter().any(|message| matches!(message, tungstenite::Message::Text(text) if text.contains(GENERATED))),
        "{received:?}"
    );
    assert!(matches!(
        received.last(),
        Some(tungstenite::Message::Close(Some(frame))) if u16::from(frame.code) == 1011
    ));
    // The session task writes its end line as it finishes; give it a moment.
    for _ in 0..100 {
        if !record || recording_ended(data.path()) {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    router_server.abort();
    upstream_server.abort();
    data
}

fn recordings(data: &std::path::Path) -> Vec<std::path::PathBuf> {
    std::fs::read_dir(data.join(crate::websocket_record::DEFAULT_DIR))
        .map_or_default(|entries| {
            entries
                .filter_map(Result::ok)
                .map(|entry| entry.path())
                .collect()
        })
}

fn recording_ended(data: &std::path::Path) -> bool {
    recordings(data).iter().any(|file| {
        crate::websocket_record::read(file)
            .last()
            .is_some_and(|line| line["phase"] == "end")
    })
}

fn files_containing(root: &std::path::Path, needle: &str) -> Vec<std::path::PathBuf> {
    let mut found = Vec::new();
    let mut pending = vec![root.to_path_buf()];
    while let Some(directory) = pending.pop() {
        for entry in std::fs::read_dir(directory).into_iter().flatten().flatten() {
            let path = entry.path();
            if path.is_dir() {
                pending.push(path);
            } else if std::fs::read(&path).is_ok_and(|bytes| {
                bytes
                    .windows(needle.len())
                    .any(|window| window == needle.as_bytes())
            }) {
                found.push(path);
            }
        }
    }
    found
}

#[tokio::test]
async fn opted_in_remote_control_session_is_recorded_through_an_interrupted_stream() {
    let data = remote_control_session(true).await;
    let files = recordings(data.path());
    assert_eq!(files.len(), 1, "{files:?}");
    let lines = crate::websocket_record::read(&files[0]);
    let head = &lines[0];
    assert_eq!(head["phase"], "session");
    assert_eq!(head["surface"], "codex_remote_control");
    assert_eq!(head["path"], RECORDED_PATH);
    let messages = lines
        .iter()
        .filter(|line| line["phase"] == "message")
        .collect::<Vec<_>>();
    let client = messages
        .iter()
        .filter(|line| line["direction"] == "client_to_upstream")
        .collect::<Vec<_>>();
    let upstream = messages
        .iter()
        .filter(|line| line["direction"] == "upstream_to_client")
        .collect::<Vec<_>>();
    assert_eq!(client.len(), 2, "{lines:#?}");
    assert_eq!(client[0]["content"]["input"], PROMPT);
    assert_eq!(client[1]["kind"], "binary");
    assert_eq!(client[1]["content"]["base64"], "AQID");
    assert_eq!(upstream.len(), 3, "{lines:#?}");
    assert_eq!(upstream[1]["content"]["delta"], GENERATED);
    assert_eq!(upstream[2]["kind"], "binary");
    let end = lines.last().unwrap();
    assert_eq!(end["phase"], "end");
    assert_eq!(end["outcome"], "incomplete");
    assert_eq!(end["reason"], "upstream_disconnected");
    assert_eq!(end["pending_responses"], 1);
    for secret in [
        "continuation_secret_873",
        "client-access-token-873",
        "upstream-secret-873",
    ] {
        assert!(
            files_containing(data.path(), secret).is_empty(),
            "credential fixture persisted"
        );
    }
}

#[tokio::test]
async fn remote_control_session_leaves_no_recording_when_disabled() {
    let data = remote_control_session(false).await;
    assert!(
        !data
            .path()
            .join(crate::websocket_record::DEFAULT_DIR)
            .exists()
    );
    let empty = Vec::<std::path::PathBuf>::new();
    assert_eq!(files_containing(data.path(), GENERATED), empty);
    assert_eq!(files_containing(data.path(), PROMPT), empty);
}
