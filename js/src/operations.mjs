/** Native operation dispatcher. This module never resolves or spawns a Rust executable. */
import { readFileSync } from 'node:fs';
import {executeCredentialOperation,credentialWithdrawal} from './credential-operations.mjs';
import {readNativeText} from './operation-input.mjs';
import {readTokenImportSource,importTokenRecords} from './token-import.mjs';
import { executeResourceOperation, supportedResourceOperations } from './resources.mjs';
import { executeAuthOperation } from './oauth.mjs';
import {CodexLogin} from './codex-login.mjs';
import {nativeCredentialStatus} from './auth-service.mjs';
import {nativeConfigOptions} from './config.mjs';
import {parseProviderImport} from './provider-manifest.mjs';
import {provisionLocalProvider,importLocalProviders} from './provider-provision.mjs';
import {parsePauseUntil} from './remote-operations.mjs';
import {clientIntegrations} from './client-files.mjs';
import {nativeClientStatus} from './client-status.mjs';
import {setupNativeClient,removeNativeClient} from './client-setup.mjs';
import { executeManagedOperation, supportedManagedOperations, selectedManagedTarget } from './managed-server.mjs';
import { executeRemoteOperation, remoteStateFamilies } from './remote-operations.mjs';
import { tokenIssueCliFields } from './tokens.mjs';
import Ajv2020 from 'ajv/dist/2020.js';

export const catalog = JSON.parse(readFileSync(new URL('../catalog.json', import.meta.url), 'utf8'));
export const version = catalog.version;
const sharedOptions = new Set(catalog.operations.find(operation=>operation.name==='version').options.map(option=>option.name));
export const operationNames = Object.freeze(catalog.operations.map(operation => operation.name));
const camel = value => value.replace(/[-_]([a-z])/g, (_, letter) => letter.toUpperCase());
const snake = value => value.replace(/[A-Z]/g, letter => '_' + letter.toLowerCase()).replaceAll('-', '_');
const validators = new Map();
const ajv = new Ajv2020({ strict: true, allowUnionTypes: true, validateFormats: false });

