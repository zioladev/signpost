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
