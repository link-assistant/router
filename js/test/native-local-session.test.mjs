import test from 'node:test';
import assert from 'node:assert/strict';
import { discoverLocalModels, week } from '../src/local-session.mjs';

const limits = {timeout: 5000};
test('temporary launch admits only a listed and answering free route for seven days', limits, async () => {
  const calls = [];
  const input = {
    env: {}, now: 100, cache: new Map(), providers: ['missing', 'paid', 'kilo', 'broken'],
    async request(provider, path, body) {
      calls.push([provider, path]);
      if (path === 'models') {
        if (provider === 'missing') return {};
        return {data: [{id: 'paid'}, {id: 'kilo-auto/free'}, {id: provider === 'broken' ? 'x:free' : '../x:free'}]};
      }
      assert.equal(body.max_tokens, 1);
      assert.deepEqual(body.messages, [{role: 'user', content: 'hi'}]);
      return provider === 'broken' ? {error: 'limited'} : {choices: [{message: {role: 'assistant', content: 'Hi'}}]};
    },
  };
  const expected = [{provider: 'kilo', id: 'kilo-auto/free'}];
  assert.deepEqual(await discoverLocalModels(input), expected);
  assert.deepEqual(calls.filter(([, path]) => path !== 'models'), [['kilo', 'chat/completions'], ['broken', 'chat/completions']]);
  calls.length = 0;
  input.now += week - 1;
  assert.deepEqual(await discoverLocalModels(input), expected);
  assert.equal(calls.length, 0);
  input.now++;
  assert.deepEqual(await discoverLocalModels(input), expected);
  assert.equal(calls.length, 6);
});

test('CI and opt-out skip discovery and cached routes', limits, async () => {
  let count = 0;
  for (const env of [{CI: 'true'}, {GITHUB_ACTIONS: 'true'}, {ROUTER_FREE_PROVIDERS: '0'}]) {
    const cache = new Map([['kilo', {at: 10, id: 'kilo-auto/free'}]]);
    assert.deepEqual(await discoverLocalModels({env, providers: ['kilo', 'another'], cache, now: 11,
      request() { count++; }}), []);
  }
  assert.equal(count, 0);
});

test('avoid priced or unverifiable offers and use the volunteer queue minimum only for Horde', limits, async () => {
  const calls = [];
  const models = await discoverLocalModels({
    env:{}, providers:['llm7','aihorde','kilo'],cache:new Map(),now:1,
    async request(provider,path,body) {
      if (path === 'models') return {data:[
        {id:'paid:free',pricing:{prompt:'0.03',completion:'0'}},
        {id:'chat',pricing:{prompt:'0.0',completion:0}},
      ]};
      calls.push([provider,body.model,body.max_tokens]);
      return {choices:[{message:{role:'assistant',content:'hi'}}]};
    },
  });
  assert.deepEqual(calls,[['llm7','chat',1],['aihorde','chat',16]]);
  assert.equal(models.length,2);
});

test('temporary listener enforces credentials, catalog and budget before forwarding', limits, async t => {
  const {createServer} = await import('node:http');
  const {once} = await import('node:events');
  const {localHandler} = await import('../src/local-gateway.mjs');
  const calls = [];
  const handler = localHandler({
    token:'session', selectedModel:'kilo-free', options:{run_max_requests:1},
    routes:[{id:'kilo-free',owned_by:'kilo',display_name:'kilo-auto/free',async send(path, body) {
      calls.push({path,body});
      return new Response(JSON.stringify({choices:[{message:{role:'assistant',content:'Hello'}}]})).body;
    }}],
  });
  const server = createServer(handler);
  server.listen(0,'127.0.0.1');
  t.after(() => { server.close(); server.closeAllConnections(); });
  await once(server,'listening');
  const url = 'http://127.0.0.1:'+server.address().port+'/api/services/openai/v1/chat/completions';
  const chat = (model, token='session') => fetch(url,{
    method:'POST', headers:{authorization:'Bearer '+token},
    body:JSON.stringify({model, api_key:'secret', messages:[{role:'user',content:'test'}]}),
  });
  assert.equal((await chat('kilo-free','invalid')).status,401);
  assert.equal((await chat('paid')).status,403);
  const answer = await chat('kilo-free');
  assert.equal((await answer.json()).choices[0].message.content,'Hello');
  assert.equal((await chat('kilo-free')).status,429);
  assert.equal(calls.length,1);
  assert.equal(calls[0].body.model,'kilo-auto/free');
  assert.equal(calls[0].body.api_key,undefined);
});

