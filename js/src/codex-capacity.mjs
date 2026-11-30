import {performance} from 'node:perf_hooks';
import {setTimeout as sleep} from 'node:timers/promises';

const capacityMessage = 'Selected model is at capacity. Please try a different model.';
const delays = [250, 500, 1000];
const retryWindowMs = 10_000;
export const preludeWaitMs = 1000;
export const preludeLimit = 16 * 1024;
const parse = text => { try { return JSON.parse(text); } catch { return undefined; } };
const capacityError = error => error?.code === 'server_is_overloaded' ||
  (error?.code == null && error?.message === capacityMessage);
const terminal = new Set(['error', 'response.failed', 'response.completed', 'response.done', 'response.incomplete']);
const prelude = new Set(['response.created', 'response.in_progress', 'codex.rate_limits', 'codex.response.metadata']);
const noOutput = event => event?.response?.output == null ||
  (Array.isArray(event.response.output) && event.response.output.length === 0);
const isPrelude = event => prelude.has(event?.type) && noOutput(event);

export function capacityEvent(event) {
  const error = event?.type === 'response.failed' && noOutput(event) ? event.response?.error :
    event?.type === 'error' ? event.error : undefined;
  return capacityError(error);
}

function retryAfter(value) {
  if (typeof value !== 'string') return 0;
  const text = value.trim();
  if (/^\d+$/.test(text)) return Number(text) * 1000;
  return /^[A-Za-z]{3}, /.test(text) ? Math.max(0, Date.parse(text) - Date.now()) || 0 : 0;
}

function eventAdvice(event) {
  const error = event.type === 'response.failed' ? event.response.error : event.error;
  for (const headers of [error.headers, event.headers]) {
    if (!headers || typeof headers !== 'object') continue;
    for (const [key, value] of Object.entries(headers)) {
      if (key.toLowerCase() === 'retry-after') return retryAfter(value);
    }
  }
  return 0;
}

export class RetryWindow {
  attempts = 0;
  deadline;

  next(advice) {
    const now = performance.now();
    this.deadline ??= now + retryWindowMs;
    const delay = Math.max(delays[this.attempts] ?? Infinity, advice);
    if (now + delay >= this.deadline) return undefined;
    this.attempts++;
    return delay;
  }
}

function streamProbe() {
  let pending = Buffer.alloc(0);
  const fields = [':', 'data:', 'event:', 'id:', 'retry:'];
  const hasField = text => fields.some(field => field.startsWith(text) || text.startsWith(field));
  return chunk => {
    pending = Buffer.concat([pending, chunk]);
    while (pending.length) {
      const crlf = pending.indexOf('\r\n\r\n'), lf = pending.indexOf('\n\n');
      const end = crlf >= 0 && (lf < 0 || crlf < lf) ? crlf : lf;
      if (end < 0) {
        const first = pending.toString('utf8').trimStart();
        return hasField(first) ? undefined : {commit: true};
      }
      const block = pending.subarray(0, end).toString('utf8');
      pending = pending.subarray(end + (end === crlf ? 4 : 2));
      const blockLines = block.split(/\r?\n/);
      if (blockLines.some(line => !hasField(line))) return {commit: true};
      const lines = blockLines.filter(line => line.startsWith('data:'));
      if (!lines.length) continue;
      const event = parse(lines.map(line => line.slice(5).replace(/^ /, '')).join('\n'));
      if (capacityEvent(event)) return {advice: eventAdvice(event)};
      if (!isPrelude(event)) return {commit: true};
    }
  };
}

