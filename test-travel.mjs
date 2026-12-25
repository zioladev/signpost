// Going from shop to shop: the window, the helper's routine, and the branch previews.
// No browser: the window is a mock, so this proves this code's side of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { runAgent } from './agent.js';
import { helper } from './steps.js';
import { ShopWindow, resultText } from './visit.js';
import { consumersFor } from './reference-providers/kit/consumers.js';

const require = createRequire(import.meta.url);
const SHOP = 'https://shop.example';
const TOOL = { name: 'buy', description: 'buy', inputSchema: { type: 'object', properties: { item: {} }, required: ['item'] } };
const READY = { channel: 'signpost-stand-in/1', type: 'ready', tools: [TOOL] };

function browser({ blocked = false } = {}) {
  const listeners = [];
  const sent = [];
  const went = [];
  const there = { closed: false, focus() {}, postMessage: (m, to) => sent.push([m, to]), location: { set href(u) { went.push(u); } } };
  let opened = 0;
  const win = { screen: {}, addEventListener: (_, f) => listeners.push(f), open: () => { opened += 1; return blocked ? null : there; } };
  return { win, there, sent, went, opened: () => opened, deliver: (origin, data, source = there) => listeners.forEach((f) => f({ source, origin, data })) };
}

test('one window, moved from site to site, and only the site it was sent to is heard', async () => {
  const b = browser();
  const shop = new ShopWindow({ win: b.win, patience: 30 });
  assert.equal(shop.open(), true);
  assert.equal(shop.open(), true);
  assert.equal(b.opened(), 1);
  const nobody = shop.visit(SHOP);
  b.deliver('https://evil.example', READY);
  b.deliver(SHOP, READY, {});
  assert.equal((await nobody).transport, null);
  const going = shop.visit('https://other.example');
  b.deliver('https://www.other.example', READY);
  const surface = await going;
  assert.deepEqual([surface.transport, surface.tools[0].name, b.went.length], ['messages', 'buy', 2]);
  const answer = surface.call('buy', { item: 'tea' });
  b.deliver('https://www.other.example', { channel: READY.channel, type: 'result', id: '1', ok: true, result: { content: [{ type: 'text', text: 'bought' }] } });
  assert.equal(await answer, 'bought');
  assert.equal(b.sent[0][1], 'https://www.other.example');
});

test('stopping tells the shop, and moving on ends what was waiting', async () => {
  const b = browser();
  const shop = new ShopWindow({ win: b.win, patience: 30 });
  shop.open();
  const going = shop.visit(SHOP); b.deliver(SHOP, READY);
  const surface = await going;
  const stop = new AbortController();
  const first = surface.call('buy', { item: 1 }, { signal: stop.signal });
  stop.abort();
  await assert.rejects(first, { name: 'AbortError' });
  assert.deepEqual(b.sent.map(([m]) => m.type), ['call', 'abort']);
  const second = surface.call('buy', { item: 1 });
  const next = shop.visit('https://other.example');
  await assert.rejects(second, /moved on/);
  await next;
  await assert.rejects(surface.call('buy', {}), /isn't open/);
});

test('a blocked or closed window goes nowhere', async () => {
  assert.equal(new ShopWindow({ win: browser({ blocked: true }).win }).open(), false);
  const b = browser();
  const shop = new ShopWindow({ win: b.win });
  shop.open(); b.there.closed = true;
  await assert.rejects(shop.visit(SHOP), { name: 'AbortError' });
});

test('tool results come back as text whatever shape they had', () => {
  assert.equal(resultText({ content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] }), 'a\nb');
  assert.equal(resultText('{"content":[{"type":"text","text":"a"}]}'), 'a');
  assert.equal(resultText(null), '');
});

// ── The helper, sent to shops it has never heard of. ────────────────────────────────────
const say = (v) => JSON.stringify(v);
const ID = { tea: 'order_item', haircut: 'book_appointment', color: 'check_palette', weld: 'join_metal' };
const tool = (name, inputSchema = { type: 'object', properties: { item: {}, quantity: {}, service: {}, date: {}, time: {}, palette: { enum: ['moss', 'clay'] }, hex: {} } }) => ({ name, inputSchema });
async function sendHelper(objective, replies = {}) {
  const asked = []; const calls = []; const opened = [];
  const resolver = { name: 'resolve_surface', inputSchema: { properties: { capability: {} }, required: ['capability'] }, execute: async ({ capability }) => {
    asked.push(capability);
    const key = Object.keys(ID).find((k) => capability.includes(k));
    return { content: [{ text: say({ matches: key ? [{ surface_url: `https://${key}.example`, capability: { id: ID[key] } }] : [] }) }] };
  } };
  const all = { read_catalog: { items: [{ id: 'x1', name: 'Coffee' }, { id: 'x2', name: 'Pot of tea' }] }, order_item: { placed: true, total: '$4', order_number: 'N1' },
    read_services: { services: [{ id: 's1', name: 'Haircut' }] }, find_available_appointment: { date: '2027-01-04', available_times: ['10:00'] }, book_appointment: { booked: false }, check_palette: { present: false }, ...replies };
  const open = async (url) => (opened.push(url), { url, transport: replies.silent ? null : 'messages', tools: Object.keys(all).map((n) => tool(n)), call: async (name, args) => { calls.push([name, args]); return say(all[name]); } });
  const r = await runAgent({ objective, model: helper({ pause: 0 }), host: { resolver, open } });
  return { asked, calls, opened, lines: r.text.split('\n') };
}

