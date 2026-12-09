//! Opt-in durable audit recording of relayed WebSocket sessions (issue #873).
//!
//! `CONVERSATION_RECORD` (issue #566) covers HTTP exchanges only. Remote Codex
//! sessions — the Responses WebSocket transport and the Remote Control relay
//! added in v1.31.3 — never reach that layer, so a deployment without a shared
//! filesystem had no durable record of what a remote session said or
//! generated. This recorder fills that gap and is **off unless
//! `WEBSOCKET_RECORD` is set**: with it unset nothing is opened, created or
//! written.
//!
//! # Storage
//!
//! One links-notation file per WebSocket session under
//! `WEBSOCKET_RECORD_DIR` (default `<DATA_DIR>/websocket-records`, so the
//! configured persistent volume). Directories are `0700` and files `0600`.
//! Lines are appended while the session runs, so a router that exits
//! mid-stream leaves every frame it relayed before exiting readable:
//!
//! * `session` — surface, redacted path and handshake headers, router version
//!   and the limits in force;
//! * `message` — one per relayed frame, in order, with its direction
//!   (`client_to_upstream` / `upstream_to_client`), kind, size and redacted
//!   content;
//! * `end` — outcome (`complete` / `incomplete`), why the session ended and
//!   per-direction counters.
//!
//! # What is recorded
//!
//! Frames are captured at the upstream boundary: client frames as forwarded
//! upstream (after sensitive-data protection has replaced protected values),
//! upstream frames as received (before those values are restored for the
//! client). A recording therefore never holds a value the sensitive-data
//! policy kept away from the provider.
//!
//! # Redaction
//!
//! * text frames go through the request log's JSON redaction: secret-named
//!   fields, bearer/Router/Codex/admin/continuation tokens and JWTs are masked,
//!   `metadata` and safety identifiers are replaced;
//! * handshake headers go through [`crate::request_log::redacted_headers`] and
//!   the path through the request log's query redaction;
//! * control frames (ping, pong, close) are metadata only: their kind, size
//!   and close code. Their payloads and close reasons are never stored.
//!
//! # Limits
//!
//! * `WEBSOCKET_RECORD_MAX_MESSAGE_BYTES` (default 1 MiB): content beyond it is
//!   cut at a character boundary and marked `truncated`, the original size
//!   kept in `bytes`;
//! * `WEBSOCKET_RECORD_MAX_SESSION_BYTES` (default 32 MiB): once a session
//!   file would exceed it, further frames are counted in the `end` line as
//!   `omitted_messages` instead of being written;
//! * `WEBSOCKET_RECORD_MAX_TOTAL_BYTES` (default 1 GiB): once the directory
//!   would exceed it, new sessions are not started and running sessions stop
//!   writing frames. The small `end` line of a session already on disk is
//!   still written so that every recording states how it ended.
//!
//! # Incomplete streams
//!
//! A session's outcome is `complete` only when a close frame was relayed and
//! every `response.create` sent upstream reached a terminal event
//! (`response.completed`, `response.done`, `response.failed`,
//! `response.incomplete`, `response.cancelled` or `error`). A disconnect before
//! the final frame records `incomplete`, the frames relayed so far, the
//! number of responses still open and the reason. The `end` line is written
//! from `Drop`, so it is present however the relay loop exits.

use std::collections::BTreeMap;
use std::fs;
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Instant;

use axum::http::HeaderMap;
use base64::Engine as _;
use serde_json::{Value, json};
use tokio_tungstenite::tungstenite;

/// Enables recording when set to `1`, `true`, `yes` or `on`.
pub const RECORD_ENV: &str = "WEBSOCKET_RECORD";
/// Overrides the recording directory; relative paths resolve under `DATA_DIR`.
pub const DIR_ENV: &str = "WEBSOCKET_RECORD_DIR";
/// Largest stored content of one frame, in bytes.
pub const MAX_MESSAGE_ENV: &str = "WEBSOCKET_RECORD_MAX_MESSAGE_BYTES";
/// Largest recording of one session, in bytes.
pub const MAX_SESSION_ENV: &str = "WEBSOCKET_RECORD_MAX_SESSION_BYTES";
/// Largest total size of the recording directory, in bytes.
pub const MAX_TOTAL_ENV: &str = "WEBSOCKET_RECORD_MAX_TOTAL_BYTES";
/// Directory under `DATA_DIR` used when [`DIR_ENV`] is unset.
pub const DEFAULT_DIR: &str = "websocket-records";
/// File extension of one session recording.
pub const EXTENSION: &str = "lino";