export class NativeRouterError extends Error {
  constructor(message, { code = 'operation', result = null, cause } = {}) {
    super(message, { cause });
    this.name = 'NativeRouterError'; this.code = code; this.result = result;
    this.exitCode = result?.exit_code ?? null; this.stderr = result?.diagnostics.join('\n') ?? '';
  }
}
export function validateNativeResult(name, result) {
  if (!validators.has(name)) {
    const schema = JSON.parse(readFileSync(new URL(`../schemas/${name.replaceAll('.', '-')}.v1.json`, import.meta.url), 'utf8'));
    validators.set(name, ajv.compile(schema));
  }
  if (!validators.get(name)(result)) throw new NativeRouterError(`Invalid ${name} contract: ${ajv.errorsText(validators.get(name).errors)}`, { code: 'schema', result });
  return result;
}
export function operationResult(name, data, diagnostics = [], exitCode = 0) {
  return validateNativeResult(name, {
    schema: `link-assistant-router/${name.replaceAll('.', '-')}/v1`, operation: name,
    success: exitCode === 0, exit_code: exitCode, data, diagnostics,
  });
}
const output = (...lines) => ({ output: lines });
// with.v1 temporary-launch data is exactly the child status and captured streams;
// the direct launch API keeps its signal and note lines for local callers.
const withContractData = ({client_exit_code, stdout, stderr}) => ({client_exit_code, stdout, stderr});
const unsupported = message => { throw new NativeRouterError(message, { code: 'unsupported' }); };
export const nativeOperationSupport = Object.freeze({
  ...Object.fromEntries(Object.entries(supportedResourceOperations).map(([name, support]) => [name, support.status])),
  ...Object.fromEntries(Object.keys(supportedManagedOperations).map(name => [name, 'partial'])),
  'auth.import': 'partial', 'auth.claude': 'partial', 'auth.codex': 'partial', 'auth.clear':'partial','auth.gh':'partial',
  version: 'implemented', contracts: 'implemented', configure:'partial',with:'partial',
  'accounts.list': 'partial', 'accounts.pause': 'partial', 'accounts.resume': 'partial', 'accounts.policy': 'partial',
  'tokens.issue': 'partial', 'tokens.list': 'partial', 'tokens.show': 'partial', 'tokens.revoke': 'partial',
  'tokens.import': 'partial', 'tokens.expire': 'partial', 'tokens.rotate': 'partial', 'tokens.recover-admin': 'partial',
  'providers.list': 'partial', 'providers.show': 'partial', 'providers.add': 'partial', 'providers.remove': 'partial',
  'providers.import': 'partial', 'models.explain': 'partial', serve: 'partial', doctor: 'partial', 'auth.status': 'partial',
  'clients.list':'partial','clients.show':'partial','clients.setup':'partial','clients.remove':'partial',
});
function normalizeOptions(operation, options) {
  const allowed = new Map(operation.options.map(option => [snake(option.name), option]));
  const normalized = {};
  for (const [key, value] of Object.entries(options)) {
    if (value === undefined || value === null) continue;
    const name = snake(key), option = allowed.get(name);
    if (!option) throw new NativeRouterError(`Unknown ${operation.name} option: ${key}`, { code: 'options' });
    // logs --token-id selects a hashed directory, never a bearer credential.
    if (option.secret && !(operation.name.startsWith('logs.') && name==='token')) throw new NativeRouterError(`${key} is secret; use invocation env or stdin`, { code: 'secret-argv' });
    if (option.boolean && typeof value !== 'boolean') throw new NativeRouterError(`${key} must be boolean`, { code: 'options' });
    normalized[name] = value;
  }
  for (const option of operation.options) if (option.required && normalized[option.name] === undefined)
    throw new NativeRouterError(`Missing ${operation.name} option: ${camel(option.name)}`, { code: 'options' });
  return normalized;
}
function localOnly(options, accepted = []) {
  const consumed = new Set(['local', ...nativeConfigOptions, ...accepted]);
  for (const [name, value] of Object.entries(options)) {
    if (value === false) continue;
    if (!consumed.has(name)) unsupported(`Native local operation does not support ${name}; configure the native runtime explicitly or use the Rust wrapper`);
  }
}
function redactedProvider(provider) {
  return {
    name: provider.name, kind: provider.kind ?? 'openai-compatible', base_url: provider.base_url,
    models: provider.models ?? [], supported_clients: provider.supported_clients ?? [],
    has_encrypted_api_key: Boolean(provider.has_encrypted_api_key ?? provider.api_key),
    enabled: provider.enabled !== false, intermediary_risk_acknowledged: Boolean(provider.intermediary_risk_acknowledged),
    unsupported_clients: provider.unsupported_clients ?? [],
    ...Object.fromEntries(['api_key_env', 'default_model', 'subscriber_id'].filter(key => provider[key] !== undefined).map(key => [key, provider[key]])),
  };
}
function tokenOptions(options) {
  const result = {};
  for (const key of ['ttl_hours', 'max_requests', 'max_tokens', 'rate_limit_per_minute']) {
    if (options[key] === undefined) continue;
    const number = Number(options[key]);
    if (!Number.isSafeInteger(number) || number < 0 || (key === 'ttl_hours' && number === 0))
      throw new NativeRouterError(`${key} must be a positive safe integer (limits may be zero)`, { code: 'options' });
    result[key] = number;
  }
  for (const key of ['label', 'account']) if (options[key] !== undefined) result[key] = options[key];
  if (options.admin) result.scope = 'admin';
  if (options.github_repo) result.github_repos = Array.isArray(options.github_repo) ? options.github_repo : [options.github_repo];
  if (options.allowed_model) result.model_policy = { allowed_models: Array.isArray(options.allowed_model) ? options.allowed_model : [options.allowed_model] };
  return result;
}
const find = (records, key, value) => {
  const record = records.find(record => record[key] === value);
  if (!record) throw new NativeRouterError(`Unknown ${key}: ${value}`, { code: 'not-found' });
  return record;
};
async function runtimeFor(router) {
  router.corePromise ??= router.options.core ? Promise.resolve(router.options.core)
    : import('./core.mjs').then(({ createRouterCore }) => createRouterCore(router.options));
  return router.corePromise;
}
async function dispatch(router, name, options, invocation) {
  if (name === 'version') { localOnly(options); return { version, source_commit: 'unknown' }; }
  if (name === 'contracts') { localOnly(options); return catalog; }
  const env = {...(router.options.env ?? process.env),...(invocation.env ?? {})};
  if(['clients.list','clients.show'].includes(name)) {
    for(const key of Object.keys(options)) if(!['home','local',...(name==='clients.show' ? ['client'] : [])].includes(key)) unsupported(`Client observation does not consume ${key}`);
    if(invocation.deadlineMs!==undefined || invocation.maxOutputBytes!==undefined) unsupported('Client observation does not yet implement invocation deadline/output limits');
    const context={home:options.home,env,cwd:invocation.cwd};
    if(name==='clients.show') {
      const row=await nativeClientStatus(options.client,context);
      if(row.unreadable) {const error=new NativeRouterError(row.unreadable,{code:'client'});error.data=row;throw error;}return row;
    }
    const rows=[];for(const client of clientIntegrations) rows.push(await nativeClientStatus(client.client,context));
    if(rows.some(row=>row.unreadable || row.conflicts.some(key=>key.endsWith(':invalid')))) {
      const error=new NativeRouterError('One or more client configurations could not be read',{code:'client'});error.data=rows;throw error;
    }
    return rows;
  }
  if(['auth.status','auth.clear','auth.gh'].includes(name) || credentialWithdrawal(name,options)) {
    const target=await selectedManagedTarget({name,options,config:router.options.config,env,cwd:invocation.cwd});
    if(target) {
      if(credentialWithdrawal(name,options))unsupported('Credential withdrawal removes local files and cannot clear a selected remote deployment; pass local to act on this machine');
      return executeRemoteOperation({name,options,invocation,target,fetch:router.options.fetch});
    }
    const accepted=name==='auth.status' ? ['clear_all','yes'] : name==='auth.clear' ? ['provider','all','yes'] : name==='auth.gh' ? ['from_gh_config','token_stdin','status','clear'] : ['clear','home'];
    localOnly(options,accepted);
    const inherited=router.options.core ?? (router.corePromise ? await router.corePromise : undefined);
    return executeCredentialOperation({name,options,invocation,routerOptions:{...router.options,...(inherited ? {core:inherited}:{})},env});
  }
  if (remoteStateFamilies.has(name.split('.')[0])) {
    const target = await selectedManagedTarget({name,options,config:router.options.config,env,cwd:invocation.cwd});
    if (target) return executeRemoteOperation({name,options,invocation,target,fetch:router.options.fetch});
  }
  if (!nativeOperationSupport[name]) unsupported(`Native operation ${name} is not implemented in this draft; use the explicit Rust Router wrapper`);
  for (const key of ['deadlineMs','maxOutputBytes']) if (invocation[key] !== undefined && name !== 'auth.codex' && !(name==='with'&&!options.global&&!options.undo)) unsupported(`Native local per-invocation ${key} requires operation cancellation and output accounting`);
  const configOverrides = Object.fromEntries(Object.entries(options).filter(([key])=>sharedOptions.has(key)));
  for (const key of Object.keys(configOverrides)) if (!nativeConfigOptions.has(key)) unsupported(`Native configuration does not implement ${key}`);
  if(name==='with'&&!options.global&&!options.undo)requestNativeRunModelPolicy(options.client,options);
  const secretMode = name === 'serve' ? 'generate' : /^(tokens|providers|clients)\./.test(name) ? 'read' : undefined;
  if (secretMode && !router.options.core) {
    const {loadConfig} = await import('./config.mjs');
    const config = await loadConfig({...router.options,env,secretMode,config:{...router.options.config,...configOverrides}});
    if (config.token_secret) configOverrides.token_secret = config.token_secret;
    if (!router.corePromise && !invocation.env && !options.token_secret && config.token_secret) {
      router.corePromise = import('./core.mjs').then(({createRouterCore}) => createRouterCore({...router.options,secretMode}));
    }
  }
  const baseCore = await runtimeFor(router);let core = baseCore;
  if (Object.keys(configOverrides).length || invocation.env || invocation.cwd) {
    if (!baseCore.withConfig) unsupported('Injected runtime cannot apply an operation context');
    core = (await (await import('./core.mjs')).createOperationContext(baseCore,{configOverrides,env,cwd:invocation.cwd,signal:invocation.signal})).core;
  }
  if (invocation.signal?.aborted) throw new NativeRouterError('Operation cancelled',{code:'cancelled'});
  if(['configure','with'].includes(name)){localOnly(options,['client','all','undo','global','server','management_server','managed','token','token_stdin','ttl_hours','client_args',...(name==='with'?['non_interactive','interactive','extend_global_config','isolated_config','reset_to_default_configuration','yes','pick_model','model','allowed_models','allow_model_substitution','label','run_ttl_hours','fixed_run_ttl','run_max_requests']:[])]);if(name==='with'&&!options.global&&!options.undo){try{return withContractData(await executeNativeConfigure({name,options,invocation,core,env,fetch:router.options.fetch}));}catch(error){if(Number.isInteger(error?.data?.client_exit_code))error.data=withContractData(error.data);throw error;}}return executeNativeConfigure({name,options,invocation,core,env,fetch:router.options.fetch});}
  if(['clients.setup','clients.remove'].includes(name)) {
    localOnly(options,name==='clients.setup' ? ['client','token','token_stdin','base_url','management_server','ttl_hours'] : ['client','revoke_supplied','force']);
    return (name==='clients.setup' ? setupNativeClient : removeNativeClient)({options,invocation,core,env,fetch:router.options.fetch});
  }
  if (supportedManagedOperations[name]) return executeManagedOperation({ name, options, invocation, core, config: core.config, env, routerOptions: router.options });
  if (['auth.import', 'auth.claude', 'auth.codex'].includes(name)) {
    const accepted = name === 'auth.import' ? ['provider', 'dir', 'home', 'if_absent', 'snapshot', 'follow']
      : name === 'auth.claude' ? ['home', 'code', 'flow', 'mode', 'from_claude_home'] : ['home', 'from_codex_home'];
    localOnly(options, [...accepted,...(name === 'auth.codex' ? ['flow','port'] : [])]);
    if (name === 'auth.codex' && !options.from_codex_home) {
      const login = await CodexLogin.begin({home:core.config.codex_home ?? env.CODEX_HOME ?? (await import('node:path')).join(core.config.data_dir,'codex'),manager:core.oauth,clock:core.clock,dataDir:core.config.data_dir,flow:options.flow,port:options.port,signal:invocation.signal,...(invocation.deadlineMs !== undefined ? {timeoutMs:invocation.deadlineMs} : {}),...router.options.oauth});
      invocation.onProgress?.(`Open this URL:\n${login.authorizationURL()}${login.userCode ? `\nEnter this one-time code:\n${login.userCode}` : ''}`);
      try {await login.wait();return output(`Codex authorization saved in ${login.home}`);}finally {await login.cancel();}
    }
    if (options.follow && options.snapshot) throw new NativeRouterError('follow and snapshot cannot be combined', { code: 'options' });
    const data = await executeAuthOperation({ name, options, core, config: core.config, env, fetch: router.options.fetch,
      clockSeconds: core.clock, oauth: router.options.oauth });
    return name !== 'auth.import' && data.results ? output(`${name.slice(5)} credential ${data.results[0].outcome}.`) : data;
  }
  if (supportedResourceOperations[name]) {
    localOnly(options, name.startsWith('logs.') ? ['correlation_id', 'token'] : name === 'tls.generate' ? ['dns'] : []);
    return executeResourceOperation({ name, options, invocation, core, config: core.config });
  }
  if (name === 'accounts.list') {
    localOnly(options); return { accounts: (await core.accounts.list()).map(account => ({
      name: account.name, healthy: account.healthy ?? !account.paused,
      paused: Boolean(account.limits?.pause && (account.limits.pause.until_unix == null || account.limits.pause.until_unix > core.clock())),
      ...(account.policy ? { routing_policy: account.policy } : {}),
      ...(account.limits?.pause ? { pause: account.limits.pause } : {}),
    })) };
  }
  if (name === 'accounts.pause') {
    localOnly(options, ['name', 'reason', 'until']);
    const until=options.until!==undefined ? parsePauseUntil(options.until,core.clock()) : undefined;
    await core.accounts.pause(options.name, { reason: options.reason, until_unix: until });
    return output(`Paused account ${options.name}`);
  }
  if (name === 'accounts.resume') {
    localOnly(options, ['name']); await core.accounts.resume(options.name); return output(`Resumed account ${options.name}`);
  }
  if (name === 'accounts.policy') {
    localOnly(options, ['name', 'file']);
    if (options.file) {
      const policy = JSON.parse(await readNativeText(options.file,{cwd:invocation.cwd}));
      // The canonical result schema validates policy before any state change.
      operationResult(name, policy);
      await core.accounts.policy(options.name, policy);
    }
    const account = find(await core.accounts.list(), 'name', options.name);
    return account.policy ?? account.routing_policy ?? {};
  }
  if (name.startsWith('tokens.')) {
    const tokens = core.tokens;
    if (name === 'tokens.import') {
      localOnly(options, ['from','ids','dry_run','replace']);
      const source=await readTokenImportSource(options.from,{cwd:invocation.cwd,validateRecord:record=>operationResult('tokens.show',record)});
      const report=await importTokenRecords({source,store:tokens.store,options,dataDir:core.config.data_dir,clock:core.clock});
      if (report.conflicts.length || report.missing_from_source.length) {
        const error = new NativeRouterError('Token import has unresolved conflicts or missing requested IDs', { code: 'import-conflict' });
        error.data = report; error.exitCode = 2; throw error;
      }
      return report;
    }
    if (name === 'tokens.list') { localOnly(options); return await tokens.list(); }
    if (name === 'tokens.show') { localOnly(options, ['id']); return find(await tokens.list(), 'id', options.id); }
    if (['tokens.revoke', 'tokens.expire'].includes(name)) {
      localOnly(options, ['id']); find(await tokens.list(), 'id', options.id);
      await tokens[name.split('.')[1]](options.id); return output(`${name.split('.')[1]}: ${options.id}`);
    }
    const allowed = ['ttl_hours', 'label', 'account', 'max_requests', 'max_tokens', 'rate_limit_per_minute', 'admin', 'github_repo', 'allowed_model'];
    if (name === 'tokens.issue') {
      localOnly(options, [...allowed, 'client', 'budget_usd', 'budget_reset']);
      const fields = tokenIssueCliFields(options);
      const input = {...tokenOptions(options), ...fields};
      if (fields.client_kind) Object.assign(input, {account: 'primary', principal_id: 'primary'});
      const issued = await tokens.issue(input); return { token: issued.token };
    }
    if (name === 'tokens.rotate') {
      localOnly(options, ['id', ...allowed]); find(await tokens.list(), 'id', options.id);
      const issued = await tokens.rotate(options.id, tokenOptions(options)); return { token: issued.token };
    }
    if (name === 'tokens.recover-admin') {
      localOnly(options, ['ttl_hours', 'label', 'revoke_others']);
      const admins = (await tokens.list()).filter(record => record.scope === 'admin' && !record.revoked);
      const issued = await tokens.issue(tokenOptions({ ttl_hours: options.ttl_hours, label: options.label ?? 'recovered-admin', admin: true }));
      const revoked = [];
      if (options.revoke_others) for (const record of admins) { await tokens.revoke(record.id); revoked.push(record.id); }
      return { recovered: true, token: issued.token, token_id: issued.id, retained_admins: options.revoke_others ? 0 : admins.length, revoked };
    }
  }
  if (name.startsWith('providers.')) {
    const providers = core.providers;
    if (name === 'providers.list') { localOnly(options); return (await providers.list()).map(redactedProvider); }
    if (name === 'providers.show') { localOnly(options, ['name']); return redactedProvider(find(await providers.list(), 'name', options.name)); }
    if (name === 'providers.remove') {
      localOnly(options, ['name']); find(await providers.list(), 'name', options.name); await providers.remove(options.name); return output(`Removed provider ${options.name}`);
    }
    if (name === 'providers.add') {
      localOnly(options, ['name', 'kind', 'base_url', 'model', 'models', 'supported_clients', 'api_key_env', 'api_key_stdin', 'enabled', 'if_absent']);
      const models = Array.isArray(options.models) ? options.models : options.models ? [options.models] : options.model ? [options.model] : [];
      const apiKey = options.api_key_stdin ? String(invocation.stdin ?? '').trim() : undefined;
      if (options.api_key_stdin && !apiKey) throw new NativeRouterError('api-key-stdin requires nonempty stdin', { code: 'options' });
      const provider = { name: options.name, kind: options.kind ?? 'openai-compatible', base_url: options.base_url, models,
        default_model: options.model, if_absent:options.if_absent ?? false, supported_clients: options.supported_clients ?? [],
        api_key_env: options.api_key_env, ...(apiKey ? { api_key: apiKey } : {}), enabled: options.enabled ?? true };
      return provisionLocalProvider(core,provider);
    }
    if (name === 'providers.import') {
      localOnly(options, ['path']);
      const records = parseProviderImport(await readNativeText(options.path,{cwd:invocation.cwd}));
      const report = await importLocalProviders(core,records);
      const data = output(JSON.stringify(report,null,2));
      if (!report.complete) {
        const error=new NativeRouterError('Provider import stopped after a rejected candidate',{code:'provider_acceptance'});
        error.exitCode=1;error.data=data;throw error;
      }
      return data;
    }
  }
  if (name === 'serve') {
    localOnly(options, ['host', 'port']);
    const port = options.port === undefined ? undefined : Number(options.port);
    if (port !== undefined && (!Number.isInteger(port) || port < 0 || port > 65535)) throw new NativeRouterError('port must be in 0..65535', { code: 'options' });
    const server = await router.listen({ host: options.host, port },core);
    return output('Native server is listening');
  }
  if (name === 'models.explain') {
    localOnly(options, ['id', 'client']);
    const candidates = await core.candidates({ model: options.id });
    const model = (await core.models()).find(model => model.id === options.id);
    const healthy = [...new Set(candidates.map(candidate => candidate.provider?.name ?? candidate.provider).filter(name => typeof name === 'string'))];
    const route = { protocols: ['openai-chat'], ...(model?.provider ? { provider: model.provider } : {}) };
    return { contract_version: 1, requested_selector: options.id, selector_kind: 'concrete',
      model_descriptor: { selector_kind: 'concrete', requested_selector: options.id, route, capabilities: {},
        capability_provenance: { source: 'native-config', verified: false }, allow_substitution: false },
      client_representation: { client: options.client ?? 'generic', advertisements: [] }, route_scope: route,
      capability_provenance: { source: 'native-config', verified: false }, model_policy: { allow_substitution: false },
      health: { healthy_providers: healthy, starting_providers: [], degraded_providers: [], degraded_reasons: {} },
      routing: { state: candidates.length ? 'available' : 'unavailable', candidate_count: candidates.length, catalog_conflicts: [] },
      output: ['Native local candidate inspection; live catalog capabilities and client advertisements are not implemented'] };
  }
  if (name === 'auth.status') {
    localOnly(options);
    return core.credentialStatus ? core.credentialStatus() : nativeCredentialStatus(core,{env,fetch:router.options.fetch,...router.options.oauth});
  }
  if (name === 'doctor') {
    localOnly(options);
    const config = core.config ?? router.options.config ?? {};
    return { status: 'partial', version, checks: [{ name: 'native-runtime', state: 'ok' }, { name: 'subscription-auth', state: 'unverified', detail: 'OAuth discovery and provider verification are not implemented' }],
      providers: [], deployments: [], recommended_models: [], data_dir: config.data_dir ?? '',
      listen_addr: `${config.host ?? '127.0.0.1'}:${config.port ?? 3000}`, forwarded_headers: [],
      output: ['Native configuration loaded; provider connectivity and host deployment checks remain unimplemented'] };
  }
  unsupported(`Native operation ${name} is not implemented`);
}

