// Issue #840: the `openai-chat` server-application client kind.
// Source contract: src/clients.rs, src/client_policy.rs,
// src/proxy_openai_resource.rs and src/token_admin.rs.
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

const secret = 'openai-chat-independent-signing-key-840';
const refused = /an openai-chat token may only call Chat Completions on \/api\/services\/openai\/v1/;

test('openai-chat is a bindable client kind with a dollar budget', async () => {
  const tokens = new TokenManager({ secret, store: new MemoryTokenStore() });
  const issued = await tokens.issue({ client_kind: ' OpenAI-Chat ', principal_id: 'primary', account: 'primary', budget_usd: 2.5, budget_reset: 'daily' });
  assert.equal(issued.record.client_kind, 'openai-chat');
  assert.equal(issued.record.budget.reset, 'daily');
  assert.equal(issued.record.budget.basis, 'list');
  await assert.rejects(tokens.issue({ client_kind: 'openai-chat-x', principal_id: 'primary', account: 'primary' }), /invalid client\/principal\/account binding/);
});

test('a server application reaches an OpenAI-compatible provider on the OpenAI mount only', async t => {
  const traceEnabled = process.env.ROUTER_OPENAI_CHAT_TEST_TRACE === '1' || process.env.RUNNER_DEBUG === '1';
  const started = performance.now();
  const trace = stage => {
    if (traceEnabled) console.error(`[openai-chat test +${Math.round(performance.now() - started)}ms] ${stage}`);
  };
  trace('creating temporary fixture');
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'router-openai-chat-')));
  t.after(async () => {
    trace('removing temporary fixture');
    await rm(dir, { recursive: true, force: true });
    trace('temporary fixture removed');
  });
  let calls = 0;
  const upstream = createServer(async (request, response) => {
    calls++;
    trace('fixture accepted upstream request');
    for await (const _ of request);
    trace('fixture read upstream request body');
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ id: 'chatcmpl-1', object: 'chat.completion', model: 'gpt-oss-120b', choices: [{ index: 0, message: { role: 'assistant', content: 'scored' }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 } }));
    trace('fixture ended upstream response');
  });
  trace('opening fixture listener');
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  trace('fixture listener ready');
  t.after(() => new Promise(resolve => {
    trace('closing fixture listener');
    upstream.close(() => {
      trace('fixture listener closed');
      resolve();
    });
    upstream.closeAllConnections();
  }));
  const config = {
    token_secret: secret, token_admin_key: 'openai-chat-operator', storage_policy: 'memory', data_dir: dir,
    providers: [{ name: 'neuraldeep', kind: 'openai-compatible', base_url: `http://127.0.0.1:${upstream.address().port}/v1`, api_key: 'upstream-key', models: ['gpt-oss-120b'], supported_clients: ['openai-chat'], cost_multiplier: 0.8 }],
    accounts: [{ name: 'primary', provider: 'neuraldeep' }],
    // A budgeted token only reaches a model with a known price (issue #835).
    pricing: { model: [{ name: 'gpt-oss-120b', 'input-per-mtok': 1, 'output-per-mtok': 2 }] },
  };
  trace('creating router core');
  const core = await createRouterCore({ config, env: {} });
  const router = createNativeRouter({ core, peer: '127.0.0.1' });
  const call = (path, body, token, method = 'POST') => {
    trace(`router received ${method} ${path}`);
    const response = router.fetch(new Request(`http://router${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'python-httpx/0.28.1' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }));
    return traceEnabled ? response.then(result => {
      trace(`router returned ${result.status} for ${method} ${path}`);
      return result;
    }) : response;
  };

  let response = await call('/api/management/tokens/client', {
    client_kind: 'openai-chat', ttl_hours: 1, budget_usd: 2.5, budget_reset: 'daily', budget_basis: 'actual',
  }, 'openai-chat-operator');
  assert.equal(response.status, 200, await response.clone().text());
  const issued = await response.json();
  assert.equal(issued.client_kind, 'openai-chat');
  assert.ok(issued.id);
  assert.equal(issued.budget_usd, 2.5);
  assert.equal(issued.budget_reset, 'daily');
  assert.equal(issued.budget_basis, 'actual');

  response = await call('/api/services/openai/v1/models', undefined, issued.token, 'GET');
  assert.equal(response.status, 200, await response.clone().text());
  assert.deepEqual((await response.json()).data.map(model => model.id), ['gpt-oss-120b']);

  const chat = { model: 'gpt-oss-120b', messages: [{ role: 'user', content: 'Score this resume.' }] };
  response = await call('/api/services/openai/v1/chat/completions', chat, issued.token);
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(response.headers.get('x-router-cost-usd'), '0.000004');
  assert.equal((await response.json()).choices[0].message.content, 'scored');
  assert.equal(calls, 1);
  response = await call('/api/usage/budget', undefined, issued.token, 'GET');
  assert.equal(response.status, 200, await response.clone().text());
  const clientBudget = await response.json();
  assert.equal(clientBudget.budget_usd, 2.5);
  assert.equal(clientBudget.spent_usd, 0.000004);

  response = await call('/api/management/usage', undefined, 'openai-chat-operator', 'GET');
  const usage = (await response.json()).token_budgets[issued.id];
  assert.equal(usage.budget_usd, 2.5);
  assert.equal(usage.budget_basis, 'actual');
  assert.equal(usage.spent_usd, 0.000005);
  assert.equal(usage.spent_list_usd, 0.000005);
  assert.equal(usage.spent_actual_usd, 0.000004);

  for (const path of ['/api/services/codex/v1/chat/completions', '/api/services/qwen/v1/chat/completions']) {
    response = await call(path, chat, issued.token);
    assert.equal(response.status, 403, path);
    assert.match(await response.text(), refused);
  }
  response = await call('/api/services/openai/v1/responses', { model: 'gpt-oss-120b', input: 'Score this resume.' }, issued.token);
  assert.equal(response.status, 403);
  response = await call('/api/services/openai/v1/images/generations', { model: 'gpt-oss-120b', prompt: 'a resume' }, issued.token);
  assert.equal(response.status, 403);
  assert.equal(calls, 1, 'a refused request must not reach the provider');
  trace('test assertions completed');
});

test('a provider may list openai-chat in supported_clients but not an unknown name', async t => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'router-openai-chat-provider-')));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const core = await createRouterCore({ config: { token_secret: secret, token_admin_key: 'openai-chat-operator', storage_policy: 'memory', data_dir: dir }, env: {} });
  const router = createNativeRouter({ core, peer: '127.0.0.1' });
  const upsert = supported => router.fetch(new Request('http://router/api/management/providers', { method: 'POST', headers: { authorization: 'Bearer openai-chat-operator', 'content-type': 'application/json' }, body: JSON.stringify({ name: 'neuraldeep', kind: 'openai-compatible', base_url: 'https://api.example.test/v1', api_key: 'sk-test', models: ['gpt-oss-120b'], supported_clients: supported }) }));
  let response = await upsert(['openai-chat']);
  assert.equal(response.status, 200, await response.clone().text());
  assert.deepEqual((await response.json()).supported_clients, ['openai-chat']);
  response = await upsert(['openai-chat-x']);
  assert.equal(response.status, 400, await response.clone().text());
});