/// Upstream events that settle an open `response.create`.
const TERMINAL_EVENTS: &[&str] = &[
    "response.completed",
    "response.done",
    "response.failed",
    "response.incomplete",
    "response.cancelled",
    "error",
];

/// Size limits applied while recording.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Limits {
    /// Largest stored content of one frame.
    pub max_message_bytes: usize,
    /// Largest recording of one session.
    pub max_session_bytes: u64,
    /// Largest total size of the recording directory.
    pub max_total_bytes: u64,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            max_message_bytes: 1024 * 1024,
            max_session_bytes: 32 * 1024 * 1024,
            max_total_bytes: 1024 * 1024 * 1024,
        }
    }
}

/// Which relay a session went through.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Surface {
    /// `/api/services/codex/backend-api/wham/remote/control/...`.
    RemoteControl,
    /// The Responses WebSocket transport (`/v1/responses`).
    ResponsesWebSocket,
    /// Any other native service WebSocket (Realtime, ...).
    NativeWebSocket,
}

impl Surface {
    /// Classify a native relay path.
    #[must_use]
    pub fn for_native_path(path: &str) -> Self {
        if path.contains("/wham/remote/control/") || path.ends_with("/wham/remote/control") {
            Self::RemoteControl
        } else {
            Self::NativeWebSocket
        }
    }

    /// Stable name written to the `session` line.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::RemoteControl => "codex_remote_control",
            Self::ResponsesWebSocket => "responses_websocket",
            Self::NativeWebSocket => "native_websocket",
        }
    }
}

/// Direction of one relayed frame.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Direction {
    /// Sent by the client and forwarded upstream.
    ClientToUpstream,
    /// Received from upstream and forwarded to the client.
    UpstreamToClient,
}

impl Direction {
    const fn as_str(self) -> &'static str {
        match self {
            Self::ClientToUpstream => "client_to_upstream",
            Self::UpstreamToClient => "upstream_to_client",
        }
    }
}

/// Process-wide recorder, installed at startup when recording is enabled.
#[derive(Debug)]
pub struct Recorder {
    root: PathBuf,
    limits: Limits,
    used: AtomicU64,
}

impl Recorder {
    /// Recorder writing under `root`; `root` is created on the first session.
    #[must_use]
    pub fn new(root: PathBuf, limits: Limits) -> Self {
        let used = existing_bytes(&root);
        Self {
            root,
            limits,
            used: AtomicU64::new(used),
        }
    }

    /// Read the process environment. `None` means recording is disabled.
    ///
    /// # Errors
    ///
    /// Returns a message naming the variable when a limit is not a number.
    pub fn from_env(data_dir: &Path) -> Result<Option<Self>, String> {
        Self::from_lookup(data_dir, |name| std::env::var(name).ok())
    }

    /// Read configuration through `lookup`. `None` means recording is disabled.
    ///
    /// # Errors
    ///
    /// Returns a message naming the variable when a value is not understood.
    pub fn from_lookup(
        data_dir: &Path,
        lookup: impl Fn(&str) -> Option<String>,
    ) -> Result<Option<Self>, String> {
        let enabled = lookup(RECORD_ENV).unwrap_or_default();
        match enabled.trim().to_ascii_lowercase().as_str() {
            "" | "0" | "false" | "no" | "off" => return Ok(None),
            "1" | "true" | "yes" | "on" => {}
            other => {
                return Err(format!("{RECORD_ENV} must be true or false, not {other:?}"));
            }
        }
        let defaults = Limits::default();
        let number = |name: &str, default: u64| -> Result<u64, String> {
            lookup(name)
                .filter(|value| !value.trim().is_empty())
                .map_or(Ok(default), |value| {
                    value
                        .trim()
                        .parse::<u64>()
                        .ok()
                        .filter(|value| *value > 0)
                        .ok_or_else(|| format!("{name} must be a positive number of bytes"))
                })
        };
        let limits = Limits {
            max_message_bytes: usize::try_from(number(
                MAX_MESSAGE_ENV,
                defaults.max_message_bytes as u64,
            )?)
            .unwrap_or(usize::MAX),
            max_session_bytes: number(MAX_SESSION_ENV, defaults.max_session_bytes)?,
            max_total_bytes: number(MAX_TOTAL_ENV, defaults.max_total_bytes)?,
        };
        let root = lookup(DIR_ENV)
            .filter(|value| !value.trim().is_empty())
            .map_or_else(
                || data_dir.join(DEFAULT_DIR),
                |value| data_dir.join(value.trim()),
            );
        Ok(Some(Self::new(root, limits)))
    }

