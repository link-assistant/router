use super::*;

fn enabled(name: &str) -> Option<String> {
    (name == RECORD_ENV).then(|| "true".to_string())
}

fn recorder(root: &Path, limits: Limits) -> Arc<Recorder> {
    Arc::new(Recorder::new(root.to_path_buf(), limits))
}

fn begin(recorder: &Arc<Recorder>) -> SessionRecord {
    let mut headers = HeaderMap::new();
    headers.insert(
        "authorization",
        "Bearer la_rc_abcdefghijklmnop".parse().unwrap(),
    );
    headers.insert("x-codex-session", "visible".parse().unwrap());
    recorder
        .prepare(
            Surface::RemoteControl,
            "/api/services/codex/backend-api/wham/remote/control/server?token=la_sk_secretsecret",
            &headers,
        )
        .begin()
        .expect("session starts")
}

fn text(value: &Value) -> tungstenite::Message {
    tungstenite::Message::Text(value.to_string().into())
}

#[test]
fn recording_is_disabled_unless_opted_in() {
    let data = tempfile::tempdir().unwrap();
    for value in [None, Some(""), Some("false"), Some("0"), Some("off")] {
        let lookup = |name: &str| {
            (name == RECORD_ENV)
                .then(|| value.map(str::to_string))
                .flatten()
        };
        assert!(
            Recorder::from_lookup(data.path(), lookup)
                .unwrap()
                .is_none()
        );
    }
    assert!(
        Recorder::from_lookup(data.path(), |name| {
            (name == RECORD_ENV).then(|| "maybe".to_string())
        })
        .is_err()
    );
    assert_eq!(fs::read_dir(data.path()).unwrap().count(), 0);
}

#[test]
fn configuration_defaults_to_the_data_directory_and_reads_limits() {
    let data = tempfile::tempdir().unwrap();
    let recorder = Recorder::from_lookup(data.path(), enabled)
        .unwrap()
        .unwrap();
    assert_eq!(recorder.root(), data.path().join(DEFAULT_DIR));
    assert_eq!(recorder.limits(), Limits::default());
    // Enabling alone creates nothing; the directory appears with a session.
    assert!(!recorder.root().exists());

    let recorder = Recorder::from_lookup(data.path(), |name| match name {
        RECORD_ENV => Some("on".into()),
        DIR_ENV => Some("audit".into()),
        MAX_MESSAGE_ENV => Some("10".into()),
        MAX_SESSION_ENV => Some("2000".into()),
        MAX_TOTAL_ENV => Some("3000".into()),
        _ => None,
    })
    .unwrap()
    .unwrap();
    assert_eq!(recorder.root(), data.path().join("audit"));
    assert_eq!(
        recorder.limits(),
        Limits {
            max_message_bytes: 10,
            max_session_bytes: 2000,
            max_total_bytes: 3000,
        }
    );
    assert!(
        Recorder::from_lookup(data.path(), |name| match name {
            RECORD_ENV => Some("1".into()),
            MAX_TOTAL_ENV => Some("lots".into()),
            _ => None,
        })
        .is_err()
    );
}