async function inspect(response, inspectStream, shouldRetryError) {
  if (!response.body || (response.ok ? !inspectStream : response.status !== 429 && response.status < 500)) return {response};
  const encoding = response.headers.get('content-encoding');
  if (encoding && encoding.toLowerCase() !== 'identity') return {response};
  const reader = response.body.getReader(), chunks = [], scan = streamProbe();
  let bytes = 0, pending, ended = false, capacity, failure, timer;
  // A normal SSE stream can take time to open. Bound just the inspection
  // after its first bytes, then pass the same reader and buffered bytes on.
  let cutoff;
  try {
    while (bytes < preludeLimit) {
      pending = reader.read();
      const entry = await (cutoff ? Promise.race([pending, cutoff]) : pending);
      if (!entry) break;
      pending = undefined;
      if (entry.done) { ended = true; break; }
      if (!entry.value.byteLength) continue;
      chunks.push(entry.value);
      const prefix = entry.value.subarray(0, preludeLimit - bytes);
      bytes += entry.value.byteLength;
      cutoff ??= new Promise(resolve => { timer = setTimeout(resolve, preludeWaitMs); timer.unref?.(); });
      if (response.ok) {
        const result = scan(prefix);
        if (result) {
          if (!result.commit) capacity = Math.max(result.advice, retryAfter(response.headers.get('retry-after')));
          break;
        }
      }
    }
  } catch (error) {
    failure = error;
    pending = undefined;
  } finally { clearTimeout(timer); }
  if (ended && !response.ok) {
    const body = Buffer.concat(chunks);
    if (capacityError(parse(body.toString('utf8'))?.error) && shouldRetryError?.(response.status, body) !== false) {
      capacity = retryAfter(response.headers.get('retry-after'));
    }
  }
  let index = 0;
  const stream = new ReadableStream({
    async pull(controller) {
      if (index < chunks.length) {
        const chunk = chunks[index];
        chunks[index++] = undefined;
        controller.enqueue(chunk);
        return;
      }
      try {
        if (failure) throw failure;
        const entry = ended ? {done: true} : await (pending ?? reader.read());
        pending = undefined;
        if (!entry.done) { controller.enqueue(entry.value); return; }
        controller.close();
      } catch (error) { controller.error(error); }
      reader.releaseLock();
    },
    async cancel(reason) {
      try { await reader.cancel(reason); } finally { reader.releaseLock(); }
    },
  }, {highWaterMark: 0});
  return {response: new Response(stream, response), capacity};
}

/** Reuse the selected destination and request bytes for a bounded overload retry. */
export async function retryCodexCapacity(send, signal, inspectStream = true, budget = new RetryWindow(), shouldRetryError) {
  let current = await inspect(await send(signal), inspectStream, shouldRetryError);
  if (signal.aborted) {
    void current.response.body?.cancel().catch(() => {});
    signal.throwIfAborted();
  }
  while (current.capacity !== undefined) {
    const delay = budget.next(current.capacity);
    if (delay === undefined) break;
    try { await sleep(delay, undefined, {signal}); }
    catch (error) { void current.response.body?.cancel().catch(() => {}); throw error; }
    const retry = new AbortController();
    const timer = setTimeout(() => retry.abort(), Math.max(0, budget.deadline - performance.now()));
    timer.unref?.();
    try {
      const combined = AbortSignal.any([signal, retry.signal]);
      const next = await inspect(await send(combined), inspectStream, shouldRetryError);
      if (combined.aborted) {
        void next.response.body?.cancel().catch(() => {});
        signal.throwIfAborted();
        break;
      }
      void current.response.body?.cancel().catch(() => {});
      current = next;
    } catch (error) {
      if (signal.aborted) { void current.response.body?.cancel().catch(() => {}); throw error; }
      break;
    } finally { clearTimeout(timer); }
  }
  return current.response;
}

/** One connection can replay an unambiguous, still-uncommitted turn. */
export class CodexSocketCapacity {
  active = 0;
  turn;

  start(lane, request) {
    this.active++;
    const previous = this.release();
    if (this.active === 1) this.turn = {lane, request, frames: [], size: 0, budget: new RetryWindow()};
    return previous;
  }

  release() {
    const turn = this.turn;
    this.turn = undefined;
    if (turn?.failure) this.active--;
    return turn ? [...turn.frames, ...(turn.failure ? [turn.failure] : [])] : [];
  }

  observe(event, payload) {
    const lane = event?.stream_id ?? undefined;
    const turn = this.turn;
    if (turn && lane === turn.lane && !turn.failure) {
      if (capacityEvent(event)) {
        const delay = turn.budget.next(eventAdvice(event));
        if (delay !== undefined) {
          turn.failure = payload;
          return {delay};
        }
      }
      if (isPrelude(event) && turn.size + payload.length <= preludeLimit) {
        turn.size += payload.length;
        turn.frames.push(payload);
        return {prelude: true};
      }
    }
    const frames = this.release();
    if (terminal.has(event?.type)) this.active = Math.max(0, this.active - 1);
    return {frames: [...frames, payload]};
  }

  replay() {
    const turn = this.turn;
    if (!turn?.failure) return;
    turn.frames = [];
    turn.size = 0;
    turn.failure = undefined;
    return turn.request;
  }
}