test('all ten local profiles isolate configuration and clean up after the client exits', limits, async () => {
  const {clientIntegrations,clientPaths} = await import('../src/client-files.mjs');
  const {withClientProcessProfile} = await import('../src/client-process-profile.mjs');
  const {readFile,stat} = await import('node:fs/promises');
  const {join} = await import('node:path');
  const env = {HOME:process.cwd(),ROUTER_FREE_OPENROUTER_KEY:'private',GOOGLE_API_KEY:'other',
    CURSOR_CONFIG_DIR:'personal-config',CURSOR_DATA_DIR:'personal-data',PI_CODING_AGENT_DIR:'personal-pi'};
  const origin = 'http://127.0.0.1:8123';
  const token = 'la_sk_fixture';
  const selectedModel = 'kilo-free';
  const catalog = [{id:selectedModel,owned_by:'kilo'},{id:'kilo-free-second',owned_by:'kilo'}];
  assert.equal(clientIntegrations.length,10);
  for (const {client} of clientIntegrations) {
    const directory = await withClientProcessProfile({
      client,local:true,options:{isolated_config:true},env,origin,token,catalog,selectedModel,
    },async profile => {
      const home = profile.directory;
      assert.equal(profile.env.HOME,home);
      assert.notEqual(home,env.HOME);
      assert.equal(profile.env.ROUTER_FREE_OPENROUTER_KEY,undefined);
      assert.equal(profile.env.GOOGLE_API_KEY,undefined);
      const config = clientPaths(client,{home}).config;
      const document = async path => JSON.parse(await readFile(path,'utf8'));
      switch (client) {
        case 'claude':
          assert.deepEqual(JSON.parse(profile.argsPrefix[1]).modelPicker.options.map(row => row.model),
            [selectedModel,'kilo-free-second']);
          assert.equal(profile.env.ANTHROPIC_AUTH_TOKEN,token);
          assert.equal(profile.env.CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS,'1');
          assert.equal(profile.env.CLAUDE_CODE_DISABLE_THINKING,'1');
          break;
        case 'agy':
          assert.equal(JSON.parse(profile.argsPrefix[1]).customModelsConfig.customModels[selectedModel].modelName,selectedModel);
          assert.equal(profile.env.GOOGLE_GEMINI_BASE_URL,origin+'/api/services/gemini');
          break;
        case 'pi': {
          assert.equal(profile.env.PI_CODING_AGENT_DIR,join(home,'.pi','agent'));
          const provider = (await document(config)).providers['link-assistant'];
          assert.equal(provider.apiKey,'$LINK_ASSISTANT_TOKEN');
          assert.equal(profile.env[provider.apiKey.slice(1)],token);
          assert.equal(provider.models[0].id,selectedModel);
          assert.ok(!JSON.stringify(provider).includes(token));
          break;
        }
        case 'cursor-agent':
          assert.equal(profile.env.CURSOR_CONFIG_DIR,undefined);
          assert.equal(profile.env.CURSOR_DATA_DIR,undefined);
          assert.equal((await document(join(home,'.cursor/mcp.json'))).mcpServers['link-assistant'].url,origin+'/mcp');
          break;
        case 'gemini':
          assert.equal((await document(config)).security.auth.selectedType,'gemini-api-key');
          break;
        case 'codex':
          assert.ok((await readFile(config,'utf8')).includes(origin+'/api/services/codex/v1'));
          break;
        case 'grok':
          assert.ok((await readFile(join(home,'.grok/config.toml'),'utf8')).includes(origin+'/api/services/openai/v1'));
          break;
        case 'qwen':
          assert.equal((await document(config)).modelProviders.openai[0].id,selectedModel);
          break;
        default:
          assert.equal((await document(config)).model,'link-assistant/'+selectedModel);
      }
      return home;
    });
    await assert.rejects(stat(directory),{code:'ENOENT'});
  }
});

