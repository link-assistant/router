// Monetary budgets for client tokens (issue #835).
// Source contract: src/token_budget.rs, src/storage_spend.rs,
// src/runtime_config/pricing.rs and src/budget_usage.rs. Money is integer
// micro-USD, clamped to the safe-integer range, so sums stay exact.

export const MICROUSD_PER_USD = 1_000_000;
export const DAY_SECONDS = 86_400;
const MAX = Number.MAX_SAFE_INTEGER;
const add = (left, right) => Math.min(MAX, left + right);
const sub = (left, right) => Math.max(0, left - right);

export const BUDGET_RESETS = ['none', 'daily'];
export const parseBudgetReset = raw => {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return BUDGET_RESETS.includes(value) ? value : null;
};

export const periodStart = (reset, now) => reset === 'daily' ? now - (((now % DAY_SECONDS) + DAY_SECONDS) % DAY_SECONDS) : now;

/** A fresh budget whose first period contains `now`. */
export const newBudget = (limit_microusd, reset = 'none', now) => ({
  limit_microusd, reset, spent_microusd: 0, reserved_microusd: 0, period_started_at: periodStart(reset, now),
});

export const resetAt = budget => budget.reset === 'daily' ? add(budget.period_started_at ?? 0, DAY_SECONDS) : null;

/** Start a new period when the current one has ended; reservations stay. */
export function roll(budget, now) {
  const end = resetAt(budget);
  if (end != null && now >= end) { budget.spent_microusd = 0; budget.period_started_at = periodStart(budget.reset, now); }
  return budget;
}

export const committed = budget => add(budget.spent_microusd ?? 0, budget.reserved_microusd ?? 0);
export const remaining = budget => sub(budget.limit_microusd, committed(budget));
/** `>= limit` keeps an exhausted budget refusing even a free request. */
export const fits = (budget, quote) => committed(budget) < budget.limit_microusd && add(committed(budget), quote) <= budget.limit_microusd;

export function settleBudget(budget, now, reserved, actual) {
  roll(budget, now);
  budget.reserved_microusd = sub(budget.reserved_microusd ?? 0, reserved);
  budget.spent_microusd = add(budget.spent_microusd ?? 0, actual);
}

/** The budget a rotated token's replacement inherits; the period spend carries over. */
export function carried(budget, limit, reset, now) {
  const next = roll(structuredClone(budget), now);
  next.reserved_microusd = 0;
  if (limit != null) next.limit_microusd = limit;
  if (reset != null && reset !== next.reset) { next.reset = reset; next.period_started_at = periodStart(reset, now); }
  return next;
}

export function usdToMicrousd(usd) {
  if (typeof usd !== 'number') return null;
  const micro = Math.round(usd * MICROUSD_PER_USD);
  return Number.isFinite(micro) && micro >= 0 && micro <= MAX ? micro : null;
}
export const microusdToUsd = micro => micro / MICROUSD_PER_USD;

/** A finite dollar amount above zero, in micro-USD; throws the Rust wording otherwise. */
export function limitFromUsd(usd) {
  const micro = usdToMicrousd(usd);
  if (micro == null || !(usd > 0) || micro === 0) throw new Error(`budget_usd must be a finite amount of at least 0.000001 USD, got ${usd}`);
  return micro;
}

/** `tokens` at `rate` micro-USD per million, rounded up. */
const price = (tokens, rate) => {
  const micro = (BigInt(tokens) * BigInt(rate) + 999_999n) / 1_000_000n;
  return micro > BigInt(MAX) ? MAX : Number(micro);
};

/** A model price from per-million dollar rates; a missing cached rate costs as input. */
export function modelPrice(input, cachedInput, output) {
  const value = { input: usdToMicrousd(input), cached_input: cachedInput == null ? usdToMicrousd(input) : usdToMicrousd(cachedInput), output: usdToMicrousd(output) };
  return Object.values(value).some(rate => rate == null) ? null : value;
}

/** The most `input` prompt and `output` generated tokens can cost. */
export const quote = (rate, input, output) => add(price(input, Math.max(rate.input, rate.cached_input)), price(output, rate.output));

/** What reported usage cost; unclassified tokens are charged at the dearest rate. */
export function cost(rate, usage) {
  const dearest = Math.max(rate.input, rate.cached_input, rate.output);
  return [price(usage.input ?? 0, rate.input), price(usage.cached_input ?? 0, rate.cached_input), price(usage.output ?? 0, rate.output), price(usage.unclassified ?? 0, dearest)].reduce(add, 0);
}

/**
 * Split `normalizeUsage` figures by rate. Its `input` already includes cache
 * reads and writes, so cache reads move to the cached rate and the rest of
 * the total that is neither input nor output is charged as unclassified.
 */
export function pricedUsage(usage = {}) {
  const input = usage.input ?? 0, cached = Math.min(usage.cached ?? 0, input), output = usage.output ?? 0;
  return { input: input - cached, cached_input: cached, output, unclassified: sub(usage.total ?? input + output, input + output) };
}

const catalogRate = (source, key) => {
  const raw = source?.[key];
  const rate = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw.trim()) : NaN;
  // Gateways publish `-1` for "variable price"; that bounds nothing.
  return Number.isFinite(rate) && rate >= 0 ? rate : null;
};

