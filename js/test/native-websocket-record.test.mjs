import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request as httpRequest} from 'node:http';
import {createHash,randomBytes} from 'node:crypto';
import {mkdtemp,readFile,readdir,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createNativeRouter} from '../src/server.mjs';
import {WebSocketInspector} from '../src/websocket-relay.mjs';
import {WebSocketRecorder,createWebSocketRecorder,websocketRecordSurface} from '../src/websocket-record.mjs';
import {decodeLogLine} from '../src/resources.mjs';

// Issue #873: opt-in durable recording of relayed WebSocket sessions.
const CLIENT_SECRET = 'la_sk_clientsecretvalue0123456789';
const UPSTREAM_SECRET = 'sk-ant-upstreamsecretvalue0123456789';
const CONTINUATION = 'la_rc_continuationsecret0123456789';
const PING_PAYLOAD = 'ping-payload-never-stored';

const frame = (text,masked=false,opcode=1) => {
  const payload=Buffer.from(text),size=payload.length,header=Buffer.alloc(size < 126?2:4);header[0]=128|opcode;header[1]=(masked?128:0)|(size < 126?size:126);if(size>=126)header.writeUInt16BE(size,2);
  if(!masked)return Buffer.concat([header,payload]);const mask=randomBytes(4);for(let i=0;i<payload.length;i++)payload[i]^=mask[i%4];return Buffer.concat([header,mask,payload]);
};
const connect = port => new Promise((resolve,reject)=>{
  const request=httpRequest(`http://127.0.0.1:${port}/api/services/openai/v1/responses?model=m`,{headers:{authorization:'Bearer router-token-value',connection:'Upgrade',upgrade:'websocket','sec-websocket-key':randomBytes(16).toString('base64'),'sec-websocket-version':'13'}});
  request.on('error',reject);request.on('response',response=>reject(new Error(`Handshake returned ${response.statusCode}`)));request.on('upgrade',(response,socket,head)=>resolve({response,socket,head}));request.end();
});
const within = async (check,message) => {
  for (let attempt=0; attempt<200; attempt++) { const value=await check(); if (value) return value; await new Promise(resolve=>setTimeout(resolve,10)); }
  throw new Error(message);
};

/**
 * Mock upstream: answers response.create with generated content (including a
 * secret-looking value) and a ping, then drops the connection before the final
 * response.completed frame.
 */
async function mockUpstream(t) {
  const sockets=[],seen=[];
  const upstream=createServer();
  upstream.on('upgrade',(incoming,socket)=>{
    sockets.push(socket);const key=incoming.headers['sec-websocket-key'];
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')}\r\n\r\n`);
    const inspector=new WebSocketInspector({masked:true,onMessage:(op,payload)=>{
      seen.push({op,text:payload.toString()});
      if(op!==1)return;
      if(JSON.parse(payload.toString()).type!=='response.create')return;
      socket.write(frame(JSON.stringify({type:'response.created',response:{id:'resp_1',status:'in_progress'}})));
      socket.write(frame(JSON.stringify({type:'response.output_text.delta',delta:`generated ${UPSTREAM_SECRET} text`})));
      socket.write(frame(PING_PAYLOAD,false,9));
      // Disconnect before the final response.completed frame.
      setTimeout(()=>socket.destroy(),20);
    }});
    socket.on('data',chunk=>inspector.feed(chunk).catch(()=>socket.destroy()));
  });
  await new Promise(resolve=>upstream.listen(0,'127.0.0.1',resolve));
  t.after(()=>{for(const socket of sockets)socket.destroy();upstream.close();});
  return {port:upstream.address().port,seen};
}
const routerCore = (port,dataDir) => ({config:{data_dir:dataDir},nativeCandidates:()=>[{provider:'p',provider_kind:'openai-compatible',destination_kind:'stored_provider',account:'a',protocol:'openai',api_key:'upstream-token',base_url:`http://127.0.0.1:${port}`}],tokens:{validate:()=>({sub:'t',client_kind:'agent',principal_id:'primary',record:{}}),admit:()=>'admitted',settle:()=>{}}});