test('both catalog paths send Antigravity the Gemini credential and Pi a bearer token', limits, async () => {
  const {fetchNativeClientCatalog} = await import('../src/client-catalog.mjs');
  const {sendRemoteManagement} = await import('../src/remote-operations.mjs');
  for (const client of ['agy','pi']) {
    const seen = [];
    const origin = 'https://fixture.invalid';
    const fetch = async (url,{headers}) => {
      assert.equal(url,origin+'/api/models');
      assert.equal(headers['x-link-assistant-client'],client);
      seen.push([headers['x-goog-api-key'],headers.authorization]);
      return Response.json({data:[{id:'choice'}]});
    };
    await fetchNativeClientCatalog(client,origin,'test',{fetch});
    await sendRemoteManagement({managementServer:origin,token:'test'},
      {path:'/api/models',method:'GET',client},{fetch});
    const expected = client === 'agy' ? ['test',undefined] : [undefined,'Bearer test'];
    assert.deepEqual(seen,[expected,expected]);
  }
});

test('free gateway keys stay on their configured origin and out of client environments', limits, async () => {
  const {localProviders,freeModel} = await import('../src/local-session.mjs');
  const {clientProcessEnvironment} = await import('../src/client-process-profile.mjs');
  const env = {OPENROUTER_API_KEY:'standard', ROUTER_FREE_INFRON_KEY:'separate', ROUTER_FREE_XKIRO_KEY:'   '};
  const providers = localProviders(env,false);
  assert.deepEqual(providers.map(p => p.name),['kilo','kilocode','naga-ac','infron','llm7']);
  assert.deepEqual(providers.filter(p => p.key),[
    {name:'kilocode',base:'https://api.kilo.ai/api/openrouter',key:'anonymous'},
    {name:'infron',base:'https://llm.onerouter.pro/v1',key:'separate'},
  ]);
  assert.equal(clientProcessEnvironment(env).ROUTER_FREE_INFRON_KEY,undefined);
  assert.equal(freeModel('naga-ac','demo:free'),true);
  assert.equal(freeModel('naga-ac','openrouter/free'),false);
  assert.equal(freeModel('openrouter','openrouter/free'),true);
  assert.equal(freeModel('openrouter','orcarouter/free'),false);
  assert.equal(freeModel('openrouter','example-free'),false);
  assert.equal(freeModel('orcarouter','example-free'),true);
  assert.equal(freeModel('mixlayer','example-free'),true);
  assert.equal(freeModel('mixlayer','example'),false);
  assert.ok(localProviders({ROUTER_FREE_MIXLAYER_KEY:'dedicated'},false)
    .some(row => row.name === 'mixlayer' && row.base === 'https://mixlayer.ai/v1'));
  const gateway = localProviders({ROUTER_FREE_ORCAROUTER_KEY:'dedicated'},false).find(row => row.name === 'orcarouter');
  assert.equal(gateway.base,'https://api.orcarouter.ai/v1');
  const models = await discoverLocalModels({
    env:{}, providers:[gateway.name], cache:new Map(), now:1,
    async request(_,path) {
      if (path === 'models') return {data:[
        {id:'paid-free',pricing:{completion:'1'}},{id:'other-free'},{id:'orcarouter/free'},
      ]};
      return {choices:[{message:{role:'assistant',content:'Hi'}}]};
    },
  });
  assert.deepEqual(models,[{provider:'orcarouter',id:'orcarouter/free'},{provider:'orcarouter',id:'other-free'}]);
});

test('the listener closes on client exit and startup failure', limits, async () => {
  const {withTemporaryListener} = await import('../src/local-gateway.mjs');
  for (const fail of [false,true]) {
    const controller = new AbortController();
    const routes = [{id:'kilo-free',owned_by:'kilo',display_name:'kilo-auto/free'}];
    let catalog;
    const run = withTemporaryListener({routes,selectedModel:routes[0].id,options:{},controller},
      async ({server},{token}) => {
        catalog = server+'/api/models';
        const response = await fetch(catalog,{headers:{authorization:'Bearer '+token,connection:'close'}});
        assert.equal(response.status,200);
        assert.equal((await response.json()).data[0].id,'kilo-free');
        if (fail) throw new Error('client spawn failed');
        return 17;
      });
    if (fail) await assert.rejects(run,/client spawn failed/u);
    else assert.equal(await run,17);
    assert.ok(controller.signal.aborted);
    await assert.rejects(fetch(catalog));
  }
});

