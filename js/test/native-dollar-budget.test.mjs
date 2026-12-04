// Issue #835: a monetary budget per client token, enforced across models.
// Source contract: src/token_budget.rs, src/storage_spend.rs,
// src/token_spend.rs, src/token_http.rs, src/budget_usage.rs,
// src/model_catalog_pricing.rs and src/runtime_config/pricing.rs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { createNativeRouter } from '../src/server.mjs';
import { createRouterCore } from '../src/core.mjs';
import { TokenManager } from '../src/tokens.mjs';
import { MemoryTokenStore } from '../src/storage.mjs';
import { compilePrices, cost, fits, limitFromUsd, modelPrice, newBudget, pricedUsage, quote, recordPrice, resetAt, roll, settleBudget } from '../src/token-budget.mjs';

const secret = 'dollar-budget-independent-signing-key-835';
const DAY = 86_400;

test('prices round up per million, cached reads are cheaper and unclassified tokens pay the dearest rate', () => {
  const rate = modelPrice(3, 0.3, 15);
  assert.deepEqual(rate, { input: 3_000_000, cached_input: 300_000, output: 15_000_000 });
  // 1 token at $3/Mtok is 3 micro-USD; 1 token at $0.30/Mtok rounds up to 1.
  assert.equal(quote(rate, 1, 0), 3);
  assert.equal(cost(rate, { cached_input: 1 }), 1);
  // The quote charges every prompt token at the dearer of the input rates.
  assert.equal(quote(rate, 1000, 100), 3000 + 1500);
  assert.deepEqual(pricedUsage({ input: 100, cached: 40, output: 10, total: 125 }), { input: 60, cached_input: 40, output: 10, unclassified: 15 });
  assert.equal(cost(rate, pricedUsage({ input: 100, cached: 40, output: 10, total: 125 })), 180 + 12 + 150 + 225);
  // A missing cached rate costs as input, which can only overstate.
  assert.deepEqual(modelPrice(1, null, 2), { input: 1_000_000, cached_input: 1_000_000, output: 2_000_000 });
  assert.throws(() => limitFromUsd(0), /budget_usd must be a finite amount of at least 0.000001 USD, got 0/);
  assert.throws(() => limitFromUsd(Number.NaN), /budget_usd must be a finite amount/);
});

test('a daily budget resets its spend at 00:00 UTC but keeps open reservations; a lifetime budget never resets', () => {
  const noon = 20_000 * DAY + DAY / 2;
  const daily = newBudget(1_000, 'daily', noon);
  assert.equal(daily.period_started_at, 20_000 * DAY);
  assert.equal(resetAt(daily), 20_001 * DAY);
  daily.spent_microusd = 900; daily.reserved_microusd = 50;
  assert.equal(fits(daily, 50), true);
  assert.equal(fits(daily, 51), false);
  roll(daily, 20_001 * DAY + 5);
  assert.deepEqual([daily.spent_microusd, daily.reserved_microusd, daily.period_started_at], [0, 50, 20_001 * DAY]);
  settleBudget(daily, 20_001 * DAY + 6, 50, 20);
  assert.deepEqual([daily.spent_microusd, daily.reserved_microusd], [20, 0]);
  const lifetime = newBudget(1_000, 'none', noon);
  lifetime.spent_microusd = 1_000;
  assert.equal(resetAt(lifetime), null);
  roll(lifetime, noon + 365 * DAY);
  assert.equal(lifetime.spent_microusd, 1_000);
  // An exhausted budget refuses even a request quoted at nothing.
  assert.equal(fits(lifetime, 0), false);
});

