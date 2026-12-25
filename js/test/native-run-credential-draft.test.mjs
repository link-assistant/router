// Independent run credential/model/transport cases. SOURCE ONLY; ALL UNRUN.
import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,realpath,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {nativeRunBaseSelector,requestNativeRunModelPolicy,resolveNativeRunModel,classifyNativeRunLeaseStatus,withNativeRunCredential} from '../src/client-run-credential.mjs';
import {prepareRemoteRunCredential} from '../src/client-remote.mjs';import {sendRemoteManagement} from '../src/remote-operations.mjs';
const limits={timeout:60000},origin='https://inference.invalid',management='https://management.invalid',all=[{id:'first',owned_by:'anthropic'},{id:'second',owned_by:'anthropic'}];
const token=(id,client='claude')=>'la_sk_e30.'+Buffer.from(JSON.stringify({sub:id,client_kind:client,principal_id:'subscriber'})).toString('base64url')+'.signature';
async function fixture(t,options={}){const home=await realpath(await mkdtemp(join(tmpdir(),'router-run-credential-')));t.after(()=>rm(home,{recursive:true,force:true}));const calls=[],minted=[],revoked=[];const fetch=async(url,request)=>{const path=new URL(url).pathname,body=request.body===undefined?null:JSON.parse(request.body);calls.push({url,request,body});if(path==='/api/health')return new Response('ok');if(path==='/api/management/tokens')return new Response('{}',{status:options.ordinary?403:200});if(path==='/api/management/tokens/client'){const id='run-'+(minted.length+1);minted.push({id,body});return Response.json({token:token(id)});}if(path==='/api/models'){assert.equal(request.headers['x-link-assistant-client'],'claude');if(options.catalogFailure)return new Response('{}',{status:500});const supplied=request.headers.authorization.slice(7),grant=minted.find(row=>token(row.id)===supplied),allowed=grant?.body.allowed_models??[];return Response.json({data:allowed.length?all.filter(row=>allowed.includes(row.id)):all});}if(path==='/api/management/tokens/revoke'){if(options.revokeFailure)return new Response('{}',{status:500});revoked.push(body.id);return Response.json({});}throw Error('unexpected request');};return {client:'claude',origin,managementServer:management,env:{HOME:home},config:{data_dir:join(home,'.router')},suppliedToken:options.ordinary?token('supplied'):'private-admin',fetch,calls,minted,revoked,notes:[],options:options.runOptions??{}};}
test('thinking suffix policy follows native recognized syntax and retains malformed literal model ids',limits,()=>{
 for(const suffix of ['none','AUTO','-1','minimal','Low','medium','high','xhigh','max','0','+0001','-000','4294967295'])assert.equal(nativeRunBaseSelector('exact('+suffix+')'),'exact',suffix);for(const text of ['exact(unknown)','exact(4294967296)','exact(-2)','exact( 1)','(high)','exact(high)tail','exact(+)'])assert.equal(nativeRunBaseSelector(text),text);assert.equal(nativeRunBaseSelector('exact(high)(low)'),'exact(high)');
});
test('exact model requests deduplicate native base ids and reject accidental widening before transport',limits,()=>{
 const request=requestNativeRunModelPolicy('claude',{model:'first(high)',allowed_models:['first','second'],allow_model_substitution:true});assert.deepEqual(request.policy,{allowed_models:['first','second'],allow_substitution:true,substitution_source:'router with --allow-model-substitution'});assert.equal(resolveNativeRunModel(request,all),'first(high)');for(const options of [{allowed_models:['first']},{allow_model_substitution:true},{model:'first',client_args:['--model=second']},{model:''},{pick_model:'true'}])assert.throws(()=>requestNativeRunModelPolicy('claude',options));assert.throws(()=>resolveNativeRunModel(requestNativeRunModelPolicy('qwen'),all),/requires an explicit model/);
});
test('per-run mint contains exact ephemeral lease model and budget fields and revokes after callback',limits,async t=>{
 const input=await fixture(t,{runOptions:{model:'first',run_ttl_hours:2,run_max_requests:7,fixed_run_ttl:true}});let captured;
 const answer=await withNativeRunCredential(input,async credential=>{captured=credential;assert.equal(credential.selectedModel,'first');assert.equal(credential.runLease,true);assert.equal(credential.record.source,'minted');assert.equal(input.revoked.length,0);return 'finished';});assert.equal(answer,'finished');assert.equal(input.minted.length,1);const body=input.minted[0].body;assert.equal(body.ttl_hours,2);assert.equal(body.max_requests,7);assert.equal(body.sliding_expiry,false);assert.equal(body.ephemeral,true);assert.equal(body.run_lease,true);assert.deepEqual(body.allowed_models,['first']);assert.equal(body.allow_model_substitution,false);assert.equal(body.model_substitution_source,null);assert.match(body.label,/^with-claude-/u);assert.deepEqual(input.revoked,['run-1']);await captured.cleanup();assert.deepEqual(input.revoked,['run-1']);assert.equal(input.calls[0].request.headers.authorization,undefined);
});
test('picker bootstrap is replaced by an exact selected grant and both owned tokens are cleaned',limits,async t=>{
 const input=await fixture(t,{runOptions:{pick_model:true}});await withNativeRunCredential(input,async credential=>{assert.equal(credential.selectedModel,'first');assert.equal(credential.record.token_id,'run-2');assert.deepEqual(input.revoked,['run-1']);});assert.deepEqual(input.minted.map(row=>row.body.allowed_models),[[],['first']]);assert.deepEqual(input.revoked,['run-1','run-2']);
});
test('ordinary exact client token is authenticated but never revoked or widened locally',limits,async t=>{
 const input=await fixture(t,{ordinary:true});await withNativeRunCredential(input,async credential=>{assert.equal(credential.token,input.suppliedToken);assert.equal(credential.runLease,false);assert.equal(credential.record.source,'supplied');});assert.deepEqual(input.minted,[]);assert.deepEqual(input.revoked,[]);
 const exact=await fixture(t,{ordinary:true,runOptions:{model:'first'}});await assert.rejects(withNativeRunCredential(exact,async()=>assert.fail('must not launch')),/requires an administrator/);assert.equal(exact.calls.some(row=>row.url.endsWith('/api/models')),false);assert.deepEqual(exact.revoked,[]);
});
test('setup callback model availability and catalog failures revoke every minted candidate',limits,async t=>{
 const callback=await fixture(t);await assert.rejects(withNativeRunCredential(callback,async()=>{throw Error('client-setup-failed');}),/client-setup-failed/);assert.deepEqual(callback.revoked,['run-1']);const missing=await fixture(t,{runOptions:{model:'missing'}});await assert.rejects(withNativeRunCredential(missing,async()=>assert.fail('must not launch')),/no models|catalog|not available/);assert.deepEqual(missing.revoked,['run-1']);const badCatalog=await fixture(t,{catalogFailure:true});await assert.rejects(prepareRemoteRunCredential(badCatalog),/500/);assert.deepEqual(badCatalog.revoked,['run-1']);
});
test('cleanup failures preserve a finite-TTL error boundary without printing credentials',limits,async t=>{
 const input=await fixture(t,{revokeFailure:true});await assert.rejects(withNativeRunCredential(input,async()=>{}),error=>/finite token TTL/.test(error.message)&&!error.message.includes(input.suppliedToken)&&!error.message.includes('la_sk_'));
});
test('lease classification matches native status semantics and status-only transport never parses an error body',limits,async()=>{
 for(const [status,state]of [[200,'renewed'],[299,'renewed'],[401,'rejected'],[403,'rejected'],[404,'unsupported'],[405,'unsupported'],[409,'refused'],[500,'transient']])assert.equal(classifyNativeRunLeaseStatus(status),state);let cancelled=0;const answer=await sendRemoteManagement({server:origin,managementServer:origin,token:'run-only'},{method:'POST',path:'/api/run-lease',response:'status-only'},{fetch:async()=>new Response(new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode('not JSON'));},cancel(){cancelled++;}}),{status:404}),deadlineMs:100});assert.deepEqual(answer,{status:404});assert.equal(cancelled,1);
});

test('automatic local launch releases the grant before falling back from an exhausted catalog',limits,async t=>{
 const input=await fixture(t);
 const fetch=input.fetch;
 input.fetch=(url,request)=>new URL(url).pathname==='/api/models'
  ? Response.json({data:[{id:'offline',owned_by:'anthropic',router_unavailable_reason:'quota'}]})
  : fetch(url,request);
 await assert.rejects(withNativeRunCredential({...input,automaticLocal:true},()=>assert.fail('unavailable model launched')),
  error=>error.emptyRouterCatalog===true);
 assert.deepEqual(input.revoked,['run-1']);
});