    /// Directory holding the session recordings.
    #[must_use]
    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Limits in force.
    #[must_use]
    pub const fn limits(&self) -> Limits {
        self.limits
    }

    /// Startup line stating that sessions are being recorded and where.
    #[must_use]
    pub fn announcement(&self) -> String {
        format!(
            "Recording remote Codex WebSocket sessions to {} ({RECORD_ENV}; up to {} bytes per message, {} per session, {} in total)",
            self.root.display(),
            self.limits.max_message_bytes,
            self.limits.max_session_bytes,
            self.limits.max_total_bytes,
        )
    }

    /// Capture what a session's `session` line needs before the upgrade.
    #[must_use]
    pub fn prepare(self: &Arc<Self>, surface: Surface, uri: &str, headers: &HeaderMap) -> Pending {
        Pending {
            recorder: Arc::clone(self),
            surface,
            path: crate::request_log::redacted_path(uri),
            headers: crate::request_log::redacted_headers(headers),
        }
    }

    /// Reserve `bytes` of the total budget.
    fn reserve(&self, bytes: u64, force: bool) -> bool {
        let limit = self.limits.max_total_bytes;
        self.used
            .fetch_update(Ordering::SeqCst, Ordering::SeqCst, |used| {
                let next = used.saturating_add(bytes);
                (force || next <= limit).then_some(next)
            })
            .is_ok()
    }

    fn release(&self, bytes: u64) {
        let _ = self
            .used
            .fetch_update(Ordering::SeqCst, Ordering::SeqCst, |used| {
                Some(used.saturating_sub(bytes))
            });
    }
}

/// Bytes already held by session recordings in `root`.
fn existing_bytes(root: &Path) -> u64 {
    fs::read_dir(root).map_or(0, |entries| {
        entries
            .filter_map(Result::ok)
            .filter(|entry| entry.path().extension().is_some_and(|ext| ext == EXTENSION))
            .filter_map(|entry| entry.metadata().ok())
            .filter(fs::Metadata::is_file)
            .map(|metadata| metadata.len())
            .sum()
    })
}

/// A session that has been accepted but not yet relayed anything.
#[derive(Debug)]
pub struct Pending {
    recorder: Arc<Recorder>,
    surface: Surface,
    path: String,
    headers: BTreeMap<String, String>,
}

impl Pending {
    /// Open the session file and write its `session` line.
    ///
    /// Returns `None` when the file cannot be created or the total budget is
    /// exhausted; the relay continues unrecorded rather than failing.
    #[must_use]
    pub fn begin(self) -> Option<SessionRecord> {
        let id = format!(
            "{}-{}",
            chrono::Utc::now().format("%Y%m%dT%H%M%S%.6fZ"),
            uuid::Uuid::new_v4().simple()
        );
        let file = self.recorder.root.join(format!("{id}.{EXTENSION}"));
        let line = encode(&json!({
            "phase": "session",
            "session_id": id,
            "surface": self.surface.as_str(),
            "path": self.path,
            "headers": self.headers,
            "router_version": env!("CARGO_PKG_VERSION"),
            "started_at": chrono::Utc::now().to_rfc3339(),
            "limits": {
                "max_message_bytes": self.recorder.limits.max_message_bytes,
                "max_session_bytes": self.recorder.limits.max_session_bytes,
                "max_total_bytes": self.recorder.limits.max_total_bytes,
            },
        }))?;
        let bytes = line.len() as u64;
        if bytes > self.recorder.limits.max_session_bytes || !self.recorder.reserve(bytes, false) {
            tracing::warn!("WebSocket recording skipped: storage limit reached");
            return None;
        }
        if let Err(error) =
            crate::request_log::owner_only::ensure_owner_only_dir(&self.recorder.root)
                .and_then(|()| append(&file, &line))
        {
            self.recorder.release(bytes);
            tracing::warn!("WebSocket recording could not be started: {error}");
            return None;
        }
        Some(SessionRecord {
            recorder: self.recorder,
            file,
            started: Instant::now(),
            written: bytes,
            seq: 0,
            pending_responses: 0,
            client: Counter::default(),
            upstream: Counter::default(),
            omitted: 0,
            truncated: 0,
            client_closed: false,
            upstream_closed: false,
            reason: None,
            failed: false,
        })
    }
}