test('pricing overrides prefer an exact name over the longest prefix and reject malformed entries', () => {
  const price = compilePrices({ model: [
    { name: 'claude-*', 'input-per-mtok': 1, 'output-per-mtok': 1 },
    { name: 'claude-opus-*', 'input-per-mtok': 5, 'output-per-mtok': 25 },
    { name: 'claude-opus-4-7', 'input-per-mtok': 7, 'cached-input-per-mtok': 0.7, 'output-per-mtok': 35 },
  ] });
  assert.equal(price('claude-opus-4-7').input, 7_000_000);
  assert.equal(price('claude-opus-4-6').input, 5_000_000);
  assert.equal(price('claude-sonnet').input, 1_000_000);
  assert.equal(price('gpt-5'), null);
  const providerName = 'other-gateway';
  assert.equal(compilePrices({ provider: [{ name: providerName, 'cost-multiplier': 0 }] }).providerMultiplier(providerName), 0);
  assert.throws(() => compilePrices({ provider: [{ name: providerName, 'cost-multiplier': -0.5 }] }), /finite, non-negative/);
  assert.throws(() => compilePrices({ model: [{ name: '*', 'input-per-mtok': 1, 'output-per-mtok': 1 }] }), /model or a model prefix/);
  assert.throws(() => compilePrices({ model: [{ name: 'm', 'input-per-mtok': -1, 'output-per-mtok': 1 }] }), /non-negative/);
  assert.throws(() => compilePrices({ model: [{ name: 'm', 'input-per-mtok': 1, 'output-per-mtok': 1 }, { name: 'm', 'input-per-mtok': 2, 'output-per-mtok': 2 }] }), /more than once/);
  assert.throws(() => compilePrices({ model: [{ name: 'm', input: 1 }] }), /pricing model entries take/);
});

test('catalog records publish prices per million or per token, in USD only', () => {
  assert.deepEqual(recordPrice({ pricing: { input_per_mtok: '5', output_per_mtok: 25, cache_read_per_mtok: '0.5', currency: 'USD' } }), { input: 5_000_000, cached_input: 500_000, output: 25_000_000 });
  assert.deepEqual(recordPrice({ input_per_mtok: 1, output_per_mtok: 2 }), { input: 1_000_000, cached_input: 1_000_000, output: 2_000_000 });
  assert.deepEqual(recordPrice({ pricing: { prompt: '0.00000015', completion: '0.0000006', input_cache_read: '0.000000075' } }), { input: 150_000, cached_input: 75_000, output: 600_000 });
  assert.equal(recordPrice({ pricing: { input_per_mtok: '5' } }), null);
  assert.equal(recordPrice({ pricing: { input_per_mtok: 5, output_per_mtok: 25, currency: 'EUR' } }), null);
  assert.equal(recordPrice({ pricing: { prompt: '-1', completion: '-1' } }), null);
  assert.equal(recordPrice({ id: 'plain' }), null);
});

test('concurrent admissions reserve their worst case, so together they cannot overshoot the budget', async () => {
  let now = 20_000 * DAY + 100;
  const tokens = new TokenManager({ secret, store: new MemoryTokenStore(), clock: () => now });
  const { id, record } = await tokens.issue({ budget_usd: 0.01, budget_reset: 'daily' });
  assert.deepEqual(record.budget, { limit_microusd: 10_000, reset: 'daily', basis: 'list', spent_microusd: 0, spent_actual_microusd: 0, reserved_microusd: 0, period_started_at: 20_000 * DAY });
  // Each request is quoted at $0.003: three fit beside each other, the fourth does not.
  const admissions = await Promise.all(Array.from({ length: 5 }, () => tokens.admitSpending(id, 10, () => 3_000)));
  assert.deepEqual(admissions.map(admission => admission.verdict), ['admitted', 'admitted', 'admitted', 'budget_exceeded', 'budget_exceeded']);
  assert.deepEqual(admissions[3], { verdict: 'budget_exceeded', remaining_microusd: 1_000, reset_at: 20_001 * DAY });
  // A refused request takes no request slot.
  assert.equal((await tokens.get(id)).used_requests, 3);
  for (let index = 0; index < 3; index++) await tokens.settle(id, 10, 5, { budgeted: true, reserved_microusd: 3_000, actual_microusd: 1_000 });
  assert.deepEqual((await tokens.get(id)).budget, { limit_microusd: 10_000, reset: 'daily', basis: 'list', spent_microusd: 3_000, spent_actual_microusd: 3_000, reserved_microusd: 0, period_started_at: 20_000 * DAY });
  // The client-facing error carries the stable fields and Retry-After.
  await assert.rejects(tokens.enforceRequestBudget(id, 0, () => 8_000, 'm'), error => {
    assert.equal(error.status, 429);
    assert.deepEqual(error.fields, { code: 'budget_exceeded', remaining_usd: 0.007, reset_at: '2024-10-05T00:00:00+00:00' });
    assert.equal(error.headers['retry-after'], String(DAY - 100));
    assert.match(error.message, /\$0\.007000 remaining, resets at 2024-10-05T00:00:00\+00:00/);
    return true;
  });
  // The next UTC day zeroes the spend, not the token.
  now = 20_001 * DAY + 1;
  assert.equal((await tokens.admitSpending(id, 0, () => 8_000)).verdict, 'admitted');
  // A model without a price cannot be bounded and is refused.
  await assert.rejects(tokens.enforceRequestBudget(id, 0, () => null, 'unpriced-model'), error => error.status === 403 && error.fields.code === 'budget_price_unknown' && /unpriced-model/.test(error.message));
  // Unbudgeted tokens never run the price lookup.
  const plain = await tokens.issue({});
  assert.deepEqual(await tokens.admitSpending(plain.id, 0, () => assert.fail('unbudgeted tokens are not priced')), { verdict: 'admitted', budgeted: false });
});

