use serde_json::Value;
use tokio::time::Instant;
use tokio_tungstenite::tungstenite::Utf8Bytes;

use super::stream_id;
use crate::codex_capacity::{self, PRELUDE_LIMIT, PRELUDE_WAIT, RetryWindow};

struct Turn {
    lane: Option<String>,
    request: Utf8Bytes,
    prelude: Vec<Utf8Bytes>,
    prelude_bytes: usize,
    failure: Option<Utf8Bytes>,
    wake: Option<Instant>,
    budget: RetryWindow,
}

/// Keep one uncommitted turn replayable. A second outstanding turn makes
/// replay unsafe because upstream processing order is no longer guaranteed.
#[derive(Default)]
pub(super) struct SocketCapacity {
    active: usize,
    turn: Option<Turn>,
}

impl SocketCapacity {
    pub(super) fn wake(&self) -> Option<Instant> {
        self.turn.as_ref().and_then(|turn| turn.wake)
    }

    pub(super) fn start(&mut self, lane: Option<String>, request: Utf8Bytes) -> Vec<Utf8Bytes> {
        self.active += 1;
        let previous = self.release();
        if self.active == 1 {
            self.turn = Some(Turn {
                lane,
                request,
                prelude: Vec::new(),
                prelude_bytes: 0,
                failure: None,
                wake: None,
                budget: RetryWindow::default(),
            });
        }
        previous
    }

    pub(super) fn release(&mut self) -> Vec<Utf8Bytes> {
        let Some(mut turn) = self.turn.take() else {
            return Vec::new();
        };
        if let Some(failure) = turn.failure {
            self.active -= 1;
            turn.prelude.push(failure);
        }
        turn.prelude
    }

    /// Return the current frame and any buffered frames when replay is no
    /// longer possible. An empty result keeps the frame private for now.
    pub(super) fn observe(&mut self, text: Utf8Bytes) -> Vec<Utf8Bytes> {
        let event = serde_json::from_slice::<Value>(text.as_bytes()).unwrap_or_default();
        if let Some(turn) = &mut self.turn
            && stream_id(&event) == turn.lane
            && turn.failure.is_none()
        {
            if let Some(advice) = codex_capacity::event_error(&event)
                && let Some((ready, _)) = turn.budget.next(advice)
            {
                turn.failure = Some(text);
                turn.wake = Some(ready);
                return Vec::new();
            }
            if codex_capacity::is_prelude(&event)
                && turn.prelude_bytes + text.len() <= PRELUDE_LIMIT
            {
                turn.prelude_bytes += text.len();
                turn.prelude.push(text);
                turn.wake
                    .get_or_insert_with(|| Instant::now() + PRELUDE_WAIT);
                return Vec::new();
            }
        }
        let mut frames = self.release();
        if codex_capacity::is_terminal(&event) {
            self.active = self.active.saturating_sub(1);
        }
        frames.push(text);
        frames
    }

    pub(super) fn replay(&mut self) -> Option<Utf8Bytes> {
        let turn = self.turn.as_mut()?;
        turn.failure.take()?;
        turn.prelude.clear();
        turn.prelude_bytes = 0;
        turn.wake = None;
        Some(turn.request.clone())
    }
}
