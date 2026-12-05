// Independent Codex bridge transport/lifecycle source. ALL CASES UNRUN.
import test from 'node:test';import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';import {createHash,randomBytes} from 'node:crypto';
import {mkdtemp,rm,mkdir,writeFile,readFile,stat} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join,dirname} from 'node:path';
import {startCodexLoopbackTransport,codexLoopbackRequired,codexBridgeHeaders,CODEX_BRIDGE_BACKEND} from '../src/codex-loopback-transport.mjs';
import {withCodexNativeBridge,stopCodexNativeBridge,codexNativeBridgeStatePath} from '../src/codex-loopback.mjs';
import {clientPaths,optionalClientText} from '../src/client-files.mjs';
const limits={timeout:60000},nonce='0123456789abcdef0123456789abcdef';
async function listen(t,handler){const sockets=new Set(),server=createServer(handler);server.on('connection',socket=>{sockets.add(socket);socket.once('close',()=>sockets.delete(socket));});await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});t.after(()=>new Promise(resolve=>{for(const socket of sockets)socket.destroy();server.closeAllConnections();server.close(resolve);}));return {server,origin:'http://127.0.0.1:'+server.address().port};}
async function home(t){const root=await mkdtemp(join(tmpdir(),'router-codex-native-'));t.after(()=>rm(root,{recursive:true,force:true}));return clientPaths('codex',{home:root,env:{HOME:root}});}
test('remote origin policy retains native localhost IPv4/IPv6 distinctions and rejects malformed origins',limits,()=>{
 for(const origin of ['http://localhost','https://localhost:443','http://127.0.0.1:8080','http://127.12.34.56:8080','http://[::1]:8080'])assert.equal(codexLoopbackRequired(origin),false);
 for(const origin of ['https://router.invalid','http://192.0.2.1:8080','http://[2001:db8::1]:8080','http://[::ffff:127.0.0.1]:8080'])assert.equal(codexLoopbackRequired(origin),true);for(const value of ['file:///tmp/router','https://router.invalid/path','https://user:secret@router.invalid','https://router.invalid?token=secret'])assert.throws(()=>codexLoopbackRequired(value));
});
test('request headers keep exact caller auth/cookies but strip transport forwarding and Connection-nominated fields',limits,()=>{
 const actual=codexBridgeHeaders({authorization:'Bearer client-token',cookie:'user-cookie','x-link-assistant-client':'codex',connection:'upgrade, x-private-hop','x-private-hop':'drop',host:'local',forwarded:'for=forged','x-forwarded-for':'forged','sec-websocket-key':'drop','sec-websocket-protocol':'chosen','x-request-id':'request-a'});assert.equal(actual.authorization,'Bearer client-token');assert.equal(actual.cookie,'user-cookie');assert.equal(actual['x-link-assistant-client'],'codex');assert.equal(actual['sec-websocket-protocol'],'chosen');for(const key of ['connection','x-private-hop','host','forwarded','x-forwarded-for','sec-websocket-key'])assert.equal(actual[key],undefined);
 const response=codexBridgeHeaders({'set-cookie':'fixture-session=synthetic-secret; HttpOnly; Secure',authorization:'secret','proxy-authorization':'secret','x-link-assistant-token':'secret','x-request-id':'request-a','x-ratelimit-remaining':'7'},true);assert.deepEqual(response,{'x-request-id':'request-a','x-ratelimit-remaining':'7'});
});
test('actual HTTP bridge preserves method query payload status streaming and safe headers within the backend namespace',limits,async t=>{
 const calls=[],upstream=await listen(t,async(req,res)=>{const chunks=[];for await(const chunk of req)chunks.push(chunk);calls.push({method:req.method,path:req.url,headers:req.headers,body:Buffer.concat(chunks).toString()});res.writeHead(201,{'x-request-id':'request-a','set-cookie':'fixture-session=upstream-secret; HttpOnly; Secure','x-link-assistant-token':'upstream-secret','content-type':'text/plain'});res.write('first');res.end('second');}),bridge=await startCodexLoopbackTransport({upstreamOrigin:upstream.origin,nonce});t.after(()=>bridge.close());
 const response=await fetch(bridge.backendBaseURL+'/responses?mode=exact',{method:'POST',headers:{authorization:'Bearer client-token',cookie:'caller-cookie','content-type':'application/json','x-forwarded-for':'forged'},body:'{"model":"model-a"}'});assert.equal(response.status,201);assert.equal(await response.text(),'firstsecond');assert.equal(response.headers.get('x-request-id'),'request-a');assert.equal(response.headers.get('set-cookie'),null);assert.equal(response.headers.get('x-link-assistant-token'),null);assert.deepEqual(calls.map(call=>[call.method,call.path,call.body]),[['POST',CODEX_BRIDGE_BACKEND+'/responses?mode=exact','{"model":"model-a"}']]);assert.equal(calls[0].headers.authorization,'Bearer client-token');assert.equal(calls[0].headers.cookie,'caller-cookie');assert.equal(calls[0].headers['x-forwarded-for'],undefined);for(const path of ['/api/management/tokens','/api/models'])assert.equal((await fetch(bridge.loopbackOrigin+path)).status,404);assert.equal(calls.length,1);const health=await fetch(bridge.healthURL);assert.equal(health.headers.get('x-link-assistant-router-codex-bridge'),nonce);assert.equal(await health.text(),'ok');
});
test('HTTP request body refuses beyond eight MiB without forwarding an oversized backend request',limits,async t=>{
 let forwarded=0;const upstream=await listen(t,(_req,res)=>{forwarded++;res.end();}),bridge=await startCodexLoopbackTransport({upstreamOrigin:upstream.origin,nonce});t.after(()=>bridge.close());try{const response=await fetch(bridge.backendBaseURL+'/responses',{method:'POST',body:Buffer.alloc(8*1024*1024+1)});assert.equal(response.status,413);}catch(error){assert.match(String(error),/fetch|socket|reset|closed/i);}assert.equal(forwarded,0);
});
test('actual WebSocket bridge retains caller auth and independently framed bidirectional messages',limits,async t=>{
 const upstream=await listen(t,(_req,res)=>{res.writeHead(404);res.end();}),clientEvent={type:'response.create',response:{model:'model-a'}},reply=JSON.stringify({type:'response.created',response:{id:'response-a'}});let observed;
 upstream.server.on('upgrade',(req,socket,head)=>{assert.equal(req.headers.authorization,'Bearer client-token');const accepted=createHash('sha1').update(req.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accepted+'\r\n\r\n');let pending=Buffer.from(head);socket.on('data',chunk=>{pending=Buffer.concat([pending,chunk]);if(pending.length<6)return;const length=pending[1]&127;if(length>=126||pending.length<6+length)return;const decoded=Buffer.from(pending.subarray(6,6+length));for(let at=0;at<decoded.length;at++)decoded[at]^=pending[2+at%4];observed=JSON.parse(decoded.toString());const payload=Buffer.from(reply);socket.write(Buffer.concat([Buffer.from([0x81,payload.length]),payload]));});socket.on('error',()=>{});});
 const bridge=await startCodexLoopbackTransport({upstreamOrigin:upstream.origin,nonce});t.after(()=>bridge.close());await new Promise((resolve,reject)=>{const call=request(bridge.backendBaseURL+'/responses',{headers:{authorization:'Bearer client-token',connection:'Upgrade',upgrade:'websocket','sec-websocket-key':randomBytes(16).toString('base64'),'sec-websocket-version':'13'}});call.once('error',reject);call.once('upgrade',(_response,socket,head)=>{t.after(()=>socket.destroy());const payload=Buffer.from(JSON.stringify(clientEvent)),mask=Buffer.from([1,2,3,4]),encoded=Buffer.from(payload);for(let at=0;at<encoded.length;at++)encoded[at]^=mask[at%4];socket.write(Buffer.concat([Buffer.from([0x81,0x80|encoded.length]),mask,encoded]));let pending=Buffer.from(head);socket.on('error',reject);socket.on('data',chunk=>{pending=Buffer.concat([pending,chunk]);if(pending.length<2)return;const length=pending[1]&127;if(pending.length<2+length)return;assert.equal(pending[0],0x81);assert.equal(pending[1]&0x80,0);assert.equal(pending.subarray(2,2+length).toString(),reply);socket.destroy();resolve();});});call.end();});assert.deepEqual(observed,clientEvent);
});
test('persistent owned Node daemon reuses verified state and cleanup stops only its nonce endpoint',limits,async t=>{
 const paths=await home(t);t.after(()=>stopCodexNativeBridge(paths));let first;
 await withCodexNativeBridge(paths,'https://remote.invalid',async backend=>{first={backend,state:JSON.parse(await readFile(codexNativeBridgeStatePath(paths),'utf8'))};assert.equal(new URL(backend).hostname,'127.0.0.1');assert.equal((await stat(codexNativeBridgeStatePath(paths))).mode&0o777,0o600);});
 await withCodexNativeBridge(paths,'https://remote.invalid',async backend=>{assert.equal(backend,first.backend);assert.equal(JSON.parse(await readFile(codexNativeBridgeStatePath(paths),'utf8')).pid,first.state.pid);});await stopCodexNativeBridge(paths);assert.equal(await optionalClientText(codexNativeBridgeStatePath(paths)),null);
});
test('new bridge callback failure rolls its child back while failure reusing an owned healthy bridge preserves that daemon',limits,async t=>{
 const paths = await home(t);
 const statePath = codexNativeBridgeStatePath(paths);
 t.after(() => stopCodexNativeBridge(paths));
 const originalTrace = process.env.ROUTER_CODEX_BRIDGE_TRACE;
 const tracingInitially = (originalTrace ?? process.env.RUNNER_DEBUG) === '1';
 const writeStderr = process.stderr.write;
 const records = [];
 const origin = 'https://remote.invalid';
 process.stderr.write = (message, ...args) => {
  if (typeof message === 'string' && message.startsWith('{"event":"router-codex-bridge-startup",')) {
   records.push(JSON.parse(message));
   if (!tracingInitially) return true;
  }
  return writeStderr.call(process.stderr, message, ...args);
 };
 let firstAttemptRecords;
 try {
  await assert.rejects(withCodexNativeBridge(paths, origin, async () => { throw Error('injected new'); }), /injected new/);
  assert.equal(await optionalClientText(statePath), null);
  firstAttemptRecords = records.length;
  assert.equal(firstAttemptRecords, tracingInitially ? 1 : 0);
  process.env.ROUTER_CODEX_BRIDGE_TRACE = '1';
  await withCodexNativeBridge(paths, origin, async () => {});
  const before = await readFile(statePath, 'utf8');
  await assert.rejects(withCodexNativeBridge(paths, origin, async () => { throw Error('injected reuse'); }), /injected reuse/);
  assert.equal(await readFile(statePath, 'utf8'), before);
 } finally {
  process.stderr.write = writeStderr;
  if (originalTrace === undefined) delete process.env.ROUTER_CODEX_BRIDGE_TRACE;
  else process.env.ROUTER_CODEX_BRIDGE_TRACE = originalTrace;
 }
 assert.equal(records.length, firstAttemptRecords + 1);
 const {elapsedMs, ...record} = records[firstAttemptRecords];
 assert.ok(Number.isInteger(elapsedMs) && elapsedMs >= 0);
 assert.deepEqual(record, {event: 'router-codex-bridge-startup', result: 'ready', phase: 'ownership-probe'});
});
test('foreign engine malformed state and unhealthy live PID remain untouched rather than receiving termination signals',limits,async t=>{
 const paths=await home(t),path=codexNativeBridgeStatePath(paths);await mkdir(dirname(path),{recursive:true});for(const source of ['not JSON',JSON.stringify({engine:'foreign'})]){await writeFile(path,source,{mode:0o600});await assert.rejects(stopCodexNativeBridge(paths));assert.equal(await readFile(path,'utf8'),source);}const probeServer=createServer();await new Promise(resolve=>probeServer.listen(0,'127.0.0.1',resolve));const port=probeServer.address().port;await new Promise(resolve=>probeServer.close(resolve));const source=JSON.stringify({engine:'router-native-codex-loopback-v1',version:1,pid:process.pid,upstream_origin:'https://remote.invalid',loopback_origin:'http://127.0.0.1:'+port,nonce});await writeFile(path,source,{mode:0o600});await assert.rejects(stopCodexNativeBridge(paths),/live.*ownership/);assert.equal(await readFile(path,'utf8'),source);
});

test('new-child rollback preserves a changed state file while terminating only its actual spawned child handle',limits,async t=>{
 const paths=await home(t),path=codexNativeBridgeStatePath(paths);let pid;const changed='{"engine":"foreign-after-callback"}';await assert.rejects(withCodexNativeBridge(paths,'https://remote.invalid',async()=>{pid=JSON.parse(await readFile(path,'utf8')).pid;await writeFile(path,changed,{mode:0o600});throw Error('injected state edit');}),/changed/);assert.equal(await readFile(path,'utf8'),changed);assert.throws(()=>process.kill(pid,0),error=>error.code==='ESRCH');
});