#[test]
fn disconnect_before_the_final_frame_records_an_incomplete_session() {
    let data = tempfile::tempdir().unwrap();
    let recorder = recorder(data.path(), Limits::default());
    let mut session = begin(&recorder);
    let file = session.file().to_path_buf();
    session.client(&text(&json!({
        "type": "response.create",
        "model": "gpt-5.5-codex",
        "input": "synthetic prompt",
        "api_key": "sk-ant-should-not-persist",
        "metadata": {"user": "hidden"},
    })));
    session.client(&tungstenite::Message::Binary(vec![1, 2, 3].into()));
    session.client(&tungstenite::Message::Ping(b"ping-secret".to_vec().into()));
    session.upstream(&text(&json!({"type": "response.created"})));
    session.upstream(&text(&json!({
        "type": "response.output_text.delta",
        "delta": "synthetic generated content",
    })));
    session.upstream(&tungstenite::Message::Text(
        "plain Bearer la_sk_abcdefghijklmnop".into(),
    ));
    session.end("upstream_disconnected");
    drop(session);

    let lines = read(&file);
    assert_eq!(lines.len(), 8, "{lines:#?}");
    let head = &lines[0];
    assert_eq!(head["phase"], "session");
    assert_eq!(head["surface"], "codex_remote_control");
    assert_eq!(head["router_version"], env!("CARGO_PKG_VERSION"));
    let authorization = head["headers"]["authorization"].as_str().unwrap();
    assert!(
        !authorization.contains("abcdefghijklmnop"),
        "{authorization}"
    );
    assert_eq!(head["headers"]["x-codex-session"], "visible");
    assert!(!head["path"].as_str().unwrap().contains("secretsecret"));

    let create = &lines[1];
    assert_eq!(create["direction"], "client_to_upstream");
    assert_eq!(create["event_type"], "response.create");
    assert_eq!(create["content"]["input"], "synthetic prompt");
    assert_eq!(create["content"]["metadata"], "[REDACTED]");
    assert!(
        !create["content"]["api_key"]
            .as_str()
            .unwrap()
            .contains("should-not")
    );
    assert_eq!(lines[2]["kind"], "binary");
    assert_eq!(lines[2]["content"]["base64"], "AQID");
    assert_eq!(lines[3]["kind"], "ping");
    assert_eq!(lines[3]["bytes"], 11);
    assert!(lines[3].get("content").is_none());
    assert_eq!(lines[5]["direction"], "upstream_to_client");
    assert_eq!(lines[5]["content"]["delta"], "synthetic generated content");
    let plain = lines[6]["content"].as_str().unwrap();
    assert!(!plain.contains("abcdefghijklmnop"), "{plain}");

    let end = &lines[7];
    assert_eq!(end["phase"], "end");
    assert_eq!(end["outcome"], "incomplete");
    assert_eq!(end["reason"], "upstream_disconnected");
    assert_eq!(end["pending_responses"], 1);
    assert_eq!(end["client_to_upstream"]["messages"], 3);
    assert_eq!(end["upstream_to_client"]["messages"], 3);
    let raw = fs::read_to_string(&file).unwrap();
    for secret in [
        "should-not-persist",
        "ping-secret",
        "abcdefghijklmnop",
        "secretsecret",
        "hidden",
    ] {
        assert!(!raw.contains(secret), "credential fixture persisted");
    }
}

#[test]
fn closed_session_with_settled_responses_is_complete() {
    let data = tempfile::tempdir().unwrap();
    let recorder = recorder(data.path(), Limits::default());
    let mut session = begin(&recorder);
    let file = session.file().to_path_buf();
    session.client(&text(&json!({"type": "response.create"})));
    session.upstream(&text(&json!({"type": "response.completed"})));
    session.client(&tungstenite::Message::Close(Some(
        tungstenite::protocol::CloseFrame {
            code: tungstenite::protocol::frame::coding::CloseCode::Normal,
            reason: "close-reason-secret".into(),
        },
    )));
    drop(session);
    let lines = read(&file);
    let close = &lines[3];
    assert_eq!(close["kind"], "close");
    assert_eq!(close["close_code"], 1000);
    let end = lines.last().unwrap();
    assert_eq!(end["outcome"], "complete");
    assert_eq!(end["reason"], "client_closed");
    assert_eq!(end["pending_responses"], 0);
    assert!(
        !fs::read_to_string(&file)
            .unwrap()
            .contains("close-reason-secret")
    );
}

#[test]
fn oversized_frames_are_truncated_after_redaction_and_sessions_are_bounded() {
    let data = tempfile::tempdir().unwrap();
    let recorder = recorder(
        data.path(),
        Limits {
            max_message_bytes: 24,
            max_session_bytes: 2000,
            max_total_bytes: 1024 * 1024,
        },
    );
    let mut session = begin(&recorder);
    let file = session.file().to_path_buf();
    session.upstream(&text(&json!({"delta": "é".repeat(100)})));
    session.client(&tungstenite::Message::Binary(vec![7; 100].into()));
    for _ in 0..50 {
        session.upstream(&text(&json!({"delta": "x"})));
    }
    drop(session);
    let lines = read(&file);
    let truncated = &lines[1];
    assert_eq!(truncated["truncated"], true);
    assert!(truncated["content"].as_str().unwrap().len() <= 24);
    assert!(truncated["bytes"].as_u64().unwrap() > 200);
    assert_eq!(lines[2]["truncated"], true);
    let end = lines.last().unwrap();
    assert_eq!(end["phase"], "end");
    assert!(end["omitted_messages"].as_u64().unwrap() > 0);
    assert_eq!(end["truncated_messages"], 2);
    assert_eq!(end["upstream_to_client"]["messages"], 51);
    let size = fs::metadata(&file).unwrap().len();
    assert!(size <= 2000 + 1024, "{size}");
}