#[derive(Debug, Default)]
struct Counter {
    messages: u64,
    bytes: u64,
}

/// One session being recorded. The `end` line is written when it drops.
#[derive(Debug)]
pub struct SessionRecord {
    recorder: Arc<Recorder>,
    file: PathBuf,
    started: Instant,
    written: u64,
    seq: u64,
    pending_responses: u64,
    client: Counter,
    upstream: Counter,
    omitted: u64,
    truncated: u64,
    client_closed: bool,
    upstream_closed: bool,
    reason: Option<&'static str>,
    failed: bool,
}

impl SessionRecord {
    /// Path of this session's recording.
    #[must_use]
    pub fn file(&self) -> &Path {
        &self.file
    }

    /// Record a frame forwarded from the client to upstream.
    pub fn client(&mut self, message: &tungstenite::Message) {
        self.record(Direction::ClientToUpstream, message);
    }

    /// Record a frame received from upstream for the client.
    pub fn upstream(&mut self, message: &tungstenite::Message) {
        self.record(Direction::UpstreamToClient, message);
    }

    /// State why the session is ending; the first reason given is kept.
    pub const fn end(&mut self, reason: &'static str) {
        if self.reason.is_none() {
            self.reason = Some(reason);
        }
    }

    fn record(&mut self, direction: Direction, message: &tungstenite::Message) {
        let (kind, bytes) = match message {
            tungstenite::Message::Text(text) => ("text", text.len()),
            tungstenite::Message::Binary(bytes) => ("binary", bytes.len()),
            tungstenite::Message::Ping(bytes) => ("ping", bytes.len()),
            tungstenite::Message::Pong(bytes) => ("pong", bytes.len()),
            tungstenite::Message::Close(_) => ("close", 0),
            tungstenite::Message::Frame(frame) => ("frame", frame.len()),
        };
        let counter = match direction {
            Direction::ClientToUpstream => &mut self.client,
            Direction::UpstreamToClient => &mut self.upstream,
        };
        counter.messages += 1;
        counter.bytes += bytes as u64;
        self.seq += 1;
        let mut line = json!({
            "phase": "message",
            "seq": self.seq,
            "elapsed_ms": elapsed_ms(self.started),
            "direction": direction.as_str(),
            "kind": kind,
            "bytes": bytes,
        });
        match message {
            tungstenite::Message::Text(text) => {
                let event = serde_json::from_str::<Value>(text.as_str()).ok();
                let event_type = event
                    .as_ref()
                    .and_then(|event| event.get("type"))
                    .and_then(Value::as_str)
                    .map(str::to_string);
                self.observe(direction, event_type.as_deref());
                if let Some(event_type) = event_type {
                    line["event_type"] = Value::String(event_type);
                }
                let (content, truncated) = text_content(event, text.as_str(), self.recorder.limits);
                line["content"] = content;
                if truncated {
                    line["truncated"] = Value::Bool(true);
                    self.truncated += 1;
                }
            }
            tungstenite::Message::Binary(bytes) => {
                let limit = self.recorder.limits.max_message_bytes.min(bytes.len());
                line["content"] = json!({
                    "base64": base64::engine::general_purpose::STANDARD.encode(&bytes[..limit]),
                });
                if limit < bytes.len() {
                    line["truncated"] = Value::Bool(true);
                    self.truncated += 1;
                }
            }
            tungstenite::Message::Close(frame) => {
                match direction {
                    Direction::ClientToUpstream => self.client_closed = true,
                    Direction::UpstreamToClient => self.upstream_closed = true,
                }
                self.end(match direction {
                    Direction::ClientToUpstream => "client_closed",
                    Direction::UpstreamToClient => "upstream_closed",
                });
                if let Some(frame) = frame {
                    line["close_code"] = json!(u16::from(frame.code));
                }
            }
            // Control payloads and raw frames are never stored (issue #873).
            _ => {}
        }
        self.write_frame(&line);
    }

