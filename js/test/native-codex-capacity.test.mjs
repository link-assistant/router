import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
import {createServer, request} from 'node:http';
import {performance} from 'node:perf_hooks';
import test from 'node:test';

import {createNativeRouter} from '../src/server.mjs';
import {encodeWebSocketFrame, WebSocketInspector} from '../src/websocket-relay.mjs';
import {retryCodexCapacity} from '../src/codex-capacity.mjs';
import {TokenManager} from '../src/tokens.mjs';

const route = '/api/services/codex/v1/responses';
const overload = {code: 'server_is_overloaded'};
const failed = {type: 'response.failed', response: {id: 'failed', error: overload}};
const created = id => ({type: 'response.created', response: {id, output: []}});
const completed = {type: 'response.completed', response: {id: 'success', usage: {total_tokens: 5}}};
const delta = {type: 'response.output_text.delta', delta: '雪'};
const data = event => `data: ${JSON.stringify(event)}\r\n\r\n`;
const success = data(created('success')) + data(delta) + data(completed);
const oldAttempt = data(created('failed')) + data(failed);
const bearer = 'Bearer router-token';

function routerCore(baseUrl = 'http://example.test', usage = {}) {
  return {
    config: {account_failover: false},
    nativeCandidates: () => [{
      provider: 'codex',
      provider_kind: 'codex',
      destination_kind: 'subscription',
      account: 'primary',
      api_key: 'fixture-secret',
      base_url: baseUrl,
    }],
    tokens: {
      validate: () => ({sub: 'test-token', client_kind: 'codex', principal_id: 'p'}),
      admit: () => { usage.admitted = (usage.admitted ?? 0) + 1; return 'admitted'; },
      settle: (_id, _reserved, tokens) => { (usage.settled ??= []).push(tokens); },
    },
  };
}

function post(path = route, signal) {
  return new Request(`http://router${path}`, {
    method: 'POST',
    headers: {authorization: bearer, 'content-type': 'application/json'},
    body: '{"model":"gpt-5","store":false,"input":"雪"}',
    signal,
  });
}

function eventStream(text, contentType = 'text/event-stream') {
  const bytes = Buffer.from(text);
  return new Response(new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.subarray(i, i + 7));
      controller.close();
    },
  }), {headers: {'content-type': contentType}});
}

test('Codex Responses retries HTTP and fragmented in-band overload with exponential delays', {timeout: 5000}, async () => {
  const seen = [], usage = {};
  const router = createNativeRouter({
    core: routerCore(undefined, usage),
    fetch: async (url, init) => {
      seen.push({url: String(url), now: performance.now(), auth: init.headers.get('authorization'), encoding: init.headers.get('accept-encoding'), body: String(init.body)});
      if (seen.length === 1) return Response.json({error: overload}, {status: 503});
      if (seen.length === 2) return eventStream(oldAttempt, 'application/json');
      return eventStream(success);
    },
  });
  const response = await router.fetch(post());
  assert.equal(response.status, 200);
  assert.equal(await response.text(), success);
  assert.equal(seen.length, 3);
  for (const attempt of seen) {
    assert.equal(attempt.url, 'http://example.test/v1/responses');
    assert.equal(attempt.auth, 'Bearer fixture-secret');
    assert.equal(attempt.encoding, 'identity');
    assert.equal(attempt.body, seen[0].body);
  }
  assert.ok(seen[1].now - seen[0].now >= 240);
  assert.ok(seen[2].now - seen[1].now >= 490);
  assert.equal(usage.admitted, 1);
  assert.equal(usage.settled.length, 1);
});

test('priced native Responses changes only the final usage event', {timeout: 4000}, async () => {
  const usage = {}, core = routerCore(undefined, usage);
  core.config.pricing = { model: [{ name: 'gpt-5', 'input-per-mtok': 10, 'output-per-mtok': 20 }] };
  const prefix = ': heartbeat\r\n\r\n' + data(created('success')) + data(delta);
  const finalUsage = {input_tokens: 3, output_tokens: 2, total_tokens: 5};
  const event = {...completed, response: {...completed.response, usage: {...finalUsage, cost_usd: 999}}};
  const router = createNativeRouter({core, fetch: async () => eventStream(prefix + data(event))});
  const response = await router.fetch(post());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-router-cost-usd'), null);
  assert.equal(await response.text(), prefix + data({
    ...event, response: {...event.response, usage: {...finalUsage, cost_usd: 0.00007}},
  }));
  assert.deepEqual(usage.settled, [5]);
});

