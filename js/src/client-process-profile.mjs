/** Private Router-owned profiles; caller profile contents and credentials are never copied. */
import {mkdtemp,mkdir,chmod,lstat,rm,realpath,readdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';import {tmpdir} from 'node:os';import {randomUUID} from 'node:crypto';
import {clientPaths,clientFailure,clientObject,optionalClientText} from './client-files.mjs';
import {requireNativePath,readNativeText} from './operation-input.mjs';
import {withNativeFileLock,atomicWrite} from './storage.mjs';
import {setupClientJSON} from './client-json.mjs';import {setupPersistentClient} from './client-persistent.mjs';import {parseClientTomlSource} from './client-toml-cst.mjs';
import {usableProcessModels,codexProcessCatalog,codexProcessOverrides,claudeProcessSettings,claudeProcessEnvironment,claudeProcessPrivacyWarnings} from './client-process-settings.mjs';
export function processExtendsUserConfiguration(client,options={}){
 if(options.isolated_config)return false;if(client==='claude')return options.extend_global_config===true;return ['codex','grok'].includes(client);
}
async function prepare(context,directory,extendsUser){
 const {options={},env={},cwd=process.cwd(),token,backendBaseURL=null,selectedModel=null,oneShot=false}=context,origin=normalizeManagedOrigin(context.origin),info=clientPaths(context.client,{home:options.home,env,cwd}).info,models=context.local?context.catalog:usableProcessModels(info.client,context.catalog),paths=clientPaths(info.client,{home:directory,env:{HOME:directory},cwd}),environment=clientProcessEnvironment(env),prefix=[],notes=[];
 if(typeof token!=='string'||!token.startsWith('la_sk_')||token.includes('\0'))throw clientFailure('Prepared process credential requires a Router token');
 if(!context.local&&info.client==='cursor-agent')throw clientFailure('Cursor process routing is unsupported');
 if(!extendsUser){if(info.client==='claude')environment.CLAUDE_CONFIG_DIR=directory;else if(info.client==='gemini'){environment.HOME=directory;environment.GEMINI_CLI_HOME=directory;if(oneShot)environment.GEMINI_CLI_TRUST_WORKSPACE='true';}else if(info.client==='opencode'){environment.OPENCODE_CONFIG=paths.config;environment.OPENCODE_CONFIG_DIR=resolve(paths.config,'..');}else{environment.HOME=directory;delete environment.CODEX_HOME;delete environment.QWEN_HOME;}}
 if(info.token)environment[info.token]=token;if(info.base)environment[info.base]=origin+info.suffix;
 if(context.caCert){await readNativeText(context.caCert,{cwd,maxBytes:1048576});environment.NODE_EXTRA_CA_CERTS=resolve(cwd,context.caCert);}
 if(context.local){
  Object.assign(environment,{HOME:directory,USERPROFILE:directory,XDG_CONFIG_HOME:join(directory,'.config'),XDG_DATA_HOME:join(directory,'.local/share'),XDG_CACHE_HOME:join(directory,'.cache'),XDG_STATE_HOME:join(directory,'.local/state')});
  for(const name of ['CURSOR_CONFIG_DIR','GROK_HOME','GOOGLE_API_KEY','GOOGLE_GENAI_USE_VERTEXAI','GOOGLE_GENAI_USE_GCA','OPENCODE_CONFIG_CONTENT','OPENROUTER_API_KEY','CLAUDE_CODE_USE_BEDROCK','CLAUDE_CODE_USE_VERTEX','CLAUDE_CODE_USE_FOUNDRY','CLAUDE_CODE_OAUTH_TOKEN'])delete environment[name];
 }
 if(context.local&&info.client==='cursor-agent'){
  delete environment.CURSOR_DATA_DIR;
  await atomicWrite(join(directory,'.cursor/mcp.json'),JSON.stringify({mcpServers:{'link-assistant':{type:'http',url:origin+'/mcp',headers:{Authorization:'Bearer '+token}}}}));
  notes.push('Cursor uses its native login. Use ask_router for temporary Router inference.');
 }else if(context.local&&info.client==='grok'){
  const model=JSON.stringify(selectedModel);
  await atomicWrite(join(directory,'.grok/config.toml'),[
   '[model.'+model+']','model = '+model,'base_url = '+JSON.stringify(origin+info.suffix),'api_key = '+JSON.stringify(token),
   'api_backend = "chat_completions"','[models]','session_summary = '+model,'image_description = '+model,'[features]','remote_fetch = false','',
  ].join('\n'));
 }else if(context.local&&info.client==='claude'){
  Object.assign(environment,claudeProcessEnvironment({},models,selectedModel));
  // The temporary Chat route cannot apply Anthropic context edits or replay signed thinking.
  environment.CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS='1';
  environment.CLAUDE_CODE_DISABLE_THINKING='1';
  for(const name of ['ANTHROPIC_MODEL','CLAUDE_CODE_SUBAGENT_MODEL','ANTHROPIC_DEFAULT_OPUS_MODEL','ANTHROPIC_DEFAULT_SONNET_MODEL','ANTHROPIC_DEFAULT_HAIKU_MODEL'])environment[name]=selectedModel;
  prefix.push('--settings',JSON.stringify({verbose:true,modelPicker:{replaceBuiltInOptions:true,options:models.map(({id})=>({model:id,label:id}))}}));
 }else if(context.local&&info.client==='codex'){
  const catalog=join(directory,'router-codex-models.json');
  await atomicWrite(catalog,JSON.stringify(codexProcessCatalog(models,null,selectedModel).document));
  await atomicWrite(paths.config,['model_provider = "link-assistant"','model_catalog_json = '+JSON.stringify(catalog),
   '[model_providers.link-assistant]','name = "Link.Assistant"','base_url = '+JSON.stringify(origin+info.suffix),
   'env_key = "LINK_ASSISTANT_TOKEN"','wire_api = "responses"','supports_websockets = false',''].join('\n'));
  delete environment.CODEX_ACCESS_TOKEN;delete environment.OPENAI_API_KEY;
 }else if(info.client==='claude'){
  const settings=extendsUser?clientPaths('claude',{home:options.home,env,cwd}).config:join(directory,'settings.json'),source=await optionalClientText(settings),saved=source===null?null:clientObject(source).model;
  if(saved!==undefined&&saved!==null&&typeof saved!=='string')throw clientFailure('Saved Claude model must be a string');Object.assign(environment,claudeProcessEnvironment(env,models,selectedModel,saved??null));notes.push(...claudeProcessPrivacyWarnings(env));prefix.push('--settings',JSON.stringify(claudeProcessSettings(models)));
 }else if(info.client==='codex'){
  const current=options.isolated_config?null:await optionalClientText(clientPaths('codex',{home:options.home,env,cwd}).config),document=current===null?{}:parseClientTomlSource(current),effort=document.model_reasoning_effort??null;if(effort!==null&&typeof effort!=='string')throw clientFailure('Configured Codex reasoning effort must be a string');
  const catalog=codexProcessCatalog(models,effort,selectedModel),path=join(directory,'router-codex-models.json');await atomicWrite(path,JSON.stringify(catalog.document)+'\n');if(catalog.omitted.length)notes.push('omitted inconsistent Codex reasoning metadata: '+catalog.omitted.join(', '));
  const backend=backendBaseURL??origin+'/api/services/codex/backend-api';if(options.isolated_config)await setupPersistentClient(paths,origin+info.suffix,models,{backendBaseURL:backend,model:selectedModel});prefix.push(...codexProcessOverrides(origin,backend,path,'link-assistant-run-'+randomUUID().replaceAll('-',''),models,selectedModel));
  const alias='at-'+token.slice(6);environment.CODEX_ACCESS_TOKEN=alias;environment.CODEX_CONNECTORS_TOKEN=alias;environment.CODEX_AUTHAPI_BASE_URL=origin+'/api/services/codex';
 }else if(info.client==='gemini'){await atomicWrite(paths.config,JSON.stringify({security:{auth:{selectedType:'gemini-api-key'}}})+'\n');environment.GEMINI_DEFAULT_AUTH_TYPE='gemini-api-key';}
 else if(info.client==='pi'){
  environment.PI_CODING_AGENT_DIR=resolve(paths.config,'..');
  await atomicWrite(paths.config,JSON.stringify({providers:{'link-assistant':{baseUrl:origin+info.suffix,api:'openai-completions',apiKey:'$'+info.token,models:models.map(({id})=>({id}))}}})+'\n');
  prefix.push('--provider','link-assistant');
 }else if(info.client==='agy'){
  environment.AGY_CLI_DISABLE_AUTO_UPDATE='true';
  prefix.push('--settings',JSON.stringify({modelProvider:'gemini',customModelsConfig:{customModels:Object.fromEntries(models.map(({id})=>[id,{modelName:id,toolFormatterType:'TOOL_FORMATTER_TYPE_NONE'}]))}}));
 }else if(['opencode','agent','qwen'].includes(info.client)){
  await setupClientJSON(paths,origin+info.suffix,models);if(['opencode','agent'].includes(info.client)&&selectedModel){const document=clientObject(await optionalClientText(paths.config));document.model=selectedModel.includes('/')?selectedModel:'link-assistant/'+selectedModel;await atomicWrite(paths.config,JSON.stringify(document)+'\n');}
  if(info.client==='agent')environment.LINK_ASSISTANT_AGENT_CONFIG_CONTENT=await readNativeText(paths.config,{maxBytes:8388608});if(info.client==='qwen'){environment.OPENAI_API_KEY=token;environment.OPENAI_BASE_URL=origin+info.suffix;if(selectedModel)environment.OPENAI_MODEL=selectedModel;}
 }
 return {command:info.client,argsPrefix:prefix,env:environment,cwd:resolve(cwd),directory,extendsUser,notes};
}
async function disposableTreeBudget(directory){
 let count=0;const visit=async(path,depth)=>{if(++count>10000||depth>32)throw clientFailure('Disposable profile exceeds cleanup entry/depth budget; retained for explicit cleanup');const item=await lstat(path);if(item.isDirectory())for(const name of await readdir(path))await visit(join(path,name),depth+1);};await visit(directory,0);
}
export async function withClientProcessProfile(context,operation){
 const options=context.options??{},cwd=context.cwd??process.cwd(),normal=clientPaths(context.client,{home:options.home,env:context.env,cwd}),client=normal.info.client,extendsUser=processExtendsUserConfiguration(client,options),persistent=!options.isolated_config&&!extendsUser;
 if(options.reset_to_default_configuration&&(client!=='claude'||!persistent))throw clientFailure('Reset requires the persistent Router-owned Claude profile');
 if(!context.local&&client==='cursor-agent')throw clientFailure('Cursor process routing is unsupported');
 const run=async(directory)=>operation(await prepare({...context,client},directory,extendsUser));
 if(persistent&&client==='claude'){const directory=join(normal.configHome,'link-assistant-router','clients',client,'home');return withClaudeProcessSession({configHome:normal.configHome,reset:options.reset_to_default_configuration===true,checkpoint:context.checkpoint},directory,async lease=>{const profile=await prepare({...context,client},directory,extendsUser);if(lease.backup)profile.notes.push('Router-owned Claude settings reset; verified backup: '+lease.backup);profile.commitLaunch=lease.commitLaunch;return operation(profile);});}
 if(persistent){const directory=join(normal.configHome,'link-assistant-router','clients',client,'home');await requireNativePath(directory);await mkdir(directory,{recursive:true,mode:0o700});await chmod(directory,0o700);return withNativeFileLock(directory,()=>run(directory),1000);}
 const base=context.temporaryRoot===undefined?await realpath(tmpdir()):resolve(context.temporaryRoot);await requireNativePath(base);const directory=await mkdtemp(join(base,'router-client-'+client+'-'));await chmod(directory,0o700);const original=await lstat(directory);
 try{return await run(directory);}finally{const current=await lstat(directory);await requireNativePath(directory);if(!current.isDirectory()||current.dev!==original.dev||current.ino!==original.ino)throw clientFailure('Disposable client profile identity changed; replacement preserved');await disposableTreeBudget(directory);await rm(directory,{recursive:true,force:true,maxRetries:2,retryDelay:100});}
}

import {normalizeManagedOrigin} from './managed-server.mjs';

export function clientProcessEnvironment(env){const result={...env};for(const key of Object.keys(result))if(/^ROUTER_FREE_.*_KEY$/iu.test(key))delete result[key];delete result.LINK_ASSISTANT_ROUTER_TOKEN;delete result.LINK_ASSISTANT_TOKEN;delete result.TOKEN_SECRET;return result;}

import {withClaudeProcessSession} from './claude-process-session.mjs';
