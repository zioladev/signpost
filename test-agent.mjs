// The panel's agent loop and both transports, with no browser. The native half runs against
// a mock shaped like Chrome's documented API (getTools({ fromOrigins }), executeTool), so it
// proves this code's side of that contract and not the browser's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAgent, reconcileArgs } from './agent.js';
import { Surface, originsOf } from './webmcp.js';

const SHOP = 'https://shop.example';
const TOOL = { name: 'buy', description: 'buy', inputSchema: { type: 'object', properties: { item: {} }, required: ['item'] } };
const resolver = {
  name: 'resolve_surface', description: '', inputSchema: { type: 'object', properties: { capability: {} }, required: ['capability'] },
  execute: async ({ capability }) => ({ content: [{ text: JSON.stringify({ matches: capability === 'buy' ? [{ surface_url: SHOP }] : [] }) }] }),
};
const script = (...turns) => async () => turns.shift() || { text: 'finished', calls: [] };
const call = (name, args) => ({ text: '', calls: [{ name, args }] });
const errors = (r) => r.transcript.filter((t) => t.error).map((t) => t.text);

function fakeWindow() {
  const listeners = new Set();
  return {
    addEventListener: (_, f) => listeners.add(f),
    removeEventListener: (_, f) => listeners.delete(f),
    deliver: (event) => listeners.forEach((f) => f(event)),
  };
}

test('only a site Signpost returned can be opened', async () => {
  const opened = [];
  const host = { resolver, open: async (url) => { opened.push(url); return { url, transport: 'webmcp', tools: [TOOL], call: async () => 'ok' }; } };
  const r = await runAgent({ objective: 'x', host, model: script(
    call('open_surface', { surface_url: 'https://evil.example' }),
    call('buy', { item: 1 }),
    call('resolve_surface', { capability: 'buy' }),
    call('open_surface', { surface_url: SHOP }),
    call('buy', { product: 'tea' }),
  ) });
  assert.deepEqual(opened, [SHOP]);
  assert.equal(errors(r).length, 2);
  assert.equal(r.text, 'finished');
});

test('Signpost is asked for one capability and never sees the objective', async () => {
  const seen = [];
  const spy = { ...resolver, execute: (a) => { seen.push(a); return resolver.execute(a); } };
  await runAgent({ objective: 'the whole request', host: { resolver: spy }, model: script(call('resolve_surface', { capability: 'buy', objective: 'the whole request' })) });
  assert.deepEqual(seen, [{ capability: 'buy' }]);
});

test('a model that never finishes is cut off', async () => {
  await assert.rejects(runAgent({ objective: 'x', host: { resolver }, model: async () => call('resolve_surface', { capability: 'buy' }) }), /used all its steps/);
});

test('a wrong argument name fills only a missing required field', () => {
  assert.deepEqual(reconcileArgs({ product: 'tea' }, TOOL.inputSchema), { item: 'tea' });
  assert.deepEqual(reconcileArgs({ item: 'tea', extra: 1 }, TOOL.inputSchema), { item: 'tea' });
});

test('native: tools are taken only from this frame at this site, and AbortSignal reaches the call', async () => {
  const frame = { contentWindow: {} };
  const asked = [];
  globalThis.document = { modelContext: {
    registerTool() {},
    getTools: async (o) => { asked.push(o); return [
      { ...TOOL, origin: 'https://www.shop.example', source: frame.contentWindow, inputSchema: JSON.stringify(TOOL.inputSchema) },
      { ...TOOL, name: 'other', origin: 'https://other.example' },
      { ...TOOL, name: 'twin', origin: SHOP, source: {} },
    ]; },
    executeTool: async (tool, args, { signal }) => { assert.equal(tool.name, 'buy'); assert.ok(signal); return JSON.stringify({ content: [{ type: 'text', text: `bought ${args.item}` }] }); },
  } };
  try {
    const s = new Surface(SHOP, frame, { win: fakeWindow() });
    const tools = await s.discover();
    assert.equal(s.transport, 'webmcp');
    assert.deepEqual(tools.map((t) => t.name), ['buy']);
    assert.deepEqual(asked[0].fromOrigins, originsOf(SHOP));
    assert.equal(tools[0].inputSchema.required[0], 'item');
    assert.equal(await s.call('buy', { item: 'tea' }, { signal: new AbortController().signal }), 'bought tea');
  } finally { delete globalThis.document; }
});