test('priced native image streams report the cost of the final image', {timeout: 4000}, async () => {
  const usage = {}, core = routerCore(undefined, usage);
  core.config.pricing = { model: [{ name: 'gpt-5', 'input-per-mtok': 10, 'output-per-mtok': 20 }] };
  const prefix = ': heartbeat\r\n\r\n';
  const finalUsage = {input_tokens: 3, output_tokens: 2, total_tokens: 5};
  for (const [action, type] of [['generations', 'image_generation.completed'], ['edits', 'image_edit.completed']]) {
    const event = {type, b64_json: 'YQ=='.repeat(256 * 1024), usage: finalUsage};
    const bytes = Buffer.from(prefix + data(event));
    const router = createNativeRouter({core, fetch: async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(bytes.subarray(0, 100));
        controller.enqueue(bytes.subarray(100));
        controller.close();
      },
    }), {headers: {'content-type': 'text/event-stream; charset=utf-8'}})});
    const response = await router.fetch(new Request(`http://router/api/services/codex/v1/images/${action}`, {
      method: 'POST',
      headers: {authorization: bearer, 'content-type': 'application/json'},
      body: JSON.stringify({model: 'gpt-5', prompt: 'A snow-covered tree', stream: true}),
    }));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-router-cost-usd'), null);
    assert.equal(response.headers.get('content-type'), 'text/event-stream; charset=utf-8');
    assert.equal(await response.text(), prefix + data({...event, usage: {...finalUsage, cost_usd: 0.00007}}));
  }
  assert.deepEqual(usage.settled, [5, 5]);
});

test('priced native JSON preserves the response at and above the inspection limit', {timeout: 4000}, async () => {
  const usage = {}, core = routerCore(undefined, usage);
  core.config.pricing = { model: [{ name: 'gpt-5', 'input-per-mtok': 10, 'output-per-mtok': 20 }] };
  const raw = Buffer.from(JSON.stringify({data: [{b64_json: 'YQ=='}], usage: {
    input_tokens: 3, output_tokens: 2, total_tokens: 5,
  }}, null, 2));
  for (const [maxResponseBytes, cost] of [[raw.length, '0.00007'], [32, null]]) {
    const router = createNativeRouter({core, maxResponseBytes, fetch: async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(raw.subarray(0, 20));
        controller.enqueue(raw.subarray(20, 40));
        controller.enqueue(raw.subarray(40));
        controller.close();
      },
    }), {headers: {'content-type': 'application/json; charset=utf-8'}})});
    const response = await router.fetch(new Request('http://router/api/services/codex/v1/images/generations', {
      method: 'POST',
      headers: {authorization: bearer, 'content-type': 'application/json'},
      body: JSON.stringify({model: 'gpt-5', prompt: 'A snow-covered tree'}),
    }));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-router-cost-usd'), cost);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), raw);
  }
  assert.deepEqual(usage.settled, [5, 0]);
});

test('Codex compaction retries the exact overload message and preserves the successful body', {timeout: 4000}, async () => {
  let attempts = 0;
  const router = createNativeRouter({
    core: routerCore(),
    fetch: async () => ++attempts === 1
      ? Response.json({error: {message: 'Selected model is at capacity. Please try a different model.'}}, {status: 503})
      : Response.json({id: 'compacted', output: []}),
  });
  const response = await router.fetch(post(`${route}/compact`));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {id: 'compacted', output: []});
  assert.equal(attempts, 2);
});