/** Relay one session that the upstream drops before its final frame. */
async function relaySession(t,env) {
  const dataDir=await mkdtemp(join(tmpdir(),'websocket-record-'));t.after(()=>rm(dataDir,{recursive:true,force:true}));
  const upstream=await mockUpstream(t);
  const router=createNativeRouter({core:routerCore(upstream.port,dataDir),env});await router.listen({port:0});t.after(()=>router.close());
  const {socket,head,response}=await connect(router.address.port);t.after(()=>socket.destroy());
  assert.equal(response.statusCode,101);
  const events=[];const inspector=new WebSocketInspector({masked:false,onMessage:(op,payload)=>{events.push({op,text:payload.toString()});}});
  socket.on('data',chunk=>inspector.feed(chunk).catch(()=>socket.destroy()));if(head.length)await inspector.feed(head);
  const ended=new Promise(resolve=>socket.once('close',resolve));
  socket.write(frame(JSON.stringify({type:'response.create',response:{model:'m',input:'hello from the client',metadata:{user:'private'}},api_key:CLIENT_SECRET,previous_response_id:CONTINUATION}),true));
  socket.write(frame(PING_PAYLOAD,true,9));
  await within(()=>events.some(event=>event.text.includes('response.output_text.delta')),'generated content did not reach the client');
  await ended;
  return {dataDir,router,events,upstream};
}

test('opted-in WebSocket recording persists both directions, redacts secrets and marks an early disconnect incomplete',async t=>{
  const {dataDir,router,events,upstream}=await relaySession(t,{WEBSOCKET_RECORD:'1'});
  assert.ok(router.websocketRecorder,'WEBSOCKET_RECORD=1 enables the recorder');
  // The relay itself is unchanged: the client got generated content and the upstream got the request.
  assert.ok(events.some(event=>event.text.includes(UPSTREAM_SECRET)));
  assert.ok(upstream.seen.some(event=>event.op===1 && event.text.includes('hello from the client')));
  const root=join(dataDir,'websocket-records');
  const file=await within(async()=>{
    const names=await readdir(root).catch(()=>[]);
    if(names.length!==1)return undefined;
    const path=join(root,names[0]);
    return (await readFile(path,'utf8')).includes('"end"') ? path : undefined;
  },'recording end line was not written');
  if(process.platform!=='win32'){
    assert.equal((await stat(root)).mode & 0o777,0o700);
    assert.equal((await stat(file)).mode & 0o777,0o600);
  }
  const raw=await readFile(file,'utf8');
  for(const secret of [CLIENT_SECRET,UPSTREAM_SECRET,CONTINUATION,PING_PAYLOAD,'router-token-value','private'])assert.ok(!raw.includes(secret),`recording leaks ${secret}`);
  const lines=raw.trim().split('\n').map(decodeLogLine);
  const [session,...rest]=lines;const end=rest.pop();
  assert.equal(session.phase,'session');
  assert.equal(session.surface,'responses_websocket');
  assert.equal(session.path,'/api/services/openai/v1/responses?model=m');
  assert.match(session.headers.authorization,/^Bearer rou\*+lue$/);
  assert.deepEqual({...session.limits},{max_message_bytes:1024*1024,max_session_bytes:32*1024*1024,max_total_bytes:1024*1024*1024});
  const client=rest.filter(line=>line.direction==='client_to_upstream'),fromUpstream=rest.filter(line=>line.direction==='upstream_to_client');
  const create=client.find(line=>line.event_type==='response.create');
  assert.equal(create.content.response.input,'hello from the client');
  assert.equal(create.content.response.metadata,'[REDACTED]');
  assert.notEqual(create.content.api_key,CLIENT_SECRET);
  assert.ok(client.some(line=>line.kind==='ping' && line.content===undefined),'client ping is metadata only');
  assert.deepEqual(fromUpstream.filter(line=>line.kind==='text').map(line=>line.event_type),['response.created','response.output_text.delta']);
  assert.match(fromUpstream[1].content.delta,/^gen\*+ext$/,'a string carrying a secret is masked as a whole');
  assert.ok(fromUpstream.some(line=>line.kind==='ping' && line.content===undefined),'upstream ping is metadata only');
  assert.deepEqual(rest.map(line=>line.seq),rest.map((_line,index)=>index+1));
  assert.equal(end.phase,'end');
  assert.equal(end.outcome,'incomplete');
  assert.equal(end.reason,'upstream_disconnected');
  assert.equal(end.pending_responses,1);
  assert.equal(end.upstream_closed,false);
  assert.equal(end.client_to_upstream.messages,client.length);
  assert.equal(end.upstream_to_client.messages,fromUpstream.length);
  assert.equal(end.omitted_messages,0);
});

test('disabled WebSocket recording leaves the data directory untouched',async t=>{
  const {dataDir,router,events}=await relaySession(t,{});
  assert.equal(router.websocketRecorder,null);
  assert.ok(events.some(event=>event.text.includes('response.output_text.delta')));
  await new Promise(resolve=>setTimeout(resolve,50));
  assert.deepEqual(await readdir(dataDir),[]);
});