    fn observe(&mut self, direction: Direction, event_type: Option<&str>) {
        match (direction, event_type) {
            (Direction::ClientToUpstream, Some("response.create")) => {
                self.pending_responses += 1;
            }
            (Direction::UpstreamToClient, Some(event)) if TERMINAL_EVENTS.contains(&event) => {
                self.pending_responses = self.pending_responses.saturating_sub(1);
            }
            _ => {}
        }
    }

    fn write_frame(&mut self, line: &Value) {
        if self.failed {
            self.omitted += 1;
            return;
        }
        let Some(text) = encode(line) else {
            self.omitted += 1;
            return;
        };
        let bytes = text.len() as u64;
        if self.written.saturating_add(bytes) > self.recorder.limits.max_session_bytes
            || !self.recorder.reserve(bytes, false)
        {
            self.omitted += 1;
            return;
        }
        if let Err(error) = append(&self.file, &text) {
            self.recorder.release(bytes);
            self.failed = true;
            self.omitted += 1;
            tracing::warn!("WebSocket recording stopped: {error}");
            return;
        }
        self.written += bytes;
    }
}

impl Drop for SessionRecord {
    fn drop(&mut self) {
        let closed = self.client_closed || self.upstream_closed;
        let outcome = if closed && self.pending_responses == 0 {
            "complete"
        } else {
            "incomplete"
        };
        let line = json!({
            "phase": "end",
            "outcome": outcome,
            "reason": self.reason.unwrap_or("relay_ended"),
            "ended_at": chrono::Utc::now().to_rfc3339(),
            "duration_ms": elapsed_ms(self.started),
            "pending_responses": self.pending_responses,
            "client_closed": self.client_closed,
            "upstream_closed": self.upstream_closed,
            "client_to_upstream": {"messages": self.client.messages, "bytes": self.client.bytes},
            "upstream_to_client": {"messages": self.upstream.messages, "bytes": self.upstream.bytes},
            "omitted_messages": self.omitted,
            "truncated_messages": self.truncated,
        });
        let Some(text) = encode(&line) else {
            return;
        };
        // The end line is the only one that may exceed a limit: it is small
        // and bounded, and without it a recording cannot say how it ended.
        self.recorder.reserve(text.len() as u64, true);
        if let Err(error) = append(&self.file, &text) {
            self.recorder.release(text.len() as u64);
            tracing::warn!("WebSocket recording end could not be written: {error}");
        }
    }
}

/// Redacted, bounded content of a text frame and whether it was truncated.
fn text_content(event: Option<Value>, text: &str, limits: Limits) -> (Value, bool) {
    let redacted = crate::request_log::redacted_value(
        event.unwrap_or_else(|| Value::String(text.to_string())),
    );
    let serialized = match &redacted {
        Value::String(text) => text.len(),
        value => value.to_string().len(),
    };
    if serialized <= limits.max_message_bytes {
        return (redacted, false);
    }
    // Redaction happens before truncation so a cut can never expose the
    // unmasked half of a token.
    let text = match redacted {
        Value::String(text) => text,
        value => value.to_string(),
    };
    (
        Value::String(truncate(&text, limits.max_message_bytes).to_string()),
        true,
    )
}

fn truncate(text: &str, limit: usize) -> &str {
    let mut end = limit.min(text.len());
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    &text[..end]
}

fn elapsed_ms(started: Instant) -> u64 {
    u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX)
}

fn encode(value: &Value) -> Option<String> {
    crate::lino_json::encode_line(value)
        .ok()
        .map(|line| line + "\n")
}

fn append(path: &Path, line: &str) -> std::io::Result<()> {
    let mut options = fs::OpenOptions::new();
    options.create(true).append(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt as _;
        options.mode(0o600);
    }
    options.open(path)?.write_all(line.as_bytes())
}

/// Read every line of a recording, skipping a partially written last line.
#[must_use]
pub fn read(path: &Path) -> Vec<Value> {
    fs::read_to_string(path).map_or_else(
        |_| Vec::new(),
        |text| {
            text.lines()
                .filter_map(crate::lino_json::decode_line)
                .collect()
        },
    )
}

#[cfg(test)]
#[path = "websocket_record_tests.rs"]
mod tests;