test('temporary launch uses a healthy local Router before the free-provider fallback', limits, async t => {
  const {createServer} = await import('node:http');
  const {once} = await import('node:events');
  const {mkdtemp,rm} = await import('node:fs/promises');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const {withSelectedNativeClientTarget} = await import('../src/client-configure.mjs');
  const directory = await mkdtemp(join(tmpdir(),'router-discovery-'));
  t.after(() => rm(directory,{recursive:true,force:true}));
  const requests = [];
  const server = createServer((request,response) => {
    requests.push(request.url);
    response.end('ok');
  });
  server.listen(0,'127.0.0.1');
  t.after(() => { server.close(); server.closeAllConnections(); });
  await once(server,'listening');
  const port = server.address().port;
  const target = await withSelectedNativeClientTarget({
    core:{config:{data_dir:directory}},env:{HOME:directory,ROUTER_PORT:String(port)},retainOnSuccess:false,
  },value => value,() => assert.fail('provider discovery must not run'));
  assert.equal(target.server,'http://127.0.0.1:'+port);
  assert.deepEqual(requests,['/api/health']);
});

test('Claude reminders stay in order and cannot introduce tools or per-turn effort', limits, async () => {
  const {translateRequest,ProtocolError} = await import('../src/protocols.mjs');
  const user = {role:'user',content:'question'};
  const reminder = {role:'system',content:[{type:'text',text:'reminder'}]};
  const translate = message => translateRequest({system:'setup',messages:[user,message]},'anthropic','chat');
  assert.deepEqual(translate(reminder).messages,[{role:'system',content:'setup'},user,reminder]);
  assert.throws(() => translate({...reminder,output_config:{effort:'low'}}),ProtocolError);
  assert.throws(() => translate({...reminder,content:[{type:'tool_use'}]}),ProtocolError);
});

test('temporary streams finish in the selected dialect and MCP discovery spends no tokens', limits, async () => {
  const {withTemporaryListener} = await import('../src/local-gateway.mjs');
  const sent = [];
  const routes = [{id:'kilo-free', owned_by:'kilo', display_name:'kilo-auto/free', async send(path,body) {
    assert.equal(body.metadata,undefined);
    assert.equal(body.safety_identifier,undefined);
    assert.ok(!JSON.stringify(body).includes('private-device'));
    sent.push([path,body.model]);
    const data = {object:'chat.completion.chunk', choices:[{index:0,delta:{content:'Hi'},finish_reason:'stop'}]};
    return new Response('data: '+JSON.stringify(data)+'\n\ndata: [DONE]\n\n').body;
  }}];
  await withTemporaryListener({routes, selectedModel:'kilo-free', options:{run_max_requests:3},
    controller:new AbortController()}, async ({server},{token}) => {
    const post = (path,body) => fetch(server+path, {
      method:'POST', headers:{authorization:'Bearer '+token}, body:JSON.stringify(body),
    });
    const rpc = method => post('/mcp',{jsonrpc:'2.0',id:1,method});
    assert.ok((await (await rpc('initialize')).json()).result.capabilities.tools);
    assert.equal((await rpc('notifications/initialized')).status,202);
    assert.equal((await (await rpc('tools/list')).json()).result.tools[0].name,'ask_router');
    assert.equal((await rpc('tools/call')).status,400);
    assert.equal(sent.length,0);
    const messages = [{role:'user',content:'hello'}];
    for (const [path,body,end] of [
      ['openai/v1/chat/completions',{messages},'[DONE]'],
      ['anthropic/v1/messages',{
        messages:[...messages,{role:'system',content:[{type:'text',text:'reminder',cache_control:{type:'ephemeral'}}]}],
        max_tokens:10,metadata:{user_id:'private-device'.repeat(10)},
        system:[{type:'text',text:'Test',cache_control:{type:'ephemeral'}}],
      },'message_stop'],
      ['codex/v1/responses',{input:'hello',store:false},'response.completed'],
    ]) {
      const response = await post('/api/services/'+path,{model:'kilo-free',stream:true,...body});
      assert.equal(response.status,200,path);
      const events = await response.text();
      assert.ok(events.includes('Hi') && events.includes(end),events);
    }
    assert.deepEqual(sent,Array(3).fill(['chat/completions','kilo-auto/free']));
  });
});

