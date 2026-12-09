import {request as httpRequest} from 'node:http';
import {request as httpsRequest} from 'node:https';
import {createHash,randomBytes} from 'node:crypto';
import {ProtocolError,normalizeUsage} from './protocols.mjs';
import {sanitizeGeolocation,sharesGeolocation} from './geolocation.mjs';
import {CodexSocketCapacity,preludeWaitMs} from './codex-capacity.mjs';
import {estimateRequestBudget} from './token-reservation.mjs';
import {routeSpending} from './route-spending.mjs';
import {spendingError} from './tokens.mjs';
import {websocketRecordSurface} from './websocket-record.mjs';
const guid='258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const accept = key => createHash('sha1').update(key+guid).digest('base64');
/** Encode one complete bounded message after inspection, with a fresh client mask. */
export function encodeWebSocketFrame(opcode,payload,masked=true) {
  const prefix=payload.length<126 ? 2:payload.length<=65535 ? 4:10;
  const header=Buffer.alloc(prefix+(masked?4:0));header[0]=0x80|opcode;
  header[1]=(masked?0x80:0)|(prefix===2 ? payload.length:prefix===4 ? 126:127);
  if(prefix===4)header.writeUInt16BE(payload.length,2);
  if(prefix===10)header.writeBigUInt64BE(BigInt(payload.length),2);
  const body=Buffer.from(payload);
  if(masked){const mask=randomBytes(4);mask.copy(header,prefix);for(let i=0;i<body.length;i++)body[i]^=mask[i%4];}
  return Buffer.concat([header,body]);
}