#[test]
fn total_budget_stops_new_sessions() {
    let data = tempfile::tempdir().unwrap();
    let limits = Limits {
        max_total_bytes: 1200,
        ..Limits::default()
    };
    let first = recorder(data.path(), limits);
    drop(begin(&first));
    // A restarted router counts what is already on disk.
    let restarted = recorder(data.path(), limits);
    assert!(restarted.used.load(Ordering::SeqCst) > 0);
    let headers = HeaderMap::new();
    let mut started = 0;
    while restarted
        .prepare(Surface::ResponsesWebSocket, "/v1/responses", &headers)
        .begin()
        .is_some()
    {
        started += 1;
        assert!(started < 10, "total budget never applied");
    }
    assert!(existing_bytes(data.path()) <= 1200 + 1024 * (started + 1));
}

#[cfg(unix)]
#[test]
fn recordings_are_owner_only() {
    use std::os::unix::fs::PermissionsExt as _;
    let data = tempfile::tempdir().unwrap();
    let root = data.path().join(DEFAULT_DIR);
    let recorder = recorder(&root, Limits::default());
    let session = begin(&recorder);
    let file = session.file().to_path_buf();
    drop(session);
    assert_eq!(
        fs::metadata(&root).unwrap().permissions().mode() & 0o777,
        0o700
    );
    assert_eq!(
        fs::metadata(&file).unwrap().permissions().mode() & 0o777,
        0o600
    );
}

#[test]
fn native_paths_are_classified() {
    assert_eq!(
        Surface::for_native_path("/api/services/codex/backend-api/wham/remote/control/server"),
        Surface::RemoteControl
    );
    assert_eq!(
        Surface::for_native_path("/api/services/openai/v1/realtime"),
        Surface::NativeWebSocket
    );
}

#[test]
fn failed_recording_writes_return_the_reserved_budget() {
    let data = tempfile::tempdir().unwrap();
    let root = data.path().join("blocked");
    fs::write(&root, b"regular file").unwrap();
    let recorder = recorder(&root, Limits::default());
    let pending = recorder.prepare(Surface::NativeWebSocket, "/ws", &HeaderMap::new());
    assert!(pending.begin().is_none());
    assert_eq!(recorder.used.load(Ordering::SeqCst), 0);
    assert_eq!(fs::read(&root).unwrap(), b"regular file");

    fs::remove_file(&root).unwrap();
    let mut session = begin(&recorder);
    let used = recorder.used.load(Ordering::SeqCst);
    // Replacing the destination with a directory fails even as root.
    fs::remove_file(session.file()).unwrap();
    fs::create_dir(session.file()).unwrap();
    session.client(&text(&json!({"type": "first"})));
    session.client(&text(&json!({"type": "second"})));
    assert!(session.failed);
    assert_eq!(session.omitted, 2);
    assert_eq!(read(session.file()), Vec::<Value>::new());
    drop(session);
    assert_eq!(recorder.used.load(Ordering::SeqCst), used);
}

#[test]
fn native_session_keeps_first_close_reason_and_omits_pong_payload() {
    let data = tempfile::tempdir().unwrap();
    let limits = Limits {
        max_message_bytes: 3,
        ..Limits::default()
    };
    let recorder = recorder(data.path(), limits);
    let announcement = recorder.announcement();
    assert!(announcement.contains(&data.path().display().to_string()));
    assert!(announcement.contains("3 bytes per message"));
    assert_eq!(text_content(None, "abé", limits), (json!("ab"), true));
    let mut session = recorder
        .prepare(Surface::NativeWebSocket, "/ws", &HeaderMap::new())
        .begin()
        .unwrap();
    let file = session.file().to_path_buf();
    session.upstream(&tungstenite::Message::Pong(b"opaque".to_vec().into()));
    session.upstream(&tungstenite::Message::Close(None));
    session.end("relay_ended");
    drop(session);
    let lines = read(&file);
    assert_eq!(lines[0]["surface"], "native_websocket");
    assert_eq!(lines[1]["kind"], "pong");
    assert!(!lines[1].to_string().contains("opaque"));
    assert_eq!(lines[3]["reason"], "upstream_closed");
    assert_eq!(lines[3]["outcome"], "complete");
}