test('a budgeted Codex subscription records list usage for Responses and compaction', {timeout: 4000}, async () => {
  const core = routerCore();
  const {config} = core;
  delete core.config;
  core.tokens = new TokenManager({secret: 'codex-budget-fixture-secret'});
  config.pricing = {model: [{name: 'gpt-5', 'input-per-mtok': 10, 'output-per-mtok': 20}]};
  const binding = {client_kind: 'codex', principal_id: 'primary', account: 'primary', budget_usd: 0.001};
  const {token, id} = await core.tokens.issue({...binding, budget_basis: 'actual'});
  const {token: listToken} = await core.tokens.issue(binding);
  const forwarded = [];
  const router = createNativeRouter({core, config, fetch: async url => {
    forwarded.push(url.pathname);
    return Response.json({id: 'resp_budget', usage: {input_tokens: 100, output_tokens: 50}});
  }});
  const send = (path, credential, model = 'gpt-5') => router.fetch(new Request(`http://router${path}`, {
    method: 'POST',
    headers: {authorization: `Bearer ${credential}`, 'content-type': 'application/json'},
    body: JSON.stringify({model, store: false, input: 'budget fixture', max_output_tokens: 100}),
  }));

  for (const path of [route, `${route}/compact`]) {
    const response = await send(path, token);
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal(response.headers.get('x-router-cost-usd'), '0');
    await response.text();
  }
  const refused = await send(route, listToken);
  assert.equal(refused.status, 429);
  assert.equal((await refused.json()).error.code, 'budget_exceeded');
  const unpriced = await send(route, token, 'unknown-price');
  assert.equal(unpriced.status, 200);
  assert.equal(unpriced.headers.get('x-router-cost-usd'), null);
  await unpriced.text();
  assert.deepEqual(forwarded, ['/v1/responses', '/v1/responses/compact', '/v1/responses']);
  const usage = (await core.tokens.budgetUsages())[id];
  assert.deepEqual([usage.spent_list_usd, usage.spent_actual_usd, usage.reserved_usd], [0.004, 0, 0]);
});

test('a configured relay rule takes precedence over Codex HTTP capacity retry', {timeout: 4000}, async () => {
  const core = routerCore();
  core.candidates = () => [{...core.nativeCandidates()[0], protocol: 'responses'}];
  core.accounts = {records: new Map([['primary', {policy: {
    request_scoped_errors: [{status: 503, match: 'server_is_overloaded', action: 'relay'}],
  }}]])};
  core.reportFailure = () => 'relay';
  let attempts = 0;
  const router = createNativeRouter({core, fetch: async () => {
    attempts++;
    return Response.json({error: overload}, {status: 503});
  }});

  const response = await router.fetch(post('/v1/responses'));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {error: overload});
  assert.equal(attempts, 1);
});

test('preserves unrelated 503s, long Retry-After, and capacity failures after output', {timeout: 4000}, async () => {
  const fixtures = [
    () => Response.json({error: {code: 'service_unavailable'}}, {status: 503}),
    () => Response.json({error: overload}, {status: 503, headers: {'retry-after': '60'}}),
    () => eventStream(data(created('partial')) + data(delta) + data(failed)),
  ];
  for (const fixture of fixtures) {
    let attempts = 0;
    const expected = await fixture().text();
    const router = createNativeRouter({core: routerCore(), fetch: async () => { attempts++; return fixture(); }});
    const response = await router.fetch(post());
    assert.equal(await response.text(), expected);
    assert.equal(attempts, 1);
  }
});

test('persistent capacity stops after three retries and returns the last bytes and headers', {timeout: 5000}, async () => {
  let attempts = 0;
  const router = createNativeRouter({
    core: routerCore(),
    fetch: async () => Response.json({error: {...overload, message: `attempt ${++attempts}`}}, {
      status: 503,
      headers: {'x-request-id': `fixture-${attempts}`},
    }),
  });
  const response = await router.fetch(post());
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('x-request-id'), 'fixture-4');
  assert.deepEqual(await response.json(), {error: {...overload, message: 'attempt 4'}});
  assert.equal(attempts, 4);
});

