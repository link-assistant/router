/** Disposable, authenticated inference listener shared by the JavaScript launch adapters. */
import {createServer} from 'node:http';
import {once} from 'node:events';
import {pipeline} from 'node:stream/promises';
import {createHash, randomUUID} from 'node:crypto';
import {join} from 'node:path';
import * as zlib from 'node:zlib';
import {clientCommandExists, clientFailure, clientPaths} from './client-files.mjs';
import {atomicWrite, readOptional} from './storage.mjs';
import {withAdvisoryFileLock} from './file-lock.mjs';
import {discoverLocalModels, localProviders, localSelector} from './local-session.mjs';
import {forwardedClientModel} from './client-launch-plan.mjs';
import {translateRequest, translateResponse, projectModels} from './protocols.mjs';
import {translateStream} from './streams.mjs';

export function automaticSession({options, env}) {
  if ([process.env, env].some(e => e.CI !== undefined || e.GITHUB_ACTIONS !== undefined)
    || env.ROUTER_FREE_PROVIDERS === '0' || options.managed || options.server
    || options.management_server || options.token || options.token_stdin || options.extend_global_config
    || options.reset_to_default_configuration
    || (!options.local && (env.LINK_ASSISTANT_ROUTER_URL || env.ROUTER_URL))
    || env.LINK_ASSISTANT_ROUTER_MANAGEMENT_URL
    || env.ROUTER_MANAGEMENT_URL || env.LINK_ASSISTANT_TOKEN || env.LINK_ASSISTANT_ROUTER_TOKEN) return false;
  return true;
}

async function boundedJSON(stream, limit = 16 << 20, compressed = false) {
  let size = 0;
  const chunks = [];
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > limit) throw clientFailure('Oversized message');
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  const json = compressed
    ? zlib.zstdDecompressSync(bytes,{maxOutputLength:Math.min(limit,bytes.length*200)})
    : bytes;
  return JSON.parse(json.toString('utf8'));
}

async function discover(context, signal) {
  const {options, env, invocation} = context;
  const fetch = context.fetch ?? globalThis.fetch;
  const {configHome,info} = clientPaths(options.client,{env,home:options.home,cwd:invocation.cwd});
  const providers = localProviders(env, info.client === 'cursor-agent');
  const routes = [];
  for (const {name, base, key} of providers) {
    const scope = createHash('sha256').update(key ?? '').digest('hex');
    const prefix = join(configHome,'link-assistant-router','free-providers',name+'-'+scope);
    const send = async (path, body, timeout, scopeSignal = signal) => {
      const headers = {'content-type':'application/json'};
      if (name === 'kilocode') headers['X-KILOCODE-EDITORNAME'] = 'Link.Assistant.Router';
      if (key) headers.authorization = 'Bearer '+key;
      const response = await fetch(base+'/'+path, {
        method:body ? 'POST' : 'GET', headers, redirect:'error', body:JSON.stringify(body),
        signal:AbortSignal.any([scopeSignal, AbortSignal.timeout(timeout)]),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw Object.assign(clientFailure('Free provider unavailable'),{status:response.status});
      }
      return response.body;
    };
    await withAdvisoryFileLock(prefix+'.lock', async () => {
      const path = prefix+'.json', cache = new Map(), now = Math.floor(Date.now()/1000);
      const source = await readOptional(path);
      if (source) {
        try { cache.set(name, JSON.parse(source)); } catch { /* expired */ }
      }
      const budget = AbortSignal.timeout(130000);
      let changed = false;
      const request = async (_, pathPart, body) => {
        if (!changed) await atomicWrite(path, JSON.stringify({at:now,id:null}));
        changed = true;
        const timeout = body ? (name === 'aihorde' ? 120000 : 20000) : 10000;
        const stream = await send(pathPart,body,timeout,AbortSignal.any([signal,budget]));
        return boundedJSON(stream,body ? 65536 : 8 << 20);
      };
      const models = await discoverLocalModels({env,providers:[name],cache,now,request});
      if (changed) await atomicWrite(path, JSON.stringify(cache.get(name)));
      for (const [index,model] of models.entries()) {
        routes.push({id:localSelector(name,model.id,index),owned_by:name,display_name:model.id,send});
      }
    }, {timeout:135000});
  }
  return routes;
}

const protocolByPath = new Map([
  ['/api/services/openai/v1/chat/completions','chat'],
  ['/api/services/qwen/v1/chat/completions','chat'],
  ['/api/services/anthropic/v1/messages','anthropic'],
  ['/api/services/codex/v1/responses','responses'],
  ['/api/services/openai/v1/responses','responses'],
  ['/mcp','mcp'],
]);
const fields = new Set(['model','messages','tools','tool_choice','parallel_tool_calls','max_tokens',
  'temperature','top_p','stop','response_format','reasoning_effort','stream','stream_options',
  'max_completion_tokens','seed','presence_penalty','frequency_penalty']);

export function localHandler({routes, token, selectedModel, options}) {
  let remaining = options.run_max_requests ?? Infinity;
  const expires = options.fixed_run_ttl ? Date.now() + (options.run_ttl_hours ?? 168)*3600000 : Infinity;
  return async (req, res) => {
    const json = (value, status = 200) => res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(value));
    const path = req.url.split('?')[0];
    const headers = req.headers;
    if (Date.now() >= expires || (headers.authorization !== 'Bearer '+token
      && headers['x-api-key'] !== token && headers['x-goog-api-key'] !== token)) return json({},401);
    if (req.method === 'GET' && path.endsWith('/models')) {
      if (path.includes('/gemini/')) return json({models:routes.map(r => ({name:'models/'+r.id}))});
      return json(projectModels(routes,path.includes('/anthropic/') ? 'anthropic' : 'chat'));
    }
    const gemini = /^\/api\/services\/gemini\/v1(?:beta)?\/models\/([^/:]+):(streamGenerateContent|generateContent)$/u.exec(path);
    const protocol = gemini ? 'gemini' : protocolByPath.get(path);
    if (req.method !== 'POST' || !protocol) return json({},404);
    const encoding = (headers['content-encoding'] ?? 'identity').toLowerCase();
    const compressed = encoding === 'zstd' && path === '/api/services/codex/v1/responses'
      && typeof zlib.zstdDecompressSync === 'function';
    if (encoding !== 'identity' && !compressed) return json({},415);
    let body;
    try { body = await boundedJSON(req,16 << 20,compressed); }
    catch { return json({},400); }
    const rpc = result => json({jsonrpc:'2.0',id:body.id,result});
    if (protocol === 'mcp') {
      if (body.method === 'initialize') return rpc({protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'link-assistant-router',version:'1'}});
      if (body.method === 'notifications/initialized') return res.writeHead(202).end();
      if (body.method === 'ping') return rpc({});
      if (body.method === 'tools/list') return rpc({tools:[{name:'ask_router',description:'Send a prompt to the free provider',
        inputSchema:{type:'object',properties:{prompt:{type:'string'}},required:['prompt']}}]});
      if (body.method !== 'tools/call' || body.params?.name !== 'ask_router'
        || typeof body.params.arguments?.prompt !== 'string') return json({},400);
    }
    const id = protocol === 'mcp' ? selectedModel : gemini?.[1] ?? body.model;
    const route = routes.find(row => row.id === id);
    if (!route) return json({},403);
    // Keep Claude's device/account/session identifier local. It can exceed
    // the Chat identifier limit and is never part of a free-provider request.
    if (protocol === 'anthropic') {
      if (typeof body.metadata?.user_id === 'string') delete body.metadata.user_id;
      for (const parts of [body.system,...(body.messages ?? []).map(message => message.content)]) {
        if (!Array.isArray(parts)) continue;
        for (const part of parts) if (part?.cache_control?.type === 'ephemeral') delete part.cache_control;
      }
    }
    const request = protocol === 'mcp'
      ? {model:route.display_name,messages:[{role:'user',content:body.params.arguments.prompt}]}
      : translateRequest(body,protocol,'chat',route.display_name);
    for (const key of Object.keys(request)) if (!fields.has(key)) delete request[key];
    request.stream = !gemini && protocol !== 'mcp' && body.stream === true;
    if (route.owned_by === 'aihorde') {
      if (protocol !== 'mcp') return json({},400);
      delete request.stream;
      request.max_tokens = 512;
    }
    if (remaining <= 0) return json({},429);
    remaining--;
    const upstream = await route.send('chat/completions',request,180000);
    if (request.stream) {
      res.writeHead(200,{'content-type':'text/event-stream'});
      return pipeline(protocol === 'chat' ? upstream : translateStream(upstream,'chat',protocol,id),res);
    }
    const reply = await boundedJSON(upstream);
    if (protocol === 'mcp') return rpc({content:[{type:'text',text:reply.choices[0].message.content}]});
    const result = translateResponse(reply,'chat',protocol,id);
    if (gemini?.[2] === 'streamGenerateContent') {
      return res.writeHead(200,{'content-type':'text/event-stream'}).end('data: '+JSON.stringify(result)+'\n\n');
    }
    return json(result);
  };
}

