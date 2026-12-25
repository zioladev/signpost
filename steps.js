// steps.js: a helper with a routine and no AI. It plugs in where a model would (see agent.js).
//
// It goes when no live model is switched on. It knows one set way to use each of three kinds
// of action, by the name a provider declares: order_item, book_appointment, check_palette. It
// knows no shop, and it can't work out anything else. The page says so. What the resolver
// answers, what the shops' tools return and what the person approves all happen as they
// would for an agent, and each step reads the last result instead of knowing it.
import { needsIn } from './asking.js';

const parse = (t) => { try { return JSON.parse(t); } catch { return {}; } };
const wordsOf = (t) => new Set(String(t).toLowerCase().match(/[a-z]{3,}/g) || []);

// The option whose name shares the most words with what was asked, or else the first one.
function closest(options, need) {
  const asked = wordsOf(need);
  const score = (o) => [...wordsOf(o.name)].filter((w) => asked.has(w)).length;
  return (options || []).reduce((best, o) => (best && score(best) >= score(o) ? best : o), null);
}

const HOW = {
  * order_item(need) {
    const { items } = yield ['read_catalog', {}];
    const item = closest(items, need);
    const r = yield ['order_item', { item: item?.id, quantity: 1 }];
    return r.placed ? `Ordered: ${item.name}, ${r.total} (${r.order_number}).` : 'The order didn\'t go through.';
  },
  * book_appointment(need) {
    const { services } = yield ['read_services', {}];
    const service = closest(services, need);
    const open = yield ['find_available_appointment', { service: service?.id }];
    const r = yield ['book_appointment', { service: service?.id, date: open.date, time: open.available_times?.[0] }];
    return r.booked ? `Booked: ${service.name}, ${r.date} at ${r.time} (${r.booking_number}).` : 'The booking didn\'t go through.';
  },
  * check_palette(need, tools) {
    const palettes = tools.find((t) => t.name === 'check_palette')?.inputSchema?.properties?.palette?.enum || ['harbor'];
    const palette = palettes.find((p) => wordsOf(need).has(p)) || palettes[0];
    const given = /(?:^|[^0-9a-z])#?([0-9a-f]{6})(?![0-9a-z])/i.exec(need)?.[1];
    const hex = given || 'FF0000';
    const r = yield ['check_palette', { palette, hex }];
    const name = palette[0].toUpperCase() + palette.slice(1);
    const found = r.present ? `${hex} is in the ${name} palette.` : r.present === false ? `${hex} isn't in the ${name} palette.` : 'The color couldn\'t be checked.';
    return given ? found : `No color was given, so it tried one: ${found}`;
  },
};

function* errands(needs, tools) {
  const report = [];
  for (const need of needs) {
    const { matches = [] } = yield ['resolve_surface', { capability: need }];
    const [hit] = matches;
    if (!hit) { report.push(`Nobody has declared “${need}”, so it went nowhere for that.`); continue; }
    const way = Object.hasOwn(HOW, hit.capability.id) ? HOW[hit.capability.id] : null;
    if (!way) { report.push(`${new URL(hit.surface_url).host} does that, but the helper has no routine for it, so it didn't go.`); continue; }
    const opened = yield ['open_surface', { surface_url: hit.surface_url }];
    if (!opened.tools) { report.push(`${new URL(hit.surface_url).host} didn't answer.`); continue; }
    report.push(yield* way(need, tools()));
  }
  return report.join('\n');
}

export function helper({ pause = 700 } = {}) {
  let trip = null;
  let offered = [];
  return async ({ transcript, tools, signal }) => {
    await new Promise((r) => setTimeout(r, pause));
    signal?.throwIfAborted();
    offered = tools;
    trip ??= errands(needsIn(transcript[0].text).slice(0, 4), () => offered);
    const last = transcript[transcript.length - 1];
    const { value, done } = trip.next(last.role === 'tool' && !last.error ? parse(last.text) : {});
    return done ? { text: value, calls: [] } : { text: '', calls: [{ name: value[0], args: value[1] }] };
  };
}