test('temporary listener authenticates before bounded Codex request decompression', limits, async () => {
  const {withTemporaryListener} = await import('../src/local-gateway.mjs');
  const zlib = await import('node:zlib');
  const sent = [];
  const routes = [{id:'kilo-free', owned_by:'kilo', display_name:'kilo-auto/free', async send(path,body) {
    sent.push([path,body.model]);
    return new Response(JSON.stringify({choices:[{message:{role:'assistant',content:'Hi'},finish_reason:'stop'}]})).body;
  }}];
  await withTemporaryListener({routes, selectedModel:'kilo-free', options:{run_max_requests:1},
    controller:new AbortController()}, async ({server},{token}) => {
    const path = '/api/services/codex/v1/responses';
    const post = (body,key=token,url=path) => fetch(server+url, {
      method:'POST', headers:{authorization:'Bearer '+key,'content-encoding':'zstd'},body,
    });
    assert.equal((await post('invalid','wrong')).status,401);
    assert.equal((await post('invalid',token,'/api/services/openai/v1/responses')).status,415);
    if (typeof zlib.zstdDecompressSync !== 'function') {
      assert.equal((await post('invalid')).status,415);
      return;
    }
    assert.equal((await post('invalid')).status,400);
    const body = JSON.stringify({model:'kilo-free',input:'hello',store:false});
    assert.equal((await post(zlib.zstdCompressSync(body))).status,200);
    assert.deepEqual(sent,[['chat/completions','kilo-auto/free']]);
  });
});

test('one probe per distinct free model, cached siblings and stable Gemini-safe selectors', limits, async () => {
  const {localSelector} = await import('../src/local-session.mjs');
  const calls = [];
  const input = {
    env:{}, providers:['kilo'], cache:new Map(), now:1,
    async request(_,path,body) {
      if (path === 'models') return {data:[
        {id:'x/y:free'},{id:'failed:free'},{id:'x-y:free'},{id:'x/y:free'},
        {id:'kilo-auto/free'},{id:'paid:free'},{id:'paid:free',pricing:{request:'1'}},
        {id:'limited:free'},{id:'after:free'},
      ]};
      calls.push(body.model);
      if (body.model === 'limited:free') throw Object.assign(new Error('quota'),{status:429});
      if (body.model === 'failed:free') return {choices:[]};
      return {choices:[{message:{role:'assistant',content:'Hi'}}]};
    },
  };
  const expected = ['kilo-auto/free','x/y:free','x-y:free'].map(id => ({provider:'kilo',id}));
  assert.deepEqual(await discoverLocalModels(input),expected);
  assert.deepEqual(await discoverLocalModels(input),expected);
  assert.deepEqual(calls,['kilo-auto/free','x/y:free','failed:free','x-y:free','limited:free']);
  const names = expected.map(({provider,id},index) => localSelector(provider,id,index));
  assert.equal(names[0],'kilo-free');
  assert.match(names[1],/^kilo-free-x-y-[0-9a-f]{12}$/u);
  assert.notEqual(names[1],names[2]);
  input.cache.set('kilo',{at:1,id:'kilo-auto/free'});
  assert.deepEqual(await discoverLocalModels(input),expected.slice(0,1));
  assert.equal(calls.length,5);
});