/**
 * The complete USD price one catalog record publishes (model_catalog_pricing.rs):
 * per million (`input_per_mtok`, `cached_input_per_mtok` or
 * `cache_read_per_mtok`, `output_per_mtok`) or per token (`prompt`,
 * `completion`, `input_cache_read`), at the top level or under `pricing`.
 * A price in another currency is ignored rather than converted.
 */
export function recordPrice(raw) {
  const source = raw?.pricing && typeof raw.pricing === 'object' ? raw.pricing : raw;
  if (!source || typeof source !== 'object') return null;
  if (typeof source.currency === 'string' && source.currency.trim().toLowerCase() !== 'usd') return null;
  const input = catalogRate(source, 'input_per_mtok'), output = catalogRate(source, 'output_per_mtok');
  if (input != null && output != null) return modelPrice(input, catalogRate(source, 'cached_input_per_mtok') ?? catalogRate(source, 'cache_read_per_mtok'), output);
  const prompt = catalogRate(source, 'prompt'), completion = catalogRate(source, 'completion'), cached = catalogRate(source, 'input_cache_read');
  return prompt == null || completion == null ? null : modelPrice(prompt * 1e6, cached == null ? null : cached * 1e6, completion * 1e6);
}

/** Compile the runtime `pricing` section: exact names beat the longest `*` prefix. */
export function compilePrices(pricing = {}) {
  const exact = new Map(), prefixes = [];
  for (const entry of pricing?.model ?? []) {
    const allowed = new Set(['name', 'input-per-mtok', 'cached-input-per-mtok', 'output-per-mtok']);
    if (!entry || typeof entry !== 'object' || Object.keys(entry).some(key => !allowed.has(key))) throw new Error('pricing model entries take name, input-per-mtok, cached-input-per-mtok and output-per-mtok');
    const name = typeof entry.name === 'string' ? entry.name.trim() : '';
    if (!name || name === '*') throw new Error('pricing model name must name a model or a model prefix');
    const value = modelPrice(entry['input-per-mtok'], entry['cached-input-per-mtok'], entry['output-per-mtok']);
    if (!value) throw new Error('pricing rates must be finite, non-negative dollar amounts');
    const prefix = name.endsWith('*') ? name.slice(0, -1) : null;
    if (prefix != null ? prefixes.some(([known]) => known === prefix) : exact.has(name)) throw new Error('pricing lists a model more than once');
    if (prefix != null) prefixes.push([prefix, value]); else exact.set(name, value);
  }
  prefixes.sort((left, right) => right[0].length - left[0].length);
  return model => exact.get(model) ?? prefixes.find(([prefix]) => model.startsWith(prefix))?.[1] ?? null;
}

/**
 * Admission over one record (storage_spend.rs): the money check runs first so
 * a refused request takes no request or rate slot; the dollar reservation is
 * made only after `admitRequest` admitted it.
 */
export function admitSpending(record, now, quoteMicrousd, admitRequest) {
  const budget = record?.budget;
  if (budget) {
    roll(budget, now);
    if (quoteMicrousd == null) return { verdict: 'budget_price_unknown' };
    if (!fits(budget, quoteMicrousd)) return { verdict: 'budget_exceeded', remaining_microusd: remaining(budget), reset_at: resetAt(budget) };
  }
  const verdict = admitRequest();
  const budgeted = verdict === 'admitted' && !!budget && quoteMicrousd != null;
  if (budgeted) budget.reserved_microusd = add(budget.reserved_microusd ?? 0, quoteMicrousd);
  return { verdict, budgeted };
}

export const rfc3339 = seconds => new Date(seconds * 1000).toISOString().replace('.000Z', '+00:00');

/** The 429 fields of a dollar-budget refusal (token_http.rs). */
export const budgetExceededFields = facts => ({ code: 'budget_exceeded', remaining_usd: microusdToUsd(facts.remaining_microusd), reset_at: facts.reset_at == null ? null : rfc3339(facts.reset_at) });

export function budgetExceededMessage(facts) {
  const fields = budgetExceededFields(facts);
  const left = `$${fields.remaining_usd.toFixed(6)} remaining`;
  return `Token has reached its dollar budget: ${fields.reset_at ? `${left}, resets at ${fields.reset_at}` : left}. This request's worst-case cost does not fit; wait for the reset, lower max_tokens, or ask the operator for a larger budget_usd.`;
}

/** One token's figures for `GET /api/management/usage` (budget_usage.rs). */
export function budgetUsage(label, budget) {
  return { label: label ?? '', budget_reset: budget.reset, ...clientBudgetUsage(budget) };
}

/** The dollar figures visible to the token itself. */
export function clientBudgetUsage(budget) {
  if (!budget) return { budget_usd: null, spent_usd: 0, reserved_usd: 0, remaining_usd: null, reset_at: null };
  const end = resetAt(budget);
  return { budget_usd: microusdToUsd(budget.limit_microusd), spent_usd: microusdToUsd(budget.spent_microusd ?? 0), reserved_usd: microusdToUsd(budget.reserved_microusd ?? 0), remaining_usd: microusdToUsd(remaining(budget)), reset_at: end == null ? null : rfc3339(end) };
}