export async function withLocalSession(context, run) {
  const {options,env,invocation} = context;
  if ([process.env, env].some(e => e.CI !== undefined || e.GITHUB_ACTIONS !== undefined)
    || env.ROUTER_FREE_PROVIDERS === "0") throw clientFailure("Free providers disabled");
  const command = clientPaths(options.client,{env,cwd:invocation.cwd,home:options.home}).info.client;
  if (!await clientCommandExists(command,env)) throw clientFailure('Install '+command+' and add it to PATH');
  const controller = new AbortController();
  const signal = invocation.signal ? AbortSignal.any([invocation.signal,controller.signal]) : controller.signal;
  let routes = await discover(context,signal);
  if (!routes.length) throw clientFailure('No free model passed discovery. Use --server or retry after seven days.');
  const forwarded = command === 'cursor-agent' ? null : forwardedClientModel(options.client_args);
  const explicit = (options.model ?? forwarded)?.replace(/^link-assistant\//u,'');
  const selectedModel = explicit ?? routes[0].id;
  if (explicit || options.pick_model) {
    const allowed = [selectedModel, ...(options.allowed_models ?? [])];
    if (allowed.some(id => !routes.some(r => r.id === id))) throw clientFailure('Unavailable temporary model');
    routes = routes.filter(row => allowed.includes(row.id));
  }
  return withTemporaryListener({routes,selectedModel,options,controller},run);
}

export async function withTemporaryListener({routes,selectedModel,options,controller},run) {
  const token = 'la_sk_'+randomUUID().replaceAll('-','');
  const handler = localHandler({routes,token,selectedModel,options});
  const server = createServer((req,res) => handler(req,res).catch(() => {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  }));
  try {
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const catalog = routes.map(({id,owned_by,display_name}) => ({id,owned_by,display_name}));
    return await run({server:'http://127.0.0.1:'+server.address().port},{selectedModel,token,catalog});
  } finally {
    controller.abort();
    await new Promise(resolve => {server.close(resolve);server.closeAllConnections();});
  }
}
