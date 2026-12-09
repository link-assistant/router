---
bump: minor
---

### Added
- Opt-in durable audit recording of remote Codex WebSocket sessions (#873).
  `WEBSOCKET_RECORD=true` writes each relayed Responses WebSocket, Codex
  Remote Control and native WebSocket session to
  `$DATA_DIR/websocket-records` (or `WEBSOCKET_RECORD_DIR`) with owner-only
  permissions, redacted tokens and headers, metadata-only control frames,
  per-message, per-session and total size limits, and an `end` line that marks
  disconnects before the final frame as `incomplete`. Recording is off by
  default and leaves storage untouched.