test('bare and --local discovery ignore stale server use and stopped managed state', limits, async t => {
  const {mkdtemp,mkdir,writeFile,readFile,rm} = await import('node:fs/promises');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const {withSelectedNativeClientTarget} = await import('../src/client-configure.mjs');
  const home = await mkdtemp(join(tmpdir(),'router-local-'));
  t.after(() => rm(home,{recursive:true,force:true}));
  const config = join(home,'.config','link-assistant-router');
  await mkdir(config,{recursive:true});
  const file = join(config,'server.json');
  const saved = JSON.stringify({server:'http://127.0.0.1:18080',token:'never-forward'});
  await writeFile(file,saved,{mode:0o600});
  await mkdir(join(home,'native-managed'));
  await writeFile(join(home,'native-managed','state.json'),'{}',{mode:0o600});
  const context = {core:{config:{data_dir:home}},env:{HOME:home,PATH:''},
    fetch:async () => new Response('unrelated',{status:404})};
  for (const local of [false,true]) {
    const value = await withSelectedNativeClientTarget({...context,options:{local}},
      () => assert.fail('stale server used'),() => 'disposable');
    assert.equal(value,'disposable');
  }
  assert.equal(await readFile(file,'utf8'),saved);
  const target = await withSelectedNativeClientTarget({...context,options:{server:'http://127.0.0.1:9999'}},
    value => value,() => assert.fail('explicit target replaced'));
  assert.equal(target.server,'http://127.0.0.1:9999');
  assert.equal(target.token,undefined);

  const {createServer} = await import('node:http');
  const {once} = await import('node:events');
  const listener = createServer();
  listener.listen(0,'127.0.0.1');
  await once(listener,'listening');
  t.after(() => listener.close());
  const port = String(listener.address().port);
  const server = 'http://127.0.0.1:'+port;
  context.env.ROUTER_PORT = port;
  context.fetch = async () => Response.json({status:'ok'});
  const discover = () => withSelectedNativeClientTarget({...context,options:{}},
    value => value,() => assert.fail('healthy local server missed'));
  const other = await discover();
  assert.equal(other.server,server);
  assert.equal(other.token,undefined);
  await writeFile(file,JSON.stringify({server,token:'matching-local-token'}));
  assert.equal((await discover()).token,'matching-local-token');
});

test('additional gateway catalogs need explicit free evidence for unqualified IDs', limits, async () => {
  const {localProviders} = await import('../src/local-session.mjs');
  const providers = localProviders({ROUTER_FREE_NAGAAI_KEY:'naga-only',ROUTER_FREE_NUMES_KEY:'numes-only',
    ROUTER_FREE_GONKABROKER_KEY:'gonka-only'},false);
  assert.equal(providers.find(row=>row.name==='naga-ac').key,'naga-only');
  assert.equal(providers.find(row=>row.name==='numes').base,'https://api.numes.ai/api/v1');
  const models = await discoverLocalModels({env:{},providers:['kilocode','gonkabroker','numes'],cache:new Map(),now:1,
    async request(_,path) {
      if (path === 'models') return {data:[
        {id:'unsafe'},{id:'free:free'},{id:'priced',isFree:true,pricing:{prompt:0,completion:1}},
        {id:'marked',isFree:true,pricing:{prompt:0,completion:'0'}},
      ]};
      return {choices:[{message:{role:'assistant',content:'hi'}}]};
    },
  });
  assert.deepEqual(models,[
    {provider:'kilocode',id:'free:free'},{provider:'kilocode',id:'marked'},
    {provider:'gonkabroker',id:'marked'},{provider:'numes',id:'free:free'},
  ]);
});

test('managed launch ignores saved and environment credentials bound to other URLs', {timeout:60000}, async t => {
  const {mkdtemp,mkdir,writeFile,readFile,rm} = await import('node:fs/promises');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const {withSelectedNativeClientTarget} = await import('../src/client-configure.mjs');
  const home = await mkdtemp(join(tmpdir(),'router-managed-'));
  t.after(() => rm(home,{recursive:true,force:true}));
  const config = join(home,'.config','link-assistant-router');
  await mkdir(config,{recursive:true});
  const file = join(config,'server.json');
  const saved = JSON.stringify({server:'http://127.0.0.1:18080',token:'saved-only'});
  await writeFile(file,saved,{mode:0o600});
  const env = {HOME:home,ROUTER_URL:'https://remote.invalid',LINK_ASSISTANT_ROUTER_TOKEN:'remote-only'};
  const context = {options:{managed:true},env,retainOnSuccess:false,
    core:{config:{data_dir:home,providers:[],accounts:[]}}};
  const target = await withSelectedNativeClientTarget(context,value => value,
    () => assert.fail('managed launch attempted free discovery'));
  assert.equal(target.source,'managed native Node server');
  assert.match(target.server,/^http:\/\/127\.0\.0\.1:\d+$/u);
  assert.equal(typeof target.token,'string');
  assert.notEqual(target.token,'remote-only');
  assert.notEqual(target.token,'saved-only');
  assert.equal(await readFile(file,'utf8'),saved);
  const state = JSON.parse(await readFile(join(home,'native-managed','state.json'),'utf8'));
  assert.equal(state.pid,null);
  assert.deepEqual(state.references,[]);
});