/** Operation namespaces plus the native HTTP runtime. The Rust wrapper remains separate. */
export class NativeRouter {
  constructor(options = {}) {
    this.options = options; this.corePromise = null; this.serverPromise = null;
    for (const operation of catalog.operations) {
      let namespace = this;
      const names = operation.name.split('.').map(camel);
      for (const name of names.slice(0, -1)) namespace = namespace[name] ??= {};
      namespace[names.at(-1)] = (options = {}, invocation = {}) => this.invoke(operation.name, options, invocation);
    }
    this.deployStatus = (options = {}, invocation = {}) => this.deploy({ ...options, status: true }, invocation);
    this.logs = Object.assign((options = {}, invocation = {}) => this.invoke('logs.show', options, invocation), this.logs);
    const launch = this.with;
    this.with = (client, args, options = {}, invocation = {}) => typeof client === 'string'
      ? launch({ ...options, client, clientArgs: args }, invocation) : launch(client, args);
  }
  async execute(name, options = {}, invocation = {}) {
    const operation = catalog.operations.find(operation => operation.name === name);
    if (!operation) return operationResult('cli-error', output(), [`Unknown operation: ${name}`], 2);
    try {
      if (invocation.signal?.aborted) throw new NativeRouterError('Operation cancelled', { code: 'cancelled' });
      const normalized = normalizeOptions(operation, options);
      const data = await dispatch(this, name, normalized, invocation);
      return operationResult(name, data);
    } catch (error) {
      return operationResult(name, error.data ?? output(), [`${error.code ?? 'operation'}: ${error.message}`], (Number.isInteger(error.exitCode) && error.exitCode > 0 ? error.exitCode : null) ?? (error.code === 'options' || error.code === 'secret-argv' ? 2 : 1));
    }
  }
  async invoke(name, options = {}, invocation = {}) {
    const result = await this.execute(name, options, invocation);
    if (!result.success) throw new NativeRouterError(result.diagnostics.join('; '), { result,
      code: result.diagnostics[0]?.split(':')[0] ?? 'operation' });
    return result;
  }
  async runtime(core) {
    if (core) {
      this.serverContexts ??= new Map();const key=JSON.stringify(core.config);
      if (!this.serverContexts.has(key)) this.serverContexts.set(key,import('./server.mjs').then(({createNativeRouter})=>createNativeRouter({...this.options,core,clock:this.options.serverClock ?? Date.now})));
      this.serverPromise ??= this.serverContexts.get(key);
      return this.serverContexts.get(key);
    }
    this.serverPromise ??= Promise.all([runtimeFor(this), import('./server.mjs')]).then(([core, { createNativeRouter }]) => createNativeRouter({ ...this.options, core, clock: this.options.serverClock ?? Date.now }));
    return this.serverPromise;
  }
  async fetch(request) { return (await this.runtime()).fetch(request); }
  async listen(options,core) { return (await this.runtime(core)).listen(options); }
  async close() { if (this.serverPromise) await (await this.serverPromise).close();for (const runtime of this.serverContexts?.values() ?? []) await (await runtime).close(); }
}
export const createNativeRouter = options => new NativeRouter(options);

import {executeNativeConfigure} from './client-configure.mjs';

import {preflightNativeClientLaunch} from './client-launch-plan.mjs';

import {requestNativeRunModelPolicy} from './client-run-credential.mjs';