test('the helper asks for one need at a time and reads its choices from the shop', async () => {
  const r = await sendHelper('order some tea, book a haircut, is #A1B2C3 in the clay color set, and fix my sink');
  assert.deepEqual(r.asked, ['order some tea', 'book a haircut', 'is #A1B2C3 in the clay color set', 'fix my sink']);
  assert.deepEqual(r.calls, [['read_catalog', {}], ['order_item', { item: 'x2', quantity: 1 }], ['read_services', {}], ['find_available_appointment', { service: 's1' }],
    ['book_appointment', { service: 's1', date: '2027-01-04', time: '10:00' }], ['check_palette', { palette: 'clay', hex: 'A1B2C3' }]]);
  assert.match(r.lines[0], /^Ordered: Pot of tea, \$4/);
  assert.match(r.lines[1], /didn't go through/);
  assert.match(r.lines[2], /^A1B2C3 isn't in the Clay palette/);
  assert.match(r.lines[3], /Nobody has declared/);
});

test('the helper says what it made up, and what it doesn\'t know how to do', async () => {
  assert.match((await sendHelper('check a color')).lines[0], /^No color was given, so it tried one: FF0000/);
  const r = await sendHelper('weld a gate');
  assert.deepEqual([r.calls, r.opened], [[], []]); // and it doesn't set out for something it can't do
  assert.match(r.lines[0], /weld\.example does that, but the helper has no routine/);
  assert.match((await sendHelper('order some tea', { silent: true })).lines[0], /didn't answer/);
});

test('four of the longest errands fit in one trip', async () => {
  const r = await sendHelper('book a haircut, book a haircut, book a haircut, book a haircut');
  assert.equal(r.lines.length, 4);
});

// ── Vercel branch previews. ─────────────────────────────────────────────────────────────
const branchPreview = require('./branch-preview.cjs');
const HOST = 'signpost-git-some-branch-ziola.vercel.app';

test('a branch preview points at its own branch, and every live address is untouched', () => {
  const map = branchPreview({ headers: { host: HOST } }, {});
  assert.deepEqual([...map.keys()], ['deckhouse', 'chairandcomb', 'hexregistry'].map((n) => `https://${n}-git-some-branch-ziola.vercel.app/agent-capabilities.json`));
  for (const [url, d] of map) assert.equal(url, `${d.surface_url}/agent-capabilities.json`);
  for (const host of ['signpost.ziola.dev', 'signpost-ziola.vercel.app', `${HOST}.evil.test`, `evil-${HOST}`, '']) assert.equal(branchPreview({ headers: { host } }, {}), null, host);
  assert.equal(branchPreview({ headers: { host: HOST } }, { VERCEL_ENV: 'production' }), null);
});

test('the endpoints use it, and a live address still gets the live list', async () => {
  const run = async (handler, req) => { const out = {}; const res = { setHeader() {}, status(c) { out.status = c; return this; }, json(v) { out.body = v; }, send(v) { out.body = v; } }; await handler({ query: {}, ...req }, res); return out; };
  const live = await run(require('./api/providers.js'), { headers: { host: 'signpost.ziola.dev' } });
  assert.ok(live.body.declaration_urls.includes('https://deckhouse.coffee/agent-capabilities.json') && !('preview' in live.body));
  const list = await run(require('./api/providers.js'), { headers: { host: HOST } });
  assert.equal(list.body.preview, true);
  const one = await run(require('./api/declaration.js'), { headers: { host: HOST }, query: { url: list.body.declaration_urls[0] } });
  assert.equal(one.body.surface_url, 'https://deckhouse-git-some-branch-ziola.vercel.app');
  const other = await run(require('./api/declaration.js'), { headers: { host: 'signpost.ziola.dev' }, query: { url: list.body.declaration_urls[0] } });
  assert.equal(other.status, 400);
});

test('a shop answers one Signpost: the live one, or on a preview the one from its own branch', () => {
  assert.deepEqual(consumersFor('deckhouse.coffee'), ['https://signpost.ziola.dev']);
  assert.deepEqual(consumersFor('deckhouse-git-some-branch-ziola.vercel.app'), [`https://${HOST}`]);
  for (const host of ['', 'evil-deckhouse-git-x.vercel.app', 'deckhouse-git-x.vercel.app.evil.test']) assert.deepEqual(consumersFor(host), ['https://signpost.ziola.dev']);
});
