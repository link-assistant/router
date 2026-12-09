import {appendFile,chmod,lstat,mkdir,readdir} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {join,isAbsolute} from 'node:path';
import {encodeLogLine,logRedact,logURI} from './request-log.mjs';
import {ProtocolError} from './protocols.mjs';
/**
 * Opt-in durable audit recording of relayed WebSocket sessions (issue #873).
 *
 * Mirrors rust/src/websocket_record.rs: one links-notation file per session
 * under WEBSOCKET_RECORD_DIR (default <DATA_DIR>/websocket-records), owner-only
 * permissions, a `session` line, one `message` line per relayed frame and an
 * `end` line stating whether the session was complete or interrupted. Nothing
 * is created unless WEBSOCKET_RECORD is set to an enabling value.
 */
export const WEBSOCKET_RECORD_DIR = 'websocket-records';
export const DEFAULT_WEBSOCKET_RECORD_LIMITS = Object.freeze({max_message_bytes:1024*1024,max_session_bytes:32*1024*1024,max_total_bytes:1024*1024*1024});
const TERMINAL = new Set(['response.completed','response.done','response.failed','response.incomplete','response.cancelled','error']);
const KIND = new Map([[1,'text'],[2,'binary'],[8,'close'],[9,'ping'],[10,'pong']]);
const version = String(JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version);
/** @param {Record<string,string|undefined>} env @param {string} name @param {number} fallback */
function positive(env,name,fallback) {
  const raw = String(env[name] ?? '').trim();
  if (!raw) return fallback;
  if (!/^\d+$/.test(raw) || Number(raw) <= 0 || !Number.isSafeInteger(Number(raw))) throw new ProtocolError(`${name} must be a positive number of bytes`,500);
  return Number(raw);
}
/** Surface name written to the session line, matching the Rust recorder. @param {string|undefined} path @param {boolean} [codexResponses] */
export function websocketRecordSurface(path,codexResponses=false) {
  const pathname = String(path ?? '').split('?')[0];
  if (/\/wham\/remote\/control(?:\/|$)/.test(pathname)) return 'codex_remote_control';
  if (codexResponses || /\/responses$/.test(pathname)) return 'responses_websocket';
  return 'native_websocket';
}
/**
 * Read WEBSOCKET_RECORD* configuration; `null` means recording is disabled.
 * @param {{env?:Record<string,string|undefined>,dataDir?:string}} options
 */
