import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,realpath,readFile,writeFile,mkdir,rm,stat,symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {NativeRequestLog,encodeLogLine,logRedact} from '../../../js/src/request-log.mjs';
import {decodeLogLine} from '../../../js/src/resources.mjs';
import {createNativeRouter} from '../../../js/src/server.mjs';
const token='la_sk_credential-independent-123';
const fixture=async(t,env={})=>{const dir=await realpath(await mkdtemp(join(tmpdir(),'router-log-')));t.after(()=>rm(dir,{recursive:true,force:true}));return {dir,log:new NativeRequestLog({config:{data_dir:dir},env:{ERROR_LOG_DIR:join(dir,'errors'),...env},clock:()=>1780000000000})};};
const records=async log=>{const all=[];for(const file of await log.files())all.push(...(await readFile(file.path,'utf8')).trim().split('\n').filter(Boolean).map(decodeLogLine));return all;};
test('the persisted marked request-log record remains byte-compatible', async () => {
  const path = new URL('../../../rust/tests/fixtures/log_generations/marked_record.json', import.meta.url);
  const {line, record} = JSON.parse(await readFile(path, 'utf8'));

  assert.deepEqual(JSON.parse(JSON.stringify(decodeLogLine(line))), record);
  assert.equal(encodeLogLine(record), line);
});
test('request Lino codec preserves nested data and source redaction masks actual credentials',()=>{
  const value={quote:'"()\\%\n',empty:'',unicode:'ह😀',array:[null,true,7,{x:'value'}]};assert.deepEqual(JSON.parse(JSON.stringify(decodeLogLine(encodeLogLine(value)))),value);
  const redacted=logRedact({authorization:`Bearer ${token}`,uri:'/v1/messages?x=1&access_token=abcdefghijklmnop',metadata:{user:'private'},api_key:'short',content:token});
  assert.equal(redacted.authorization,'Bearer la_**************************123');assert.equal(redacted.api_key,'[REDACTED]');assert.equal(redacted.metadata,'[REDACTED]');assert.equal(redacted.uri,'/v1/messages?x=1&access_token=abc**********nop');assert.ok(!JSON.stringify(redacted).includes(token));
});
test('real retained exchange captures both sides, private permissions, source stream outcome and restart lookup',async t=>{
  const {dir,log}=await fixture(t),upstream=log.fetch(async(_url,options)=>{assert.equal(options.headers.authorization,'Bearer upstream-secret-value');return new Response('data: {"text":"hello"}\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});});
  const core={tokens:{validate:async value=>{assert.equal(value,token);return {sub:'client-id',label:'fixture'};}}};
  const response=await log.exchange(new Request('http://router/v1/chat/completions',{method:'POST',headers:{authorization:`Bearer ${token}`},body:JSON.stringify({model:'m',metadata:{user:'private'},messages:[]})}),async request=>{const body=await request.text();log.select('account-one');return upstream('http://fixture/v1/chat/completions',{method:'POST',headers:{authorization:'Bearer upstream-secret-value'},body});},{core});
  assert.equal(log.queueSnapshot(['account-one']).accounts[0].in_flight,1);assert.match(await response.text(),/\[DONE\]/);assert.equal(log.active.size,0);assert.equal(log.lastError,null);
  const all=await records(log),id=all[0].correlation_id;assert.match(id,/^[a-f0-9-]{36}$/);assert.deepEqual(all.map(x=>x.phase).sort(),['client_request','client_response','client_response_body','stream_end','upstream_request','upstream_response','upstream_response_body'].sort());
  const outcome=all.find(x=>x.phase==='stream_end');assert.equal(outcome.outcome,'completed');assert.equal(outcome.complete,true);assert.equal(outcome.bytes,38);assert.equal(outcome.frames,1);
  const file=(await log.files())[0];assert.equal((await stat(file.path)).mode&0o777,0o600);assert.equal((await stat(join(dir,'requests'))).mode&0o777,0o700);const raw=await readFile(file.path,'utf8');assert.ok(!raw.includes(token));assert.ok(!raw.includes('upstream-secret-value'));assert.ok(!raw.includes('private'));
  const restarted=new NativeRequestLog({config:{data_dir:dir}});assert.deepEqual(await restarted.lookup(id),all);
});
test('native opaque capture uses exact contract template and omits credentials body resource ids and query',async t=>{
  const {log}=await fixture(t),fetch=log.fetch(async()=>new Response('uploaded-private-data',{headers:{'content-type':'application/json','x-request-id':'provider-request'}}));
  const response=await log.exchange(new Request('http://router/api/services/openai/v1/responses/compact?secret=confidential',{method:'POST',headers:{authorization:`Bearer ${token}`},body:'private-upload'}),()=>fetch('http://fixture/private-resource',{method:'POST',body:'private-upload',headers:{authorization:token}}));await response.text();
  const all=await records(log);assert.deepEqual(all.map(x=>x.phase),['client_request','upstream_request','upstream_response','client_response']);assert.equal(all[0].uri,'/api/services/openai/v1/responses/compact');for(const event of all){assert.ok(!('token_hash' in event));assert.ok(!('headers' in event));assert.ok(!('body' in event));}assert.ok(!JSON.stringify(all).includes('private'));
});
test('error captures retain redacted real body and clear invalidates in-flight buffers while preserving unrelated files',async t=>{
  const {dir,log}=await fixture(t);await log.captureError('first',429,Buffer.from(JSON.stringify({error:'rate',api_key:token})));const files=await log.errorFiles();assert.equal(files.length,1);assert.match(files[0].name,/^error-\d{20}-[a-f0-9-]{36}\.json$/);const error=JSON.parse(await log.readError(files[0].name));assert.deepEqual({...error,body:undefined},{id:'first',status:429,complete:true,truncated:false,body:undefined});assert.ok(!JSON.stringify(error).includes(token));
  await writeFile(join(dir,'errors','operator.json'),'keep');await mkdir(join(dir,'requests','unauthenticated'),{recursive:true});await writeFile(join(dir,'requests','unauthenticated','audit.lino'),'keep');await log.record('old','client_request',{body:'old'});const generation=log.generation;await log.clear();assert.equal((await log.files()).length,0);assert.equal((await log.errorFiles()).length,0);await log.captureError('stale',500,Buffer.from('stale'),{generation});assert.equal((await log.errorFiles()).length,0);assert.equal(await readFile(join(dir,'errors','operator.json'),'utf8'),'keep');assert.equal(await readFile(join(dir,'requests','unauthenticated','audit.lino'),'utf8'),'keep');await assert.rejects(log.readError('../operator.json'),{status:400});
});
test('source stream outcomes distinguish incomplete readable streams, encoded streams, JSON and cancellation',async t=>{
  const {log}=await fixture(t);
  for(const [id,body,headers,outcome,complete] of [['cut','data: {}\n\n',{'content-type':'text/event-stream'},'ended_without_terminator',false],['encoded',Buffer.from([31,139,255]),{'content-type':'text/event-stream','content-encoding':'gzip'},'encoded_not_verifiable',false],['json','{"ok":true}',{'content-type':'application/json'},'completed_not_streamed',true]]){await log.wrapResponse(new Response(body,{headers}),{id,phase:'upstream_response_body'}).text();const held=await log.lookup(id);assert.equal(held.at(-1).outcome,outcome);assert.equal(held.at(-1).complete,complete);}
  const response=log.wrapResponse(new Response(new ReadableStream({pull(controller){controller.enqueue(Buffer.from('partial'));}}),{status:500,headers:{'content-type':'application/json'}}),{id:'cancel',phase:'upstream_response_body',errorCapture:true});const reader=response.body.getReader();await reader.read();await reader.cancel('client disconnected');const end=(await log.lookup('cancel')).at(-1);assert.equal(end.outcome,'upstream_error');assert.equal(end.complete,false);assert.match(end.detail,/disconnected/);const capture=JSON.parse(await log.readError((await log.errorFiles())[0].name));assert.equal(capture.complete,false);assert.match(capture.body,/OMITTED/);
});
test('retention keeps complete newest records, migrates legacy files and refuses symlink paths',async t=>{
  const {dir,log}=await fixture(t,{REQUEST_LOG_MAX_BYTES:'700'});await mkdir(join(dir,'requests','unauthenticated'),{recursive:true});await writeFile(join(dir,'requests','unauthenticated','requests.jsonl'),JSON.stringify({correlation_id:'legacy',phase:'client_request'})+'\n');await log.record('one','client_request',{body:'x'.repeat(120)});assert.equal((await log.files()).length,1);assert.equal((await log.lookup('legacy')).length,1);for(let i=0;i<8;i++)await log.record(`recent-${i}`,'client_request',{body:'x'.repeat(120)});const all=await records(log);assert.equal(all.at(-1).correlation_id,'recent-7');assert.ok(all.some(x=>x.phase==='log_compaction'));assert.ok((await stat((await log.files())[0].path)).size<=700);assert.ok(all.every(Boolean));
  const target=join(dir,'target');await mkdir(target);await symlink(target,join(dir,'link'));const linked=new NativeRequestLog({config:{data_dir:dir},env:{REQUEST_LOG:join(dir,'link')}});await linked.record('never','client_request',{body:'private'});assert.equal(linked.lastError,'unsupported_translation');await assert.rejects(linked.files(),{status:400});
});
test('HTTP management reads actual retained requests errors queue and clears real storage',async t=>{
  const {dir,log}=await fixture(t),core={config:{data_dir:dir,admin_token:'operator'},tokens:{validate:async()=>({sub:'fixture'}),list:async()=>[]}},router=createNativeRouter({core,requestLog:log,peer:'127.0.0.1'});await log.record('retained-real','client_request',{body:{model:'m'}});await log.captureError('retained-real',503,Buffer.from('unavailable'));
  const get=path=>router.fetch(new Request('http://router'+path,{headers:{authorization:'Bearer operator'}}));let response=await get('/api/management/logs/requests/retained-real');assert.equal(response.status,200);assert.equal((await response.json()).records[0].body.model,'m');response=await get('/api/management/logs/errors');assert.equal(response.status,200);const errors=await response.json();assert.equal(errors.enabled,true);assert.equal(errors.files.length,1);response=await get('/api/management/logs/errors/'+errors.files[0].name);assert.equal((await response.json()).status,503);response=await get('/api/management/usage/queue');assert.equal(response.status,200);const queue=await response.json();assert.equal(queue.queued,0);assert.ok(queue.in_flight>=1);
  response=await router.fetch(new Request('http://router/api/management/logs',{method:'DELETE',headers:{authorization:'Bearer operator'}}));assert.equal(response.status,200);await response.text();assert.equal((await log.errorFiles()).length,0);assert.equal((await log.lookup('retained-real')).length,0);assert.equal(log.lastError,null);
});