test('a disconnect cancels capacity backoff and a failed replay preserves the previous response', {timeout: 4000}, async () => {
  const controller = new AbortController();
  let attempts = 0;
  const aborted = retryCodexCapacity(async () => {
    attempts++;
    setTimeout(() => controller.abort(new Error('client disconnected')), 15);
    return Response.json({error: overload}, {status: 503});
  }, controller.signal);
  await assert.rejects(aborted, /abort/i);
  assert.equal(attempts, 1);

  const response = await retryCodexCapacity(async () => {
    if (++attempts > 2) throw new Error('upstream disconnected');
    return eventStream(oldAttempt);
  }, new AbortController().signal);
  assert.equal(await response.text(), oldAttempt);
  assert.equal(attempts, 3);
});

test('Codex WebSocket replays only the uncommitted turn and settles it once', {timeout: 5000}, async t => {
  const requests = [], sockets = [];
  const vendor = createServer();
  vendor.on('upgrade', (incoming, socket) => {
    sockets.push(socket);
    const accept = createHash('sha1')
      .update(incoming.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
      .digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const inspector = new WebSocketInspector({masked: true, onMessage(opcode, payload) {
      if (opcode !== 1) return;
      requests.push(payload.toString());
      const events = requests.length === 1
        ? [created('failed'), {type: 'error', status: 503, error: overload}]
        : [created('success'), delta, completed];
      socket.write(Buffer.concat(events.map(event => encodeWebSocketFrame(1, Buffer.from(JSON.stringify(event)), false))));
    }});
    socket.on('data', chunk => inspector.feed(chunk).catch(() => socket.destroy()));
  });
  await new Promise(resolve => vendor.listen(0, '127.0.0.1', resolve));
  t.after(() => { for (const socket of sockets) socket.destroy(); vendor.close(); });
  const core = routerCore(`http://127.0.0.1:${vendor.address().port}`);
  core.tokens = new TokenManager({secret: 'codex-websocket-budget-fixture'});
  core.config.pricing = {model: [{name: 'gpt-5', 'input-per-mtok': 10, 'output-per-mtok': 20}]};
  const {token, id} = await core.tokens.issue({
    client_kind: 'codex', principal_id: 'primary', account: 'primary', budget_usd: 0.001, budget_basis: 'actual',
  });
  const router = createNativeRouter({core});
  await router.listen({port: 0});
  t.after(() => router.close());
  const {socket, head} = await new Promise((resolve, reject) => {
    const client = request(`http://127.0.0.1:${router.address.port}${route}`, {headers: {
      authorization: `Bearer ${token}`,
      connection: 'Upgrade',
      upgrade: 'websocket',
      'sec-websocket-key': randomBytes(16).toString('base64'),
      'sec-websocket-version': '13',
    }});
    client.on('response', response => reject(new Error(`Upgrade returned ${response.statusCode}`)));
    client.on('error', reject);
    client.on('upgrade', (_response, socket, head) => resolve({socket, head}));
    client.end();
  });
  sockets.push(socket);
  const events = [];
  await new Promise((resolve, reject) => {
    const inspector = new WebSocketInspector({masked: false, onMessage(opcode, payload) {
      if (opcode !== 1) return;
      const event = JSON.parse(payload);
      events.push(event);
      if (['error', 'response.completed', 'response.failed'].includes(event.type)) resolve();
    }});
    let pending = inspector.feed(head);
    socket.on('data', chunk => { pending = pending.then(() => inspector.feed(chunk)); pending.catch(reject); });
    socket.once('error', reject);
    socket.write(encodeWebSocketFrame(1, Buffer.from(JSON.stringify({type: 'response.create', model: 'gpt-5', input: '雪'}))));
  });
  assert.deepEqual(events, [created('success'), delta, completed]);
  assert.equal(requests.length, 2);
  assert.equal(requests[0], requests[1]);
  const record = await core.tokens.get(id);
  assert.equal(record.used_requests, 1);
  assert.equal(record.used_tokens, 5);
  const usage = (await core.tokens.budgetUsages())[id];
  assert.deepEqual([usage.spent_list_usd, usage.spent_actual_usd, usage.reserved_usd], [0.0001, 0, 0]);
  socket.destroy();
});