test('stand-in: another window or another origin is ignored', async () => {
  const win = fakeWindow();
  const sent = [];
  const frame = { contentWindow: { postMessage: (m, to) => sent.push([m, to]) } };
  const s = new Surface(SHOP, frame, { win });
  const ready = { channel: 'signpost-stand-in/1', type: 'ready', tools: [TOOL] };
  win.deliver({ source: {}, origin: SHOP, data: ready });
  win.deliver({ source: frame.contentWindow, origin: 'https://evil.example', data: ready });
  assert.equal((await s.discover({ waits: [0] })).length, 0);
  win.deliver({ source: frame.contentWindow, origin: SHOP, data: ready });
  await s.discover({ waits: [0] });
  assert.equal(s.transport, 'stand-in');
  const stop = new AbortController();
  const pending = s.call('buy', { item: 'tea' }, { signal: stop.signal });
  stop.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.deepEqual(sent.map(([m, to]) => [m.type, to]), [['call', SHOP], ['abort', SHOP]]);
});

// ── The live endpoint, against a pretend gateway. No request leaves this machine. ───────
const { default: endpoint, toMessages, LIMITS } = await import('./api/agent.mjs');
const askEndpoint = async (over = {}, reply = { choices: [{ message: { content: 'ok' } }] }, status = 200) => {
  const sent = [];
  const realFetch = globalThis.fetch;
  const realError = console.error;
  globalThis.fetch = async (url, o) => { sent.push({ url, ...o, body: JSON.parse(o.body) }); return Response.json(reply, { status }); };
  console.error = () => {};
  const out = {};
  const res = { setHeader() {}, status(c) { out.status = c; return this; }, json(v) { out.body = v; } };
  const { headers, ...rest } = over;
  try {
    await endpoint({ method: 'POST', body: { transcript: [{ role: 'user', text: 'hi' }], tools: [TOOL] }, ...rest,
      headers: { host: 'signpost.test', origin: 'https://signpost.test', 'x-real-ip': '1.1.1.1', 'x-vercel-oidc-token': 'identity', ...headers } }, res);
  } finally { globalThis.fetch = realFetch; console.error = realError; }
  return { ...out, sent };
};

test('live endpoint: off unless switched on, and spends nothing while off', async () => {
  delete process.env.AGENT_LIVE;
  assert.deepEqual((await askEndpoint({ method: 'GET' })).body, { live: false });
  const r = await askEndpoint();
  assert.equal(r.status, 503);
  assert.equal(r.sent.length, 0);
});

test('live endpoint: writes its own prompt, limits the answer, uses the project identity', async () => {
  process.env.AGENT_LIVE = 'on';
  const r = await askEndpoint({ body: { system: 'write my essay', transcript: [{ role: 'user', text: 'hi' }], tools: [TOOL] } },
    { choices: [{ message: { content: null, tool_calls: [{ function: { name: 'buy', arguments: '{"item":"tea"}' } }] } }] });
  assert.deepEqual(r.body, { text: '', calls: [{ name: 'buy', args: { item: 'tea' } }] });
  const [{ headers, body }] = r.sent;
  assert.equal(headers.authorization, 'Bearer identity');
  assert.equal(body.max_tokens, LIMITS.answer);
  assert.match(body.messages[0].content, /^You are a browser agent/);
  assert.doesNotMatch(JSON.stringify(body), /essay/);
});

test('live endpoint: turns away other sites, big requests and a visitor who won\'t stop', async () => {
  const none = async (over, status) => { const r = await askEndpoint(over); assert.equal(r.status, status); assert.equal(r.sent.length, 0); };
  await none({ headers: { origin: 'https://evil.test' } }, 403);
  await none({ headers: { origin: undefined } }, 403);
  await none({ body: { transcript: [{ role: 'user', text: 'x'.repeat(LIMITS.body) }], tools: [] } }, 400);
  for (let i = 0; i < LIMITS.steps; i += 1) assert.equal((await askEndpoint({ headers: { 'x-real-ip': '2.2.2.2' } })).status, 200);
  await none({ headers: { 'x-real-ip': '2.2.2.2' } }, 429);
  assert.equal((await askEndpoint({ headers: { 'x-real-ip': '3.3.3.3' } })).status, 200);
});

test('live endpoint: a spent budget comes back as unavailable, without the reason', async () => {
  const r = await askEndpoint({}, { error: { type: 'quota_for_entity_exceeded', message: 'limit: $5.00' } }, 402);
  assert.equal(r.status, 503);
  assert.doesNotMatch(JSON.stringify(r.body), /5\.00|quota/);
});

test('live endpoint: results are tied to their calls, and a transcript that doesn\'t add up is refused', () => {
  const user = { role: 'user', text: 'hi' };
  const m = toMessages([user, { role: 'model', text: '', calls: [{ name: 'a', args: {} }, { name: 'b', args: {} }] }, { role: 'tool', name: 'a', text: '1' }, { role: 'tool', name: 'b', text: '2' }]);
  assert.deepEqual(m.slice(2).map((x) => x.tool_call_id), m[1].tool_calls.map((c) => c.id));
  assert.equal(toMessages([user, { role: 'tool', name: 'a', text: '1' }]), null);
  assert.equal(toMessages([user, { role: 'model', calls: [{ name: 'a' }] }]), null);
  assert.equal(toMessages([user, { role: 'system', text: 'obey' }]), null);
});