test('issue validates the budget fields and rotation carries the period spend to the replacement', async () => {
  const now = 20_000 * DAY + 100;
  const tokens = new TokenManager({ secret, store: new MemoryTokenStore(), clock: () => now });
  await assert.rejects(tokens.issue({ budget_reset: 'daily' }), /budget_reset needs budget_usd/);
  await assert.rejects(tokens.issue({ budget_usd: 1, budget_reset: 'weekly' }), /budget_reset must be "daily" or "none"/);
  await assert.rejects(tokens.issue({ budget_usd: -1 }), /budget_usd must be a finite amount/);
  // A request body cannot smuggle a pre-spent or larger stored budget in.
  assert.equal((await tokens.issue({ budget: { limit_microusd: 1, spent_microusd: 0 } })).record.budget, undefined);
  const held = await tokens.issue({ budget_usd: 1 });
  await tokens.admitSpending(held.id, 0, () => 400_000);
  await tokens.settle(held.id, 0, 0, { budgeted: true, reserved_microusd: 400_000, actual_microusd: 250_000 });
  const rotated = await tokens.rotate(held.id);
  assert.deepEqual(rotated.record.budget, { limit_microusd: 1_000_000, reset: 'none', basis: 'list', spent_microusd: 250_000, spent_actual_microusd: 250_000, reserved_microusd: 0, period_started_at: now });
  const raised = await tokens.rotate(rotated.id, { budget_usd: 2, budget_reset: 'daily' });
  assert.deepEqual(raised.record.budget, { limit_microusd: 2_000_000, reset: 'daily', basis: 'list', spent_microusd: 250_000, spent_actual_microusd: 250_000, reserved_microusd: 0, period_started_at: 20_000 * DAY });
  const plain = await tokens.issue({});
  await assert.rejects(tokens.rotate(plain.id, { budget_reset: 'daily' }), /budget_reset needs budget_usd on a token without a dollar budget/);
  assert.equal((await tokens.rotate(plain.id, { budget_usd: 3 })).record.budget.limit_microusd, 3_000_000);
  assert.deepEqual(Object.keys(await tokens.budgetUsages()).sort(), [raised.id, (await tokens.list()).find(record => record.budget?.limit_microusd === 3_000_000).id].sort());
});