test('WebSocket recording configuration validates values and resolves its directory',()=>{
  assert.equal(createWebSocketRecorder({env:{},dataDir:'/data'}),null);
  for(const value of ['0','false','off','no',' '])assert.equal(createWebSocketRecorder({env:{WEBSOCKET_RECORD:value},dataDir:'/data'}),null);
  assert.throws(()=>createWebSocketRecorder({env:{WEBSOCKET_RECORD:'maybe'},dataDir:'/data'}),/WEBSOCKET_RECORD must be true or false/);
  assert.throws(()=>createWebSocketRecorder({env:{WEBSOCKET_RECORD:'1',WEBSOCKET_RECORD_MAX_MESSAGE_BYTES:'0'},dataDir:'/data'}),/positive number of bytes/);
  const recorder=createWebSocketRecorder({env:{WEBSOCKET_RECORD:'true',WEBSOCKET_RECORD_DIR:'audit',WEBSOCKET_RECORD_MAX_TOTAL_BYTES:'4096'},dataDir:'/data'});
  assert.equal(recorder?.root,join('/data','audit'));
  assert.equal(recorder?.limits.max_total_bytes,4096);
  assert.equal(createWebSocketRecorder({env:{WEBSOCKET_RECORD:'on',WEBSOCKET_RECORD_DIR:'/srv/records'},dataDir:'/data'})?.root,'/srv/records');
  assert.equal(websocketRecordSurface('/api/services/codex/backend-api/wham/remote/control/server'),'codex_remote_control');
  assert.equal(websocketRecordSurface('/api/services/openai/v1/realtime?model=m'),'native_websocket');
  assert.equal(websocketRecordSurface('/api/services/codex/v1/responses',true),'responses_websocket');
});

test('WebSocket recording truncates after redaction and enforces session and total budgets',async t=>{
  const root=await mkdtemp(join(tmpdir(),'websocket-record-limits-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const recorder=new WebSocketRecorder(root,{max_message_bytes:64,max_session_bytes:2000,max_total_bytes:1024*1024});
  const session=recorder.begin({surface:'codex_remote_control',path:'/wham/remote/control/server',headers:{}});
  session.clientFrame(1,Buffer.from(JSON.stringify({type:'response.create',token:CLIENT_SECRET,input:'x'.repeat(200)})));
  session.upstreamFrame(2,Buffer.alloc(100,7));
  for(let index=0;index<40;index++)session.upstreamFrame(1,Buffer.from(JSON.stringify({type:'response.output_text.delta',delta:'y'.repeat(40)})));
  session.upstreamFrame(8,Buffer.from([3,232,...Buffer.from('close reason never stored')]));
  await session.finish();
  const raw=await readFile(session.file,'utf8');
  assert.ok(!raw.includes(CLIENT_SECRET) && !raw.includes('close reason never stored'));
  const lines=raw.trim().split('\n').map(decodeLogLine),end=lines.at(-1);
  assert.ok(Buffer.byteLength(raw)-Buffer.byteLength(raw.trim().split('\n').at(-1))-1<=2000,'session budget bounds the frames');
  assert.equal(lines[1].truncated,true);
  assert.ok(Buffer.byteLength(lines[1].content)<=64);
  assert.equal(lines[2].truncated,true);
  assert.equal(Buffer.from(lines[2].content.base64,'base64').length,64);
  assert.ok(end.omitted_messages>0,'frames over the session budget are counted');
  assert.ok(end.truncated_messages>=2);
  assert.equal(end.reason,'upstream_closed');
  assert.equal(end.outcome,'incomplete','a close with a response still pending is incomplete');
  // A second session only gets what is left of the total budget.
  recorder.limits.max_total_bytes=recorder.used+800;
  const second=recorder.begin({surface:'codex_remote_control',path:'/',headers:{}});
  for(let index=0;index<20;index++)second.clientFrame(1,Buffer.from(JSON.stringify({type:'noop',value:'z'.repeat(40)})));
  second.clientFrame(8,Buffer.from([3,232]));
  await second.finish();
  const secondEnd=decodeLogLine((await readFile(second.file,'utf8')).trim().split('\n').at(-1));
  assert.ok(secondEnd.omitted_messages>0);
  assert.equal(secondEnd.outcome,'complete');
  assert.equal(secondEnd.reason,'client_closed');
  // Once the total budget is spent no new recording is started at all.
  const third=recorder.begin({surface:'codex_remote_control',path:'/',headers:{}});
  third.clientFrame(1,Buffer.from('{}'));
  await third.finish();
  assert.equal((await readdir(root)).length,2);
  // Recording stops once finished.
  second.clientFrame(1,Buffer.from('late'));
  await second.finish();
  assert.ok(!(await readFile(second.file,'utf8')).includes('late'));
});