export function createWebSocketRecorder({env = {},dataDir} = {}) {
  const enabled = String(env.WEBSOCKET_RECORD ?? '').trim().toLowerCase();
  if (['','0','false','no','off'].includes(enabled)) return null;
  if (!['1','true','yes','on'].includes(enabled)) throw new ProtocolError(`WEBSOCKET_RECORD must be true or false, not ${JSON.stringify(enabled)}`,500);
  const limits = {
    max_message_bytes: positive(env,'WEBSOCKET_RECORD_MAX_MESSAGE_BYTES',DEFAULT_WEBSOCKET_RECORD_LIMITS.max_message_bytes),
    max_session_bytes: positive(env,'WEBSOCKET_RECORD_MAX_SESSION_BYTES',DEFAULT_WEBSOCKET_RECORD_LIMITS.max_session_bytes),
    max_total_bytes: positive(env,'WEBSOCKET_RECORD_MAX_TOTAL_BYTES',DEFAULT_WEBSOCKET_RECORD_LIMITS.max_total_bytes),
  };
  const dir = String(env.WEBSOCKET_RECORD_DIR ?? '').trim();
  const base = dataDir ?? '.router';
  return new WebSocketRecorder(dir ? (isAbsolute(dir) ? dir : join(base,dir)) : join(base,WEBSOCKET_RECORD_DIR),limits);
}
export class WebSocketRecorder {
  /** @param {string} root @param {{max_message_bytes:number,max_session_bytes:number,max_total_bytes:number}} limits */
  constructor(root,limits) {
    this.root = root; this.limits = limits; this.used = 0;
    /** @type {Promise<void>|null} */
    this.counted = null;
  }
  announcement() {
    return `Recording remote Codex WebSocket sessions to ${this.root} (WEBSOCKET_RECORD; up to ${this.limits.max_message_bytes} bytes per message, ${this.limits.max_session_bytes} per session, ${this.limits.max_total_bytes} in total)`;
  }
  /** Count what earlier runs left on disk once, so a restart keeps the total budget. */
  async count() {
    this.counted ??= (async () => {
      let names = [];
      try { names = await readdir(this.root); } catch { return; }
      for (const name of names) {
        if (!name.endsWith('.lino')) continue;
        try { const entry = await lstat(join(this.root,name)); if (entry.isFile()) this.used += entry.size; } catch { /* Removed meanwhile. */ }
      }
    })();
    return this.counted;
  }
  /** @param {number} bytes @param {boolean} [force] */
  reserve(bytes,force = false) {
    if (!force && this.used + bytes > this.limits.max_total_bytes) return false;
    this.used += bytes;
    return true;
  }
  /** @param {number} bytes */
  release(bytes) { this.used = Math.max(0,this.used - bytes); }
  /**
   * Start recording one session. Returns `null` when storage is exhausted.
   * @param {{surface:string,path:string,headers:Record<string,unknown>}} session
   */
  begin({surface,path,headers}) {
    const now = new Date();
    const id = `${now.toISOString().replace(/[-:]/g,'').replace(/\.(\d{3})Z$/,'.$1000Z')}-${randomUUID().replaceAll('-','')}`;
    const record = new WebSocketSessionRecord(this,join(this.root,`${id}.lino`));
    const redacted = /** @type {Record<string,unknown>} */ (logRedact(Object.fromEntries(Object.entries(headers ?? {}).map(([name,value]) => [name.toLowerCase(),Array.isArray(value) ? value.join(', ') : String(value)]))));
    const line = encodeLogLine({phase:'session',session_id:id,surface,path:logURI(path),headers:redacted,router_version:version,started_at:now.toISOString(),limits:this.limits})+'\n';
    const bytes = Buffer.byteLength(line);
    record.ready = this.count().then(async () => {
      if (bytes > this.limits.max_session_bytes || !this.reserve(bytes)) { record.failed = true; return; }
      try {
        await mkdir(this.root,{recursive:true,mode:0o700});
        await chmod(this.root,0o700);
        await appendFile(record.file,line,{mode:0o600});
        record.written = bytes;
        record.started = true;
      } catch {
        this.release(bytes);
        record.failed = true;
      }
    });
    return record;
  }
}
/** Redacted, bounded content of a text frame. @param {string} text @param {number} limit */
function textContent(text,limit) {
  let value;
  try { value = logRedact(JSON.parse(text)); } catch { value = logRedact(text); }
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  if (Buffer.byteLength(serialized) <= limit) return {content:value,truncated:false};
  // Redaction happens before truncation so a cut never exposes half a token.
  const cut = new TextDecoder('utf8').decode(Buffer.from(serialized).subarray(0,limit)).replace(/�$/,'');
  return {content:cut,truncated:true};
}
export class WebSocketSessionRecord {
  /** @param {WebSocketRecorder} recorder @param {string} file */
  constructor(recorder,file) {
    this.recorder = recorder; this.file = file; this.startedAt = Date.now();
    /** @type {Promise<void>} */
    this.ready = Promise.resolve();
    this.started = false; this.failed = false; this.finished = false;
    this.written = 0; this.seq = 0; this.pending = 0; this.omitted = 0; this.truncated = 0;
    this.client = {messages:0,bytes:0}; this.upstream = {messages:0,bytes:0};
    this.clientClosed = false; this.upstreamClosed = false;
    /** @type {string|null} */
    this.reason = null;
    /** @type {Promise<void>|null} */
    this.done = null;
  }
  /** Record a frame forwarded from the client to upstream. @param {number} opcode @param {Uint8Array} payload */
  clientFrame(opcode,payload) { this.frame('client_to_upstream',opcode,payload); }
  /** Record a frame received from upstream for the client. @param {number} opcode @param {Uint8Array} payload */
  upstreamFrame(opcode,payload) { this.frame('upstream_to_client',opcode,payload); }
  /** State why the session is ending; the first reason given is kept. @param {string} reason */
  end(reason) { this.reason ??= reason; }
  /**
   * @param {'client_to_upstream'|'upstream_to_client'} direction
   * @param {number} opcode @param {Uint8Array} payload
   */
  frame(direction,opcode,payload) {
    if (this.finished) return;
    const bytes = Buffer.from(payload);
    const kind = KIND.get(opcode) ?? 'frame';
    const counter = direction === 'client_to_upstream' ? this.client : this.upstream;
    counter.messages++;
    const size = opcode === 8 ? 0 : bytes.length;
    counter.bytes += size;
    /** @type {Record<string,unknown>} */
    const line = {phase:'message',seq:++this.seq,elapsed_ms:Date.now()-this.startedAt,direction,kind,bytes:size};
    if (opcode === 1) {
      const text = bytes.toString('utf8');
      let type;
      try { const event = JSON.parse(text); type = typeof event?.type === 'string' ? event.type : undefined; } catch { /* Plain text frame. */ }
      if (direction === 'client_to_upstream' && type === 'response.create') this.pending++;
      if (direction === 'upstream_to_client' && type && TERMINAL.has(type)) this.pending = Math.max(0,this.pending-1);
      if (type) line.event_type = type;
      const {content,truncated} = textContent(text,this.recorder.limits.max_message_bytes);
      line.content = content;
      if (truncated) { line.truncated = true; this.truncated++; }
    } else if (opcode === 2) {
      const limit = Math.min(bytes.length,this.recorder.limits.max_message_bytes);
      line.content = {base64:bytes.subarray(0,limit).toString('base64')};
      if (limit < bytes.length) { line.truncated = true; this.truncated++; }
    } else if (opcode === 8) {
      if (direction === 'client_to_upstream') this.clientClosed = true; else this.upstreamClosed = true;
      this.end(direction === 'client_to_upstream' ? 'client_closed' : 'upstream_closed');
      // Close reasons are never stored, only the code (issue #873).
      if (bytes.length >= 2) line.close_code = bytes.readUInt16BE(0);
    }
    // Ping and pong payloads are never stored: metadata only.
    this.write(encodeLogLine(line)+'\n');
  }
  /** Queue one line behind every earlier one. @param {string} text */
  write(text) {
    this.ready = this.ready.then(() => this.append(text,false));
  }
  /** @param {string} text @param {boolean} force */
  async append(text,force) {
    if (!this.started || this.failed) { if (!force) this.omitted++; return; }
    const bytes = Buffer.byteLength(text);
    // The end line is the only one that may exceed a limit: it is small and
    // bounded, and without it a recording cannot say how it ended.
    if (force) this.recorder.reserve(bytes,true);
    else if (this.written + bytes > this.recorder.limits.max_session_bytes || !this.recorder.reserve(bytes)) { this.omitted++; return; }
    try { await appendFile(this.file,text,{mode:0o600}); this.written += bytes; }
    catch { this.recorder.release(bytes); this.failed = true; if (!force) this.omitted++; }
  }
  /**
   * Write the end line once, after every queued frame; later frames are ignored.
   * @param {string} [reason]
   * @returns {Promise<void>} settles when the end line is on disk
   */
  finish(reason) {
    if (reason) this.end(reason);
    if (this.done) return this.done;
    this.finished = true;
    this.done = this.ready.then(() => {
      const closed = this.clientClosed || this.upstreamClosed;
      const line = {
        phase:'end',outcome:closed && this.pending === 0 ? 'complete' : 'incomplete',reason:this.reason ?? 'relay_ended',
        ended_at:new Date().toISOString(),duration_ms:Date.now()-this.startedAt,pending_responses:this.pending,
        client_closed:this.clientClosed,upstream_closed:this.upstreamClosed,client_to_upstream:this.client,upstream_to_client:this.upstream,
        omitted_messages:this.omitted,truncated_messages:this.truncated,
      };
      return this.append(encodeLogLine(line)+'\n',true);
    });
    return this.done;
  }
}