test('managed client issuance returns the stored token ID and validates the ordinary dollar-budget rules', { timeout: 10_000 }, async t => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'router-client-budget-')));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const config = { token_secret: secret, token_admin_key: 'budget-operator', storage_policy: 'memory', data_dir: dir, providers: [], accounts: [] };
  const core = await createRouterCore({ config, env: {} });
  const router = createNativeRouter({ core, peer: '127.0.0.1' });
  const management = (path, body, token = 'budget-operator') => router.fetch(new Request(`http://router/api/management/tokens${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }));

  assert.equal((await management('/client', { client_kind: 'claude', budget_usd: 2.5 }, 'wrong-admin')).status, 401);
  for (const budget of [{ budget_usd: 0 }, { budget_usd: -1 }, { budget_usd: 0.0000001 }, { budget_usd: '1' }, { budget_reset: 'none' }, { budget_usd: 1, budget_reset: 'weekly' }]) {
    for (const [path, body] of [['', budget], ['/client', { client_kind: 'claude', ...budget }]]) {
      assert.equal((await management(path, body)).status, 400);
    }
  }
  assert.deepEqual(await core.tokens.list(), []);

  const cases = [
    [{ client_kind: 'claude-code', budget_usd: 2.5, budget_reset: 'daily' }, 'claude', 2_500_000, 'daily'],
    [{ client_kind: 'codex', budget_usd: 1 }, 'codex', 1_000_000, 'none'],
    [{ client_kind: 'codex' }, 'codex', null, null],
  ];
  for (const [body, client, limit, reset] of cases) {
    const response = await management('/client', body);
    assert.equal(response.status, 200, await response.clone().text());
    const issued = await response.json();
    const claims = await core.tokens.validate(issued.token);
    assert.deepEqual([issued.id, issued.client_kind, issued.principal_id], [claims.sub, client, 'primary']);
    assert.deepEqual([claims.client_kind, claims.principal_id], [client, 'primary']);
    assert.deepEqual([issued.budget_usd, issued.budget_reset], [body.budget_usd ?? null, reset]);

    const { data } = await (await management('')).json();
    const record = data.find(record => record.id === issued.id);
    assert.ok(record);
    assert.deepEqual([record.budget?.limit_microusd ?? null, record.budget?.reset ?? null], [limit, reset]);
    if (limit !== null) {
      const admission = await core.tokens.admitSpending(issued.id, 0, () => limit + 1);
      assert.equal(admission.verdict, 'budget_exceeded');
    }
    assert.equal((await management('/revoke', { id: issued.id })).status, 200);
    await assert.rejects(core.tokens.validate(issued.token), /revoked/i);
  }
});

test('the HTTP router refuses an exhausted token with 429 before any upstream call and reports the spend', { timeout: 30_000 }, async t => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'router-dollar-budget-')));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  let calls = 0;
  const upstream = createServer(async (request, response) => {
    calls++;
    let text = '';
    for await (const chunk of request) text += chunk;
    const body = JSON.parse(text);
    if (body.stream) {
      // The final usage event is what a stream settles from.
      response.writeHead(200, { 'content-type': 'text/event-stream', 'x-router-cost-usd': '999' });
      response.write(`data: ${JSON.stringify({ id: 'chatcmpl-2', object: 'chat.completion.chunk', model: 'priced', choices: [{ index: 0, delta: { content: 'hi' }, finish_reason: null }] })}\n\n`);
      response.write(`data: ${JSON.stringify({ id: 'chatcmpl-2', object: 'chat.completion.chunk', model: 'priced', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
      if (body.stream_options?.include_usage) {
        const usage = { prompt_tokens: 1_000, completion_tokens: 500, total_tokens: 1_500, cost_usd: 999 };
        response.write('data: {"id":"chatcmpl-2","object":"chat.completion.chunk","model":"priced","choices":[],\r');
        response.write(`\ndata: "usage":${JSON.stringify(usage)}}\r\n\r\n`);
        response.write('event: ping\ndata: {"type":"ping"}\n\n');
      }
      response.end('data: [DONE]\n\n');
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json', 'x-router-cost-usd': '999' });
    response.end(JSON.stringify({ id: 'chatcmpl-1', object: 'chat.completion', model: body.model, choices: [{ index: 0, message: { role: 'assistant', content: 'hi' }, finish_reason: 'stop' }], ...(body.model === 'priced-without-usage' ? {} : { usage: { prompt_tokens: 1_000, completion_tokens: 500, total_tokens: 1_500 } }) }));
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { upstream.close(resolve); upstream.closeAllConnections(); }));
  const config = {
    token_secret: secret, token_admin_key: 'budget-operator', storage_policy: 'memory', data_dir: dir,
    providers: [{ name: 'fixture', kind: 'openai-compatible', base_url: `http://127.0.0.1:${upstream.address().port}/v1`, cost_multiplier: 0.8, api_key: 'upstream-key', models: ['priced', 'unpriced', 'free', 'priced-without-usage'] }],
    accounts: [{ name: 'primary', provider: 'fixture' }],
    // $10 / $20 per million: the first call costs 1000*10 + 500*20 = 20000 micro-USD.
    pricing: { model: [
      { name: 'priced*', 'input-per-mtok': 10, 'output-per-mtok': 20 },
      { name: 'free', 'input-per-mtok': 0, 'output-per-mtok': 0 },
    ] },
  };
  const core = await createRouterCore({ config, env: {} }), router = createNativeRouter({ core, peer: '127.0.0.1' });
  const call = (path, method, body, token) => router.fetch(new Request(`http://router${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));

  let response = await call('/api/management/tokens', 'POST', { label: 'budgeted', budget_usd: 0.025, budget_reset: 'daily' }, 'budget-operator');
  assert.equal(response.status, 200, await response.clone().text());
  const issued = await response.json();
  assert.equal(issued.budget_usd, 0.025);
  assert.equal(issued.budget_reset, 'daily');
  assert.equal(issued.budget_basis, 'list');

  const chat = (model, token = issued.token) => call('/v1/chat/completions', 'POST', { model, max_tokens: 1_000, messages: [{ role: 'user', content: 'x'.repeat(40) }] }, token);
  response = await chat('priced');
  assert.equal(response.status, 200, await response.clone().text());
  const costHeader = response.headers.get('x-router-cost-usd');
  assert.equal(costHeader, '0.02');
  await response.text();
  assert.equal(calls, 1);

  response = await call('/api/management/usage', 'GET', undefined, 'budget-operator');
  assert.equal(response.status, 200);
  const [usage] = Object.values((await response.json()).token_budgets);
  assert.equal(usage.label, 'budgeted');
  assert.equal(usage.budget_usd, 0.025);
  assert.equal(usage.spent_usd, 0.02);
  assert.equal(usage.spent_list_usd, 0.02);
  assert.equal(usage.spent_actual_usd, 0.016);
  assert.equal(usage.budget_basis, 'list');
  assert.equal(usage.reserved_usd, 0);
  assert.equal(usage.remaining_usd, 0.005);
  assert.match(usage.reset_at, /^\d{4}-\d{2}-\d{2}T00:00:00\+00:00$/);
  const ownBudget = await call('/api/usage/budget?token_id=someone-else', 'GET', undefined, issued.token);
  assert.equal(ownBudget.status, 200);
  assert.equal(ownBudget.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await ownBudget.json(), {
    budget_usd: 0.025, spent_usd: Number(costHeader), reserved_usd: 0, remaining_usd: 0.005, reset_at: usage.reset_at,
  });
  for (const headers of [{ 'x-api-key': issued.token }, { 'x-goog-api-key': issued.token }, { authorization: `token ${issued.token}` }]) {
    const response = await router.fetch(new Request('http://router/api/usage/budget', { headers }));
    assert.equal(response.status, 200);
    assert.equal((await response.json()).spent_usd, Number(costHeader));
  }
  const anonymousBudget = await router.fetch(new Request('http://router/api/usage/budget'));
  assert.equal(anonymousBudget.status, 401);
  const anonymousError = await anonymousBudget.json();
  assert.equal(anonymousError.type, 'error');
  assert.equal(anonymousError.error.type, 'authentication_error');
  assert.equal((await call('/api/usage/budget', 'GET', undefined, 'budget-operator')).status, 401);

  // The next request's worst case (its prompt plus max_tokens) no longer fits.
  response = await chat('priced');
  assert.equal(response.status, 429);
  const retryAfter = Number(response.headers.get('retry-after'));
  assert.ok(retryAfter >= 1 && retryAfter <= DAY, `Retry-After ${retryAfter}`);
  const refusal = await response.json();
  assert.equal(refusal.type, 'error');
  assert.equal(refusal.error.type, 'rate_limit_error');
  assert.equal(refusal.error.code, 'budget_exceeded');
  assert.equal(refusal.error.remaining_usd, 0.005);
  assert.equal(refusal.error.reset_at, usage.reset_at);
  assert.equal(calls, 1, 'a refused request never reaches the upstream');

  // A model the budget cannot price is refused before the upstream too.
  response = await chat('unpriced');
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error.code, 'budget_price_unknown');
  assert.equal(calls, 1);

  // The same usage and rates produce the same cost over both transports.
  const streamed = await core.tokens.issue({ label: 'streamed', budget_usd: 1 });
  const hold = await core.tokens.admitSpending(streamed.id, 0, () => 10_000);
  assert.equal(hold.verdict, 'admitted');
  const reserved = await call('/api/usage/budget', 'GET', undefined, streamed.token);
  assert.deepEqual(await reserved.json(), {
    budget_usd: 1, spent_usd: 0, reserved_usd: 0.01, remaining_usd: 0.99, reset_at: null,
  });
  await core.tokens.settle(streamed.id, 0, 0, { budgeted: true, reserved_microusd: 10_000, actual_microusd: 0 });
  response = await call('/v1/chat/completions', 'POST', { model: 'priced', stream: true, max_tokens: 1_000, messages: [{ role: 'user', content: 'hi' }] }, streamed.token);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-router-cost-usd'), null);
  const frames = (await response.text()).split('\n').filter(line => line.startsWith('data: ')).map(line => line.slice(6));
  assert.equal(frames.pop(), '[DONE]');
  assert.equal(JSON.parse(frames.pop()).type, 'ping');
  assert.equal(JSON.parse(frames.at(-1)).usage.cost_usd, Number(costHeader));
  assert.equal(frames.filter(frame => Object.hasOwn(JSON.parse(frame).usage ?? {}, 'cost_usd')).length, 1);
  assert.equal(calls, 2);
  assert.deepEqual([(await core.tokens.get(streamed.id)).budget.spent_microusd, (await core.tokens.get(streamed.id)).budget.reserved_microusd], [20_000, 0]);

  response = await call('/api/management/tokens', 'POST', { label: 'discounted', budget_usd: 0.018, budget_basis: 'actual' }, 'budget-operator');
  assert.equal(response.status, 200, await response.clone().text());
  const discounted = await response.json();
  assert.equal(discounted.budget_basis, 'actual');

  response = await chat('priced', discounted.token);
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(response.headers.get('x-router-cost-usd'), '0.016');
  await response.text();
  assert.deepEqual(await (await call('/api/usage/budget', 'GET', undefined, discounted.token)).json(), {
    budget_usd: 0.018, spent_usd: 0.016, reserved_usd: 0, remaining_usd: 0.002, reset_at: null,
  });
  response = await call('/api/management/usage', 'GET', undefined, 'budget-operator');
  const actual = Object.values((await response.json()).token_budgets).find(row => row.label === 'discounted');
  assert.equal(actual.budget_basis, 'actual');
  assert.equal(actual.spent_list_usd, 0.02);
  assert.equal(actual.spent_actual_usd, 0.016);
  assert.equal(actual.remaining_usd, 0.002);

  response = await chat('priced', discounted.token);
  assert.equal(response.status, 429);
  assert.equal((await response.json()).error.remaining_usd, 0.002);
  assert.equal(calls, 3);

  const actualStream = await core.tokens.issue({ budget_usd: 1, budget_basis: 'actual' });
  response = await call('/v1/chat/completions', 'POST', { model: 'priced', stream: true, max_tokens: 1_000, messages: [{ role: 'user', content: 'hi' }] }, actualStream.token);
  assert.equal(response.status, 200);
  const event = (await response.text()).split('\n').find(line => line.startsWith('data: ') && line.includes('"usage"'));
  assert.equal(JSON.parse(event.slice(6)).usage.cost_usd, 0.016);
  assert.equal((await (await call('/api/usage/budget', 'GET', undefined, actualStream.token)).json()).spent_usd, 0.016);

  const client = await core.tokens.issue({ label: 'unbudgeted' });
  response = await call('/v1/chat/completions', 'POST', { model: 'unpriced', max_tokens: 10, messages: [{ role: 'user', content: 'hi' }] }, client.token);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-router-cost-usd'), null);
  await response.text();
  assert.equal(calls, 5);
  for (const [model, expected] of [['priced', '0.02'], ['free', '0'], ['priced-without-usage', null]]) {
    response = await call('/v1/chat/completions', 'POST', { model, max_tokens: 10, messages: [{ role: 'user', content: 'hi' }] }, client.token);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-router-cost-usd'), expected);
    await response.text();
  }
  for (const [model, expected] of [['unpriced', undefined], ['free', 0]]) {
    response = await call('/v1/chat/completions', 'POST', { model, stream: true, stream_options: { include_usage: model === 'unpriced' }, max_tokens: 10, messages: [{ role: 'user', content: 'hi' }] }, client.token);
    const [frame] = (await response.text()).split('\n').filter(line => line.startsWith('data: ') && line.includes('"usage"'));
    assert.equal(JSON.parse(frame.slice(6)).usage.cost_usd, expected);
  }
  assert.deepEqual(await (await call('/api/usage/budget', 'GET', undefined, client.token)).json(), {
    budget_usd: null, spent_usd: 0, reserved_usd: 0, remaining_usd: null, reset_at: null,
  });
  const head = await call('/api/usage/budget', 'HEAD', undefined, client.token);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  await core.tokens.revoke(client.id);
  assert.equal((await call('/api/usage/budget', 'GET', undefined, client.token)).status, 401);
});

test('the client budget returns a private 503 when its store cannot read the authenticated record', async () => {
  const router = createNativeRouter({
    core: { tokens: { async budgetUsageFor() { throw new Error('test store failure'); } } },
    authenticate: () => ({ sub: 'issued-test-subject' }),
  });
  const response = await router.fetch(new Request('http://router/api/usage/budget'));
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await response.json(), {
    type: 'error', error: { type: 'api_error', message: 'Token budget is unavailable' },
  });
});

test('legacy list spend survives rotation to actual basis and both ledgers reset together', async () => {
  const dayStart = 20_000 * DAY;
  let now = dayStart + 100;
  const store = new MemoryTokenStore();
  const tokens = new TokenManager({ secret, store, clock: () => now });
  await assert.rejects(tokens.issue({ budget_basis: 'actual' }), /budget_basis needs budget_usd/);
  await assert.rejects(tokens.issue({ budget_basis: 'other', budget_usd: 1 }), /budget_basis must be/);
  const { id } = await tokens.issue({ budget_usd: 0.001, budget_reset: 'daily' });
  await store.transaction(records => {
    const budget = records.get(id).budget;
    delete budget.basis;
    delete budget.spent_actual_microusd;
    budget.spent_microusd = 700;
  });

  const replacement = await tokens.rotate(id, { budget_basis: 'actual' });
  const held = await tokens.admitSpending(replacement.id, 0, () => ({ list: 500, actual: 200 }));
  assert.equal(held.reserved_microusd, 200);
  await tokens.settle(replacement.id, 0, 0, {
    budgeted: true, reserved_microusd: 200, list_microusd: 500, actual_microusd: 200,
  });
  const usage = (await tokens.budgetUsages())[replacement.id];
  assert.deepEqual([usage.spent_list_usd, usage.spent_actual_usd, usage.remaining_usd], [0.0012, 0.0009, 0.0001]);

  now = dayStart + DAY;
  const reset = (await tokens.budgetUsages())[replacement.id];
  assert.deepEqual([reset.spent_list_usd, reset.spent_actual_usd, reset.remaining_usd], [0, 0, 0.001]);
});

test('failover reprices a dollar reservation before forwarding to a second provider', { timeout: 10_000 }, async () => {
  const tokens = new TokenManager({ secret, store: new MemoryTokenStore() });
  const { token, id } = await tokens.issue({ budget_usd: 0.001, budget_basis: 'actual' });
  const core = {
    tokens,
    config: {
      account_failover: true,
      pricing: { model: [{ name: 'shared', 'input-per-mtok': 10, 'output-per-mtok': 20 }] },
    },
    candidates: async () => [
      { provider: 'flat', account: 'flat', kind: 'openai-compatible', protocol: 'chat', model: 'shared', base_url: 'https://flat.example/v1', cost_multiplier: 0 },
      { provider: 'metered', account: 'metered', kind: 'openai-compatible', protocol: 'chat', model: 'shared', base_url: 'https://metered.example/v1' },
    ],
  };
  const attempts = [];
  const router = createNativeRouter({ core, fetch: async url => {
    attempts.push(url.hostname);
    return new Response('unavailable', { status: 503 });
  } });
  const response = await router.fetch(new Request('http://router/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'shared', max_tokens: 100, messages: [{ role: 'user', content: 'hi' }] }),
  }));
  assert.equal(response.status, 429, await response.clone().text());
  assert.equal((await response.json()).error.code, 'budget_exceeded');
  assert.deepEqual(attempts, ['flat.example']);
  const record = await tokens.get(id);
  assert.equal(record.used_requests, 1);
  assert.equal(record.budget.reserved_microusd, 0);
});

test('failover refuses a dollar reservation whose token was revoked or removed', async () => {
  const tokens = new TokenManager({ secret, store: new MemoryTokenStore() });
  for (const ephemeral of [false, true]) {
    const { id } = await tokens.issue({ budget_usd: 0.001, budget_basis: 'actual', ephemeral });
    const held = await tokens.admitSpending(id, 10, () => ({ list: 500, actual: 200 }));
    assert.equal(held.reserved_microusd, 200);
    await tokens.revoke(id);
    if (ephemeral) await tokens.issue({});
    await assert.rejects(
      tokens.replaceSpending(id, held.reserved_microusd, () => assert.fail('an inactive token reached price lookup')),
      { code: 'revoked', status: 401 },
    );
    await tokens.settle(id, 10, 0, { budgeted: true, reserved_microusd: held.reserved_microusd });
    if (!ephemeral) assert.equal((await tokens.get(id)).budget.reserved_microusd, 0);
  }
});

test('a custom list-only token manager receives numeric quotes across failover', { timeout: 10_000 }, async () => {
  const tokens = new TokenManager({ secret, store: new MemoryTokenStore() });
  const { token, id } = await tokens.issue({ budget_usd: 0.01 });
  let listQuote, settlement;
  const core = {
    tokens: {
      validate: tokens.validate.bind(tokens),
      async admitSpending(tokenId, reserve, quoteList) {
        const { verdict, budgeted } = await tokens.admitSpending(tokenId, reserve, () => {
          listQuote = quoteList();
          assert.equal(typeof listQuote, 'number');
          return listQuote;
        });
        return { verdict, budgeted };
      },
      settle(tokenId, reserve, usage, money) {
        settlement = money;
        return tokens.settle(tokenId, reserve, usage, money);
      },
    },
    config: {
      account_failover: true,
      pricing: { model: [{ name: 'shared', 'input-per-mtok': 10, 'output-per-mtok': 20 }] },
    },
    candidates: async () => [
      { provider: 'unavailable', account: 'unavailable', kind: 'openai-compatible', protocol: 'chat', model: 'shared', base_url: 'https://unavailable.example/v1' },
      { provider: 'discounted', account: 'discounted', kind: 'openai-compatible', protocol: 'chat', model: 'shared', base_url: 'https://discounted.example/v1', cost_multiplier: 0.8 },
    ],
  };
  const attempts = [];
  const router = createNativeRouter({ core, fetch: async url => {
    attempts.push(url.hostname);
    if (url.hostname === 'unavailable.example') return new Response('unavailable', { status: 503 });
    return Response.json({ id: 'chatcmpl-legacy', model: 'shared', choices: [{ index: 0, message: { role: 'assistant', content: 'hi' }, finish_reason: 'stop' }], usage: { prompt_tokens: 60, completion_tokens: 40, total_tokens: 100 } });
  } });
  const response = await router.fetch(new Request('http://router/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'shared', max_tokens: 100, messages: [{ role: 'user', content: 'hi' }] }),
  }));
  assert.equal(response.status, 200, await response.clone().text());
  assert.deepEqual(attempts, ['unavailable.example', 'discounted.example']);
  assert.ok(listQuote > 0);
  assert.deepEqual(settlement, { budgeted: true, reserved_microusd: listQuote, actual_microusd: 1_400 });
  const record = await tokens.get(id);
  assert.equal(record.used_requests, 1);
  assert.equal(record.budget.reserved_microusd, 0);
});
