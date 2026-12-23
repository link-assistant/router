import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { tokenBudgetPermits } from '../portable/policy.mjs';
import { MemoryTokenStore } from './storage.mjs';
import { isSyntheticTokenId,diagnosticReason,firstAuthenticationOutcome } from './emergency-auth.mjs';
import { admitSpending, BUDGET_BASES, budgetExceededFields, budgetExceededMessage, budgetUsage, carried, clientBudgetUsage, limitFromUsd, newBudget, parseBudgetReset, replaceSpending, roll, settleBudget } from './token-budget.mjs';

export class RouterError extends Error {
  constructor(code, message, status = 400) { super(message); this.name = 'RouterError'; this.code = code; this.status = status; }
}
export function ensureRealSecret(secret) {
  if (!secret || secret.startsWith('\0') || ['unused-by-remote-command','unused-by-auth','unused-by-this-client-command'].includes(secret)) throw new RouterError('issuer_secret_unset', 'TOKEN_SECRET is required', 401);
  return secret;
}
const encode = object => Buffer.from(JSON.stringify(object)).toString('base64url');
// `openai-chat` names a server application speaking plain OpenAI Chat Completions (issue #840).
const clients = new Set(['claude','codex','cursor','opencode','gemini','grok','qwen','agent','agy','pi','openai-chat']);
const clientAliases = new Map([['antigravity','agy'],['claude-code','claude'],['cursor-agent','cursor'],['gemini-cli','gemini'],['grok-cli','grok'],['qwen-code','qwen']]);
function canonicalClient(value) {
  const name = String(value).trim().toLowerCase();
  return clientAliases.get(name) ?? name;
}
function boundTokenClient(value) {
  const client = canonicalClient(value);
  if (!clients.has(client)) throw new RouterError('invalid_argument', 'unknown Router client kind');
  if (client === 'cursor') throw new RouterError('invalid_argument', 'Cursor has no native Router adapter and cannot receive a bound token');
  return client;
}
export function tokenIssueCliFields(options) {
  const fields = {};
  if (options.client !== undefined) {
    for (const key of ['account', 'max_tokens', 'rate_limit_per_minute', 'admin', 'github_repo']) {
      if (options[key] !== undefined && options[key] !== false)
        throw new RouterError('invalid_argument', `--client cannot be used with --${key.replaceAll('_', '-')}`);
    }
    fields.client_kind = boundTokenClient(options.client);
    const label = options.label ?? '';
    fields.label = label === '' ? `client-${fields.client_kind}` : label;
  }
  if (options.budget_usd !== undefined) {
    let usd = options.budget_usd;
    if (typeof usd === 'string') {
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(usd))
        throw new RouterError('invalid_argument', 'budget_usd must be a dollar amount');
      usd = Number(usd);
    }
    budgetLimit(usd);
    fields.budget_usd = usd;
  }
  if (options.budget_reset !== undefined) {
    const reset = parseBudgetReset(options.budget_reset);
    if (reset == null) throw new RouterError('invalid_argument', 'budget_reset must be "daily" or "none"');
    if (fields.budget_usd === undefined) throw new RouterError('invalid_argument', 'budget_reset needs budget_usd');
    fields.budget_reset = reset;
  }
  return fields;
}
const number = (value, name, positive = false) => {
  if (!Number.isSafeInteger(value) || value < (positive ? 1 : 0)) throw new RouterError('invalid_argument', `${name} must be a ${positive ? 'positive' : 'nonnegative'} safe integer`);
  return value;
};
const defaults = {
  ephemeral: false, run_lease_expires_at: null, sliding_window_seconds: null,
  account: null, max_requests: null, used_requests: 0, max_tokens: null, used_tokens: 0,
  reserved_tokens: 0, rate_limit_per_minute: null, rate_window_started_at: 0,
  rate_window_requests: 0, scope: '', github_repos: [], client_kind: null, principal_id: null, model_policy: {},
};
export function validateModelPolicy(policy = {}) {
  const models = policy.allowed_models ?? [];
  if (!Array.isArray(models) || models.some(model => typeof model !== 'string' || !model.trim()) || new Set(models).size !== models.length) throw new RouterError('invalid_argument', 'allowed model ids must be nonempty and unique');
  if (policy.allow_substitution ? !policy.substitution_source?.trim() : policy.substitution_source != null) throw new RouterError('invalid_argument', 'model substitution must name its configuration source');
  return policy;
}
export class TokenManager {
  constructor({ secret, store = new MemoryTokenStore(), clock = () => Math.floor(Date.now()/1000), leeway = 60,emergency,diagnostics } = {}) {
    this.secret = secret; this.store = store; this.clock = clock; this.leeway = leeway;this.emergency=emergency;this.diagnostics=diagnostics;
  }
  sign(claims) {
    ensureRealSecret(this.secret);
    const body = `${encode({typ:'JWT',alg:'HS256'})}.${encode(claims)}`;
    return `la_sk_${body}.${createHmac('sha256', this.secret).update(body).digest('base64url')}`;
  }
  // `carriedBudget` is rotation's internal hand-over; request bodies cannot set it.
  async issue(options = {}, carriedBudget) {
    ensureRealSecret(this.secret);
    options = {...options};
    if (options.client_kind != null) options.client_kind = canonicalClient(options.client_kind);
    const ttl = number(options.ttl_hours ?? 24, 'ttl_hours', true);
    if (ttl > 87600) throw new RouterError('invalid_argument', 'ttl_hours must not exceed 87600');
    for (const field of ['max_requests','max_tokens','rate_limit_per_minute','sliding_window_seconds','run_lease_seconds']) if (options[field] != null) number(options[field], field, true);
    if (!['','admin'].includes(options.scope ?? '')) throw new RouterError('invalid_argument', 'scope must be empty (client) or admin');
    if ((options.client_kind != null) !== (options.principal_id != null)) throw new RouterError('invalid_argument', 'client_kind and principal_id must be paired');
    if (options.client_kind != null && (!clients.has(options.client_kind) || !options.principal_id?.trim() || options.account !== options.principal_id || options.scope === 'admin')) throw new RouterError('invalid_argument', 'invalid client/principal/account binding');
    if (options.github_repos != null && (!Array.isArray(options.github_repos) || options.github_repos.some(repo => typeof repo !== 'string' || !/^[^\s/]+\/[^\s/]+$/.test(repo)))) throw new RouterError('invalid_argument', 'github repository scope must be owner/repo');
    if (typeof (options.label ?? '') !== 'string') throw new RouterError('invalid_argument','label must be a string');
    validateModelPolicy(options.model_policy);
    const now = this.clock(), id = randomUUID();
    const budget = carriedBudget ?? requestedBudget(options.budget_usd, options.budget_reset, options.budget_basis, now);
    const claims = { sub:id, iat:now, exp:now+ttl*3600, label:options.label ?? '' };
    for (const field of ['scope','github_repos','client_kind','principal_id']) if (options[field] && (field !== 'github_repos' || options[field].length)) claims[field] = options[field];
    const record = { ...structuredClone(defaults), id, label:claims.label, issued_at:now, expires_at:claims.exp, revoked:false };
    for (const field of Object.keys(defaults)) if (Object.hasOwn(options, field)) record[field] = structuredClone(options[field]);
    if (options.run_lease_seconds != null) record.run_lease_expires_at = now + options.run_lease_seconds;
    if (budget) record.budget = budget;
    const token = this.sign(claims);
    await this.store.transaction(records => {
      for (const [key, held] of records) if (held.ephemeral && (held.revoked || held.expires_at <= now)) records.delete(key);
      records.set(id, record);
    });
    return { token, id, record:structuredClone(record) };
  }
  async validate(token, { admin = false, model, repository } = {}) {
    ensureRealSecret(this.secret);
    const jwt = typeof token === 'string' ? token.replace(/^(la_sk_|at-)/, '') : '';
    if (!token?.startsWith('la_sk_') && !token?.startsWith('at-')) throw new RouterError('invalid_prefix', 'Invalid Router token prefix', 401);
    const parts = jwt.split('.');
    if (parts.length !== 3 || parts.some(part => !/^[A-Za-z0-9_-]+$/.test(part))) throw new RouterError('invalid_token', 'Invalid token encoding', 401);
    let header, claims;
    try { header = JSON.parse(Buffer.from(parts[0],'base64url')); claims = JSON.parse(Buffer.from(parts[1],'base64url')); }
    catch { throw new RouterError('invalid_token', 'Invalid token JSON', 401); }
    if (header.alg !== 'HS256') throw new RouterError('invalid_token', 'Only HS256 tokens are accepted', 401);
    const expected = createHmac('sha256', this.secret).update(`${parts[0]}.${parts[1]}`).digest();
    const actual = Buffer.from(parts[2], 'base64url');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new RouterError('signature_invalid', 'Token signature is invalid', 401);
    if (typeof claims.sub !== 'string' || !claims.sub || !Number.isSafeInteger(claims.exp) || !Number.isSafeInteger(claims.iat)) throw new RouterError('invalid_token', 'Missing token claims', 401);
    if (claims.nbf != null && (!Number.isSafeInteger(claims.nbf) || claims.nbf > this.clock()+this.leeway)) throw new RouterError('not_yet_valid', 'Token is not yet valid', 401);
    const stored = await this.store.get(claims.sub);
    const record = stored ? { ...structuredClone(defaults), ...stored } : null;
    if (claims.exp < this.clock()-this.leeway && !(record?.sliding_window_seconds && record.expires_at > this.clock())) throw new RouterError('expired', 'Token expired', 401);
    if (record?.revoked) throw new RouterError('revoked', 'Token revoked', 401);
    if (record && ((record.client_kind ?? null) !== (claims.client_kind ?? null) || (record.principal_id ?? null) !== (claims.principal_id ?? null))) throw new RouterError('binding_mismatch', 'Token binding mismatch', 401);
    if (!record && (claims.client_kind || claims.principal_id)) throw new RouterError('missing_record', 'Bound token record is missing', 401);
    if (admin && claims.scope !== 'admin') throw new RouterError('admin_required', 'Administrative token required', 403);
    const repos = claims.github_repos ?? [];
    if (!Array.isArray(repos) || repos.some(repo => typeof repo !== 'string')) throw new RouterError('invalid_token', 'Invalid repository scope', 401);
    if (repository && repos.length && !repos.some(repo => repo.toLowerCase() === repository.toLowerCase())) throw new RouterError('repository_not_allowed', 'Repository outside token scope', 403);
    if (model && !record) throw new RouterError('model_policy_unavailable', 'Durable model authority is unavailable', 403);
    const allowed = record?.model_policy?.allowed_models ?? [];
    if (model && allowed.length && !allowed.includes(model)) throw new RouterError('model_not_allowed', 'Model outside token scope', 403);
    return { ...claims, account: record?.account ?? null, record, is_admin:claims.scope === 'admin' };
  }
  async list() { return (await this.store.list()).sort((a,b) => a.issued_at-b.issued_at || a.id.localeCompare(b.id)); }
  async authenticateIncoming(token,options = {}) {
    const count=firstAuthenticationOutcome();
    if (typeof token !== 'string' || !token) {
      const error=new RouterError('missing_credential','Router credential is required',401);
      if (count) this.diagnostics?.record('missing_credential');throw error;
    }
    let claims,error;
    try {claims=await this.validate(token,options);} catch (failure) {error=failure;}
    if (!options.admin && this.emergency?.isActive()) return this.emergency.admit(token,options.headers ?? {},error ? diagnosticReason(error) : 'none',count);
    if (error) {if (count) this.diagnostics?.record(diagnosticReason(error),token);throw error;}
    return claims;
  }
  async get(id) { return this.store.get(id); }
  async authorizeModel(id, model) {
    if (isSyntheticTokenId(id)) return {};
    const record = await this.get(id);
    if (!record) throw new RouterError('model_policy_unavailable','Durable model authority is unavailable',403);
    if (record.model_policy?.allowed_models?.length && !record.model_policy.allowed_models.includes(model)) throw new RouterError('model_not_allowed','Model outside token scope',403);
    return record.model_policy ?? {};
  }
  async revoke(id) { return this.store.transaction(records => { const r = records.get(id); if (!r) throw new RouterError('not_found','Token not found',404); const changed = !r.revoked; r.revoked = true; return changed; }); }
  async expire(id) { return this.store.transaction(records => { const r = records.get(id); if (!r) throw new RouterError('not_found','Token not found',404); r.revoked = true; r.expires_at = this.clock(); return r; }); }
  async rotate(id, overrides = {}) {
    const held = await this.get(id);
    if (!held) throw new RouterError('not_found','Token not found',404);
    const options = {ttl_hours:Math.max(1,Math.floor((held.expires_at-this.clock())/3600))};
    for (const field of ['label','account','max_requests','max_tokens','rate_limit_per_minute']) options[field] = overrides[field] ?? held[field];
    options.ttl_hours = overrides.ttl_hours ?? options.ttl_hours;
    for (const field of ['scope','github_repos','client_kind','principal_id','model_policy']) options[field] = held[field];
    const budget = rotatedBudget(held.budget, overrides, this.clock());
    // Rust rotation mints a fresh durable, fixed-clock token with reset usage,
    // then revokes the old token after successful issuance.
    const replacement = await this.issue(options, budget);
    await this.revoke(id); return replacement;
  }
  async admit(id, reserve = 0) { return (await this.admitSpending(id, reserve)).verdict; }
  // Source contract: src/token_spend.rs. Run the price lookup only for a token
  // with a dollar budget. Older callers provide one price for both ledgers.
  async admitSpending(id, reserve = 0, quoteList = () => null, quoteRoute = quoteList) {
    if (isSyntheticTokenId(id)) return { verdict:'admitted', budgeted:false };
    number(reserve, 'reserve');
    return this.store.transaction(records => {
      const r = records.get(id); if (!r) return { verdict:'admitted', budgeted:false };
      const now = this.clock();
      if (r.revoked || (r.expires_at < now-this.leeway)) throw new RouterError('revoked','Token unavailable',401);
      return admitSpending(r, now, r.budget ? quoteRoute() : null, () => this.admitRecord(r, now, reserve));
    });
  }
  async replaceSpending(id, previous, quote) {
    return this.store.transaction(records => {
      const record = records.get(id), now = this.clock();
      if (!record?.budget || record.revoked || record.expires_at < now-this.leeway) {
        throw new RouterError('revoked','Token unavailable',401);
      }
      return replaceSpending(record.budget, now, quote(), previous);
    });
  }
  admitRecord(r, now, reserve) {
    if (r.max_requests != null && r.used_requests >= r.max_requests) return 'request_limit_exceeded';
    if (r.max_tokens != null && (r.used_tokens ?? 0)+(r.reserved_tokens ?? 0) >= r.max_tokens || !tokenBudgetPermits(r.used_tokens ?? 0,r.reserved_tokens ?? 0,reserve,r.max_tokens ?? -1)) return 'token_limit_exceeded';
    if (r.rate_limit_per_minute != null) {
      if (now-r.rate_window_started_at >= 60) { r.rate_window_started_at = now; r.rate_window_requests = 0; }
      if (r.rate_window_requests >= r.rate_limit_per_minute) return 'rate_limit_exceeded';
      r.rate_window_requests++;
    }
    r.used_requests++; r.reserved_tokens = (r.reserved_tokens ?? 0)+reserve;
    if (r.sliding_window_seconds) r.expires_at = Math.max(r.expires_at,now+r.sliding_window_seconds);
    return 'admitted';
  }
  async settle(id, reserved, actual, money = {}) {
    if (isSyntheticTokenId(id)) return;
    number(reserved,'reserved'); number(actual,'actual');
    const reservedMicrousd = number(money.reserved_microusd ?? 0,'reserved_microusd');
    const actualMicrousd = number(money.actual_microusd ?? 0,'actual_microusd');
    const listMicrousd = number(money.list_microusd ?? actualMicrousd,'list_microusd');
    return this.store.transaction(records => {
      const r = records.get(id); if (!r) return;
      r.reserved_tokens = Math.max(0,(r.reserved_tokens ?? 0)-reserved); r.used_tokens = Math.min(Number.MAX_SAFE_INTEGER,(r.used_tokens ?? 0)+actual);
      if (r.budget && money.budgeted) settleBudget(r.budget, this.clock(), reservedMicrousd, listMicrousd, actualMicrousd);
    });
  }
  /** Dollar budgets of usable tokens keyed by id, for `GET /api/management/usage`. */
  async budgetUsages() {
    const now = this.clock(), result = {};
    for (const record of await this.store.list()) if (record.budget && !record.revoked && record.expires_at > now) result[record.id] = budgetUsage(record.label, roll(structuredClone(record.budget), now));
    return result;
  }
  async budgetUsageFor(id) {
    const record = id && !isSyntheticTokenId(id) ? await this.store.get(id) : null;
    const now = this.clock();
    if (!record || record.revoked || record.expires_at <= now) return null;
    return clientBudgetUsage(record.budget && roll(structuredClone(record.budget), now));
  }
  async releaseStaleReservations() {
    return this.store.transaction(records => {
      let n = 0;
      for (const r of records.values()) if (r.reserved_tokens || r.budget?.reserved_microusd) {
        r.reserved_tokens = 0;
        if (r.budget) r.budget.reserved_microusd = 0;
        n++;
      }
      return n;
    });
  }
  async enforceRequestBudget(id,reserve = 0,quote,model) {
    const admission = await this.admitSpending(id,reserve,quote);
    if (admission.verdict !== 'admitted') {const error=spendingError(admission,model,this.clock());this.diagnostics?.record(diagnosticReason(error));throw error;}
    return admission.budgeted;
  }
  async recordUsage(id,tokens) { return this.settle(id,0,tokens); }
  async renewRunLease(id) {
    if (isSyntheticTokenId(id)) return this.clock()+120;
    return this.store.transaction(records => {
      const record = records.get(id), now = this.clock();
      if (!record?.ephemeral || record.revoked || record.expires_at <= now || record.run_lease_expires_at == null) throw new RouterError('invalid_token','Run lease is absent, revoked, expired as a token, or not ephemeral',401);
      record.run_lease_expires_at = now+120;
      return record.run_lease_expires_at;
    });
  }
}
/** The error for a refused admission; a dollar refusal carries its 429 fields and Retry-After. */
export function spendingError(admission, model = 'unknown', now = Math.floor(Date.now()/1000)) {
  if (admission.verdict === 'budget_price_unknown') {
    const error = new RouterError('budget_price_unknown', `Token has a dollar budget but model '${model}' has no known price, so the request's cost cannot be bounded. Ask the operator to add a price for it.`, 403);
    error.fields = { type:'permission_error', code:'budget_price_unknown' };
    return error;
  }
  if (admission.verdict !== 'budget_exceeded') return new RouterError(admission.verdict,'Router token budget is exhausted',429);
  const error = new RouterError('budget_exceeded', budgetExceededMessage(admission), 429);
  error.fields = budgetExceededFields(admission);
  if (admission.reset_at != null) error.headers = { 'retry-after': String(Math.max(1, admission.reset_at-now)) };
  return error;
}
function budgetBasis(value) {
  if (value != null && !BUDGET_BASES.includes(value)) throw new RouterError('invalid_argument','budget_basis must be "list" or "actual"');
  return value ?? null;
}
function requestedBudget(usd, reset, basis, now) {
  const kind = reset == null ? null : parseBudgetReset(reset);
  if (reset != null && kind == null) throw new RouterError('invalid_argument','budget_reset must be "daily" or "none"');
  const selected = budgetBasis(basis);
  if (usd == null) {
    if (kind != null) throw new RouterError('invalid_argument','budget_reset needs budget_usd');
    if (selected != null) throw new RouterError('invalid_argument','budget_basis needs budget_usd');
    return null;
  }
  return newBudget(budgetLimit(usd), kind ?? 'none', now, selected ?? 'list');
}
function budgetLimit(usd) { try { return limitFromUsd(usd); } catch (error) { throw new RouterError('invalid_argument', error.message); } }
/** Source contract: rotated_budget in src/token_spend.rs; the period spend carries over. */
export function rotatedBudget(current, overrides = {}, now) {
  const limit = overrides.budget_usd == null ? null : budgetLimit(overrides.budget_usd);
  const reset = overrides.budget_reset == null ? null : parseBudgetReset(overrides.budget_reset);
  const basis = budgetBasis(overrides.budget_basis);
  if (overrides.budget_reset != null && reset == null) throw new RouterError('invalid_argument','budget_reset must be "daily" or "none"');
  if (current) return carried(current, limit, reset, now, basis);
  if (limit != null) return newBudget(limit, reset ?? 'none', now, basis ?? 'list');
  if (reset != null) throw new RouterError('invalid_argument','budget_reset needs budget_usd on a token without a dollar budget');
  if (basis != null) throw new RouterError('invalid_argument','budget_basis needs budget_usd on a token without a dollar budget');
  return null;
}
export const codexTokenAlias = token => token.startsWith('la_sk_') ? `at-${token.slice(6)}` : null;