export function privateWebSocketPayload(opcode,payload,share=false) {
  if(opcode !== 1 || share)return payload;
  let value;try{value=JSON.parse(payload.toString('utf8'));}catch{return payload;}
  return sanitizeGeolocation(value) ? Buffer.from(JSON.stringify(value)):payload;
}
const closeFrame = (code,reason,masked=false) => {
  const text=Buffer.from(reason).subarray(0,123),payload=Buffer.alloc(2+text.length);payload.writeUInt16BE(code);text.copy(payload,2);
  if(!masked)return Buffer.concat([Buffer.from([0x88,payload.length]),payload]);
  const mask=randomBytes(4);for(let i=0;i<payload.length;i++)payload[i]^=mask[i%4];return Buffer.concat([Buffer.from([0x88,0x80|payload.length]),mask,payload]);
};
/** Inspect complete bounded RFC6455 messages and interleaved control frames. */
export class WebSocketInspector {
  constructor({masked,maxMessageBytes=4*1024*1024,onMessage=()=>{}}) {this.masked=masked;this.limit=maxMessageBytes;this.onMessage=onMessage;this.buffer=Buffer.alloc(0);this.parts=[];this.size=0;this.opcode=null;}
  async feed(chunk) {
    this.buffer=Buffer.concat([this.buffer,chunk]);
    while(this.buffer.length >= 2) {
      const first=this.buffer[0],second=this.buffer[1],fin=Boolean(first&0x80),opcode=first&15,masked=Boolean(second&0x80);
      if(first&0x70 || masked !== this.masked || ![0,1,2,8,9,10].includes(opcode))throw new ProtocolError('Invalid WebSocket frame',400);
      let length=second&127,offset=2;
      if(length === 126){if(this.buffer.length < 4)return;length=this.buffer.readUInt16BE(2);offset=4;}
      if(length === 127){if(this.buffer.length < 10)return;const wide=this.buffer.readBigUInt64BE(2);if(wide > BigInt(this.limit))throw new ProtocolError('WebSocket frame exceeds limit',413);length=Number(wide);offset=10;}
      if(length > this.limit || opcode >= 8 && (!fin || length > 125))throw new ProtocolError('WebSocket frame exceeds limit or has invalid control framing',413);
      const maskLength=masked?4:0;
      if(this.buffer.length < offset+maskLength+length)return;
      const payload=Buffer.from(this.buffer.subarray(offset+maskLength,offset+maskLength+length));
      if(masked){const mask=this.buffer.subarray(offset,offset+4);for(let i=0;i<payload.length;i++)payload[i]^=mask[i%4];}
      this.buffer=this.buffer.subarray(offset+maskLength+length);
      if(opcode >= 8){await this.onMessage(opcode,payload);continue;}
      if(opcode === 0 && this.opcode == null || opcode !== 0 && this.opcode != null)throw new ProtocolError('Invalid fragmented WebSocket message',400);
      if(opcode !== 0)this.opcode=opcode;
      this.size+=payload.length;if(this.size > this.limit)throw new ProtocolError('WebSocket message exceeds limit',413);this.parts.push(payload);
      if(fin){const value=Buffer.concat(this.parts,this.size),kind=this.opcode;this.parts=[];this.size=0;this.opcode=null;if(kind === 1)new TextDecoder('utf8',{fatal:true}).decode(value);await this.onMessage(kind,value);}
    }
    if(this.buffer.length > this.limit+14)throw new ProtocolError('WebSocket buffer exceeds limit',413);
  }
}
function reject(socket,status,message) {
  const body=JSON.stringify({error:{message,type:'api_error'}});
  socket.end(`HTTP/1.1 ${status} Error\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`);
}
/** Upgrade only after the exact upstream handshake; never disclose upstream credentials. */
export async function relayWebSocket(incoming,downstream,head,{target,authorize,core,configuration=()=>core.config ?? {},maxMessageBytes=4*1024*1024,timeoutMs=15000,record=null}) {
  const key=incoming.headers['sec-websocket-key'];
  if(typeof key !== 'string' || !/^[A-Za-z0-9+/]{22}==$/.test(key) || incoming.headers['sec-websocket-version'] !== '13'){reject(downstream,400,'Invalid WebSocket handshake');return;}
  let binding;try{binding=await target();}catch(error){reject(downstream,error.status ?? 500,error.message);return;}
  const {url,headers,claims,privacy,codexResponses}=binding,upstreamKey=randomBytes(16).toString('base64');
  const shareGeolocation=sharesGeolocation(new Headers(incoming.headers));
  const options={...(binding.ca?{ca:binding.ca}:{}),method:'GET',headers:{...Object.fromEntries(headers),connection:'Upgrade',upgrade:'websocket','sec-websocket-key':upstreamKey,'sec-websocket-version':'13'},timeout:timeoutMs};
  let connecting=true;
  const request=(url.protocol === 'https:' ? httpsRequest:httpRequest)(url,options);
  request.once('timeout',()=>request.destroy(new Error('WebSocket connect timeout')));
  request.once('error',()=>{if(connecting)reject(downstream,502,'Upstream WebSocket connection failed');});
  downstream.once('close',()=>request.destroy());
  request.once('response',response=>{connecting=false;const chunks=[];let size=0;response.on('data',chunk=>{size+=chunk.length;if(size > maxMessageBytes){response.destroy();downstream.destroy();}else chunks.push(chunk);});response.once('end',()=>{const body=Buffer.concat(chunks);downstream.end(Buffer.concat([Buffer.from(`HTTP/1.1 ${response.statusCode} Upstream\r\nContent-Type: ${response.headers['content-type'] ?? 'application/json'}\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n`),body]));});});
  request.once('upgrade',(response,upstream,upstreamHead)=>{
    connecting=false;
    if(response.headers['sec-websocket-accept'] !== accept(upstreamKey)){upstream.destroy();reject(downstream,502,'Invalid upstream WebSocket handshake');return;}
    const protocol=response.headers['sec-websocket-protocol'];
    const offered=String(incoming.headers['sec-websocket-protocol'] ?? '').split(',').map(v=>v.trim());
    if(protocol && !offered.includes(protocol)){upstream.destroy();reject(downstream,502,'Upstream selected an unoffered WebSocket protocol');return;}
    downstream.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept(key)}\r\n${protocol ? `Sec-WebSocket-Protocol: ${protocol}\r\n`:''}\r\n`);
    const completed=new Set(), pendingTurns=new Map();let closed=false;
    // Opt-in audit recording (WEBSOCKET_RECORD, issue #873); null when disabled.
    const recording=record?.begin({surface:websocketRecordSurface(incoming.url,codexResponses),path:incoming.url ?? '/',headers:incoming.headers}) ?? null;
    const tokenId=claims.sub ?? claims.id;
    const capacity = codexResponses ? new CodexSocketCapacity() : undefined;
    let capacityTimer, pendingRelay = Promise.resolve();
    const settleTurn = async (turn, usage) => {
      const money = turn.admission?.budgeted ? turn.spending.settlement(turn.admission.reserved_microusd, usage) : undefined;
      await core.tokens?.settle?.(tokenId, turn.reserve, usage?.total ?? 0, money);
    };
    const releasePending = async () => {
      const turns = [...pendingTurns.values()].flat();
      pendingTurns.clear();
      for (const turn of turns) await settleTurn(turn);
    };
    const stop=async (code,reason) => {recording?.finish(code === 1008 ? 'router_rejected' : code === 1011 ? 'upstream_error' : 'router_closed');if(closed)return;closed=true;clearTimeout(capacityTimer);downstream.end(closeFrame(code,reason));upstream.end(closeFrame(code,reason,true));await releasePending();};
    downstream.once('close',()=>{
      clearTimeout(capacityTimer);
      void serialize(releasePending).catch(()=>{});
    });
    async function write(socket,frame) {
      if (socket.writable && !socket.write(frame) && !socket.destroyed) await new Promise(resolve=>{
        const resume=()=>{socket.off('drain',resume);socket.off('close',resume);resolve();};
        socket.once('drain',resume);socket.once('close',resume);
      });
    }
    const serialize = callback => {
      const task = pendingRelay.then(callback);
      pendingRelay = task.catch(()=>{});
      return task;
    };
    const settle = async event => {
      const response=event?.response;
      if (!['error','response.failed','response.incomplete','response.completed','response.done'].includes(event?.type)) return;
      if (response?.id && completed.has(response.id)) return;
      const stream = event.stream_id ?? response?.stream_id;
      let lane = stream, turns = pendingTurns.get(lane);
      if (!turns && stream == null && pendingTurns.size === 1) {
        [[lane, turns]] = pendingTurns;
      }
      const eventId = event.error?.event_id;
      const index = eventId == null ? 0 : (turns?.findIndex(turn => turn.eventId === eventId) ?? -1);
      const turn = turns?.[index];
      if (!turn || (event.type === 'error' && !codexResponses && eventId == null && stream == null && !response?.id)) return;
      const usage = normalizeUsage(response?.usage ?? undefined, 'responses');
      if (response?.id) {
        completed.add(response.id);
        if (completed.size > 10000) throw new ProtocolError('WebSocket response identity limit exceeded',413);
      }
      turns.splice(index, 1);
      if (!turns.length) pendingTurns.delete(lane);
      await settleTurn(turn, usage);
    };
    const relayCapacityFrames = async frames => {
      for (const payload of frames) {
        let event;try{event=JSON.parse(payload.toString('utf8'));}catch{/* Preserve non-JSON text. */}
        await settle(event);
        await write(downstream,encodeWebSocketFrame(1,privacy ? privacy.restoreEvent(payload) : payload,false));
      }
    };
    function scheduleCapacity(delay, callback) {
      clearTimeout(capacityTimer);
      const scheduled = setTimeout(()=>void serialize(async()=>{
        if (capacityTimer !== scheduled) return;
        capacityTimer = undefined;
        if (!closed && !downstream.destroyed) await callback();
      }).catch(()=>stop(1011,'WebSocket upstream failed')),delay);
      capacityTimer = scheduled;
      scheduled.unref?.();
    }
    const fromClient=new WebSocketInspector({masked:true,maxMessageBytes,onMessage:async(opcode,payload)=>{
      if (opcode >= 8) recording?.clientFrame(opcode,payload);
      if (privacy && opcode >= 8) {
        if (opcode === 8) await stop(1000,'WebSocket closed');
        if (opcode === 9) await write(downstream,encodeWebSocketFrame(10,payload,false));
        return;
      }
      let event;try{if(opcode===1)event=JSON.parse(payload.toString('utf8'));}catch{/* Preserve non-JSON text. */}
      if (privacy) {
        if (!event || typeof event !== 'object' || Array.isArray(event)) throw new ProtocolError('Sensitive data protection requires JSON events',415);
        sanitizeGeolocation(event,shareGeolocation);
      }
      if(event?.type === 'response.create') {
        const model=event.response?.model ?? event.model ?? binding.model;
        const allowed=claims.record?.model_policy?.allowed_models ?? [];
        if(allowed.length && (!model || !allowed.includes(model)))throw new ProtocolError(model?'model_not_allowed':'model_required',403);
        if(model)await authorize(model);
        let admission, spending, reserve = 0;
        if (tokenId && claims.record?.budget && core.tokens?.admitSpending) {
          const estimate = estimateRequestBudget(event.response ?? event);
          reserve = estimate.total;
          spending = routeSpending(core, configuration().pricing, model, binding.candidate ?? {}, estimate);
          admission = await core.tokens.admitSpending(tokenId, reserve, spending.quoteList, spending.quote);
          if (admission.verdict !== 'admitted') {
            const error = spendingError(admission, model);
            const type = error.status === 403 ? 'permission_error' : 'rate_limit_error';
            await write(downstream, encodeWebSocketFrame(1, Buffer.from(JSON.stringify({
              type: 'error', status: error.status, stream_id: event.stream_id,
              error: { type, code: error.code, message: error.message, ...error.fields },
            })), false));
            return;
          }
        } else if (tokenId && core.tokens?.admit) {
          const admitted = await core.tokens.admit(tokenId, 0);
          if (admitted === false || typeof admitted === 'string' && admitted !== 'admitted') throw new ProtocolError('Router token budget is exhausted',429);
        }
        if (tokenId && (admission || core.tokens?.admit)) {
          const turn = { admission, spending, reserve, eventId: event.event_id };
          if (closed || downstream.destroyed) { await settleTurn(turn); return; }
          const turns = pendingTurns.get(event.stream_id) ?? [];
          turns.push(turn);
          pendingTurns.set(event.stream_id, turns);
        }
      }
      const outgoing = privacy ? await privacy.protectEvent(event) : privateWebSocketPayload(opcode,payload,shareGeolocation);
      if (outgoing.length > maxMessageBytes) throw new ProtocolError('Protected WebSocket message exceeds limit',413);
      if (opcode < 8) recording?.clientFrame(opcode,outgoing);
      if (capacity && opcode < 8) {
        await serialize(async()=>{
          clearTimeout(capacityTimer);
          capacityTimer = undefined;
          await relayCapacityFrames(event?.type === 'response.create'
            ? capacity.start(event.stream_id ?? undefined,outgoing) : capacity.release());
          await write(upstream,encodeWebSocketFrame(opcode,outgoing));
        });
      } else await write(upstream,encodeWebSocketFrame(opcode,outgoing));
    }});
    const fromUpstream=new WebSocketInspector({masked:false,maxMessageBytes,onMessage:async(opcode,payload)=>{
      recording?.upstreamFrame(opcode,payload);
      if (capacity) {
        await serialize(async()=>{
          if (opcode === 9 && privacy) {await write(upstream,encodeWebSocketFrame(10,payload));return;}
          if (opcode === 10 && privacy) return;
          if (opcode !== 1) {
            if (opcode === 2 || opcode === 8) {
              clearTimeout(capacityTimer);
              capacityTimer = undefined;
              await relayCapacityFrames(capacity.release());
            }
            await write(downstream,encodeWebSocketFrame(opcode,payload,false));
            return;
          }
          let event;try{event=JSON.parse(payload.toString('utf8'));}catch{/* Preserve non-JSON text. */}
          const decision = capacity.observe(event,payload);
          if (decision.delay !== undefined) scheduleCapacity(decision.delay,async()=>{
            if (!upstream.writable) {
              await relayCapacityFrames(capacity.release());
              return;
            }
            const request = capacity.replay();
            if (request) await write(upstream,encodeWebSocketFrame(1,request));
          });
          else if (decision.prelude) {
            if (!capacityTimer) scheduleCapacity(preludeWaitMs,()=>relayCapacityFrames(capacity.release()));
          } else {
            clearTimeout(capacityTimer);
            capacityTimer = undefined;
            await relayCapacityFrames(decision.frames);
          }
        });
        return;
      }
      if (privacy) {
        if (opcode === 9) await write(upstream,encodeWebSocketFrame(10,payload));
        else if (opcode !== 10) await write(downstream,encodeWebSocketFrame(opcode,opcode === 1 ? privacy.restoreEvent(payload) : payload,false));
      }
      if(opcode !== 1)return;let event;try{event=JSON.parse(payload.toString('utf8'));}catch{return;}
      await settle(event);
    }});
    const forward=(source,sink,inspector,initial,raw=true)=>{
      let pending=Promise.resolve();
      const consume=chunk=>{source.pause();pending=pending.then(async()=>{if(closed)return;await inspector.feed(chunk);if(raw && !sink.write(chunk))await new Promise(resolve=>sink.once('drain',resolve));source.resume();}).catch(()=>stop(1008,'Router rejected WebSocket message'));};
      const disconnected=source === upstream ? 'upstream_disconnected' : 'client_disconnected';
      source.on('data',consume);
      source.once('end',()=>{recording?.end(disconnected);pending=pending.then(async()=>{
        if (capacity && source === upstream) await serialize(async()=>{
          clearTimeout(capacityTimer);
          capacityTimer = undefined;
          await relayCapacityFrames(capacity.release());
        });
        sink.end();
      }).catch(()=>stop(1011,'WebSocket peer disconnected'));});
      source.once('error',()=>{recording?.end(disconnected);void stop(1011,'WebSocket peer disconnected');});
      source.once('close',()=>{recording?.end(disconnected);void pending.then(()=>recording?.finish());if(!source.readableEnded)void pending.then(()=>sink.destroy());});
      if(initial.length)consume(initial);
    };
    forward(downstream,upstream,fromClient,head,false);forward(upstream,downstream,fromUpstream,upstreamHead,!privacy && !capacity);
  });
  request.end();
}
