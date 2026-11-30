//! Bounded pre-relay inspection and byte-preserving pool response streams.

use axum::http::{HeaderMap, StatusCode};
use bytes::{Bytes, BytesMut};
use futures_util::{StreamExt, stream::BoxStream};

use crate::codex_capacity::{PRELUDE_LIMIT, PRELUDE_WAIT, Probe, StreamProbe};

const MAX_ERROR_BYTES: usize = 16 * 1024;

pub struct PoolResponse {
    status: StatusCode,
    headers: HeaderMap,
    body: BoxStream<'static, reqwest::Result<Bytes>>,
    capacity_retry_after: Option<std::time::Duration>,
}

impl PoolResponse {
    pub(crate) fn passthrough(response: reqwest::Response) -> Self {
        Self {
            status: response.status(),
            headers: response.headers().clone(),
            body: response.bytes_stream().boxed(),
            capacity_retry_after: None,
        }
    }

    /// Inspect an error body, or require a body byte before accepting a
    /// streaming success. All inspected bytes remain in the relay stream.
    pub(crate) async fn prepare(
        response: reqwest::Response,
        probe: bool,
    ) -> crate::translation_core::Outcome<(Self, Bytes), String> {
        Self::prepare_inner(response, probe, false, false).await
    }

    pub(crate) async fn prepare_codex(
        response: reqwest::Response,
        probe: bool,
        inspect_stream: bool,
    ) -> Result<(Self, Bytes), String> {
        Self::prepare_inner(response, probe, true, inspect_stream).await
    }

    async fn prepare_inner(
        response: reqwest::Response,
        probe: bool,
        inspect_capacity: bool,
        inspect_stream: bool,
    ) -> Result<(Self, Bytes), String> {
        let Self {
            status,
            headers,
            mut body,
            ..
        } = Self::passthrough(response);
        let mut chunks = Vec::new();
        let mut prefix = BytesMut::new();
        let mut pending = None;
        let inspect_error = !status.is_success();
        let inspect_capacity =
            inspect_capacity && crate::request_log::body_is_inspectable(&headers);
        let mut stream_probe =
            (inspect_capacity && inspect_stream && !inspect_error).then(StreamProbe::default);
        let mut capacity_retry_after = None;
        let mut stream_bytes = 0;
        let mut cutoff = None;
        if inspect_error || probe || stream_probe.is_some() {
            loop {
                let next = if let Some(deadline) = cutoff {
                    let Ok(next) = tokio::time::timeout_at(deadline, body.next()).await else {
                        break;
                    };
                    next
                } else {
                    body.next().await
                };
                match next {
                    Some(Ok(chunk)) if chunk.is_empty() => {}
                    Some(Ok(chunk)) => {
                        if inspect_error {
                            let count = chunk.len().min(MAX_ERROR_BYTES - prefix.len());
                            prefix.extend_from_slice(&chunk[..count]);
                        } else if let Some(scan) = &mut stream_probe {
                            let count = chunk.len().min(PRELUDE_LIMIT - stream_bytes);
                            stream_bytes += count;
                            match scan.push(&chunk[..count]) {
                                Probe::Capacity(advice) => {
                                    capacity_retry_after = Some(
                                        advice.max(
                                            crate::proxy::retry_after_duration(&headers)
                                                .unwrap_or_default(),
                                        ),
                                    );
                                }
                                Probe::Commit => stream_probe = None,
                                Probe::Continue => {
                                    cutoff.get_or_insert_with(|| {
                                        tokio::time::Instant::now() + PRELUDE_WAIT
                                    });
                                }
                            }
                        }
                        chunks.push(Ok(chunk));
                        if capacity_retry_after.is_some()
                            || stream_bytes >= PRELUDE_LIMIT
                            || (!inspect_error && stream_probe.is_none())
                            || prefix.len() >= MAX_ERROR_BYTES
                        {
                            break;
                        }
                    }
                    Some(Err(error)) if !inspect_error && probe && chunks.is_empty() => {
                        return Err(error.to_string());
                    }
                    Some(Err(error)) => {
                        pending = Some(Err(error));
                        break;
                    }
                    None if !inspect_error && probe && chunks.is_empty() => {
                        return Err("upstream stream ended before its first body byte".into());
                    }
                    None => {
                        if inspect_error
                            && inspect_capacity
                            && crate::codex_capacity::http_error(status, &prefix)
                        {
                            capacity_retry_after = Some(
                                crate::proxy::retry_after_duration(&headers).unwrap_or_default(),
                            );
                        }
                        break;
                    }
                }
            }
        }
        Ok((
            Self {
                status,
                headers,
                body: futures_util::stream::iter(chunks)
                    .chain(futures_util::stream::iter(pending))
                    .chain(body)
                    .boxed(),
                capacity_retry_after,
            },
            prefix.freeze(),
        ))
    }

    pub(crate) fn observe(mut self, mut observer: crate::pool_stream_limits::StreamLimits) -> Self {
        self.body = self
            .body
            .map(move |chunk| {
                if let Ok(bytes) = &chunk {
                    observer.push(bytes);
                }
                chunk
            })
            .boxed();
        self
    }

    pub(crate) const fn status(&self) -> StatusCode {
        self.status
    }
    pub(crate) const fn headers(&self) -> &HeaderMap {
        &self.headers
    }
    pub(crate) const fn capacity_retry_after(&self) -> Option<std::time::Duration> {
        self.capacity_retry_after
    }
    pub(crate) fn bytes_stream(self) -> BoxStream<'static, reqwest::Result<Bytes>> {
        self.body
    }

    pub(crate) async fn bytes(self) -> reqwest::Result<Bytes> {
        let mut body = self.body;
        let mut bytes = BytesMut::new();
        while let Some(chunk) = body.next().await {
            bytes.extend_from_slice(&chunk?);
        }
        Ok(bytes.freeze())
    }
}
