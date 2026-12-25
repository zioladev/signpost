// agent.js: the loop of whoever travels. It owns the objective, the split into parts, and the
// order. Signpost doesn't: all it ever receives from here is one capability at a time,
// through the same resolve_surface any visiting agent would call.
//
// The loop is Refraktor's: hand the model the tools that exist right now, let it choose,
// run what it chose, hand back the result, repeat. The model is a plug:
//
//   model({ system, transcript, tools, signal }) -> { text, calls: [{ name, args }] }
//
// No calls means it's finished, and `text` is the answer. Nothing here knows which model
// it is, and nothing here knows the three demo shops.

import { systemPrompt } from './agent-prompt.mjs';

export { systemPrompt };

const MAX_TURNS = 24;
const MAX_CALLS = 24;

export const OPEN_TOOL = {
  name: 'open_surface',
  description:
    'Open a site that resolve_surface returned, so its own tools can be used. Input: the exact surface_url. ' +
    'Returns the names of the tools it offers; from then on you can call them. One site is open at a time; ' +
    'opening another replaces it.',
  inputSchema: {
    type: 'object',
    properties: { surface_url: { type: 'string', description: 'A surface_url from resolve_surface, unchanged.' } },
    required: ['surface_url'],
  },
};

// Models sometimes send a sensible but wrong argument name. Keep the keys the schema knows,
// then move leftovers onto required fields that are still missing. Refraktor's repair, but
// limited to required fields so an invented extra can't fill an optional one.
export function reconcileArgs(args, schema) {
  const known = Object.keys(schema?.properties || {});
  if (!args || typeof args !== 'object') return {};
  if (!known.length) return {};
  const out = {};
  const extras = [];
  for (const [k, v] of Object.entries(args)) (known.includes(k) ? (out[k] = v) : extras.push(v));
  for (const k of schema.required || []) if (!(k in out) && extras.length) out[k] = extras.shift();
  return out;
}

// host.resolver        the page's own resolve_surface tool
// host.open(url)       shows the site, resolves to a Surface with its tools discovered
// onEvent(event)       everything a person should see, in order
export async function runAgent({ objective, model, host, onEvent = () => {}, signal, now = new Date() }) {
  const system = systemPrompt(now);
  const transcript = [{ role: 'user', text: objective }];
  const offered = new Set(); // sites Signpost named in this run; nothing else can be opened
  const servers = new Set(); // MCP servers it named: real answers, but not pages to go to
  let surface = null;
  let calls = 0;

  const execute = async (name, rawArgs) => {
    if (name === host.resolver.name) {
      const args = reconcileArgs(rawArgs, host.resolver.inputSchema);
      onEvent({ type: 'ask', capability: args.capability });
      const text = (await host.resolver.execute(args)).content[0].text;
      const { matches } = JSON.parse(text);
      for (const m of matches) (m.transport === 'mcp-streamable-http' ? servers : offered).add(m.surface_url);
      onEvent({ type: 'answer', capability: args.capability, matches });
      return text;
    }

    if (name === OPEN_TOOL.name) {
      const { surface_url: url } = reconcileArgs(rawArgs, OPEN_TOOL.inputSchema);
      if (servers.has(url)) throw new Error('that is an MCP server to connect to, not a site to open; this page can\'t connect to it');
      if (!offered.has(url)) throw new Error('only a surface_url that resolve_surface returned can be opened');
      onEvent({ type: 'opening', url });
      surface = await host.open(url, { signal });
      onEvent({ type: 'opened', url, transport: surface.transport, tools: surface.tools });
      if (!surface.transport) throw new Error('that site opened, but it offers no tools to this page');
      return JSON.stringify({ open: url, tools: surface.tools.map((t) => t.name) });
    }

    const tool = surface?.tools.find((t) => t.name === name);
    if (!tool) throw new Error(`${name} isn't a tool on the site that is open now`);
    const args = reconcileArgs(rawArgs, tool.inputSchema);
    const step = { url: surface.url, name, args, consequential: tool.annotations?.consequentialHint === true };
    onEvent({ type: 'call', ...step });
    try {
      const text = await surface.call(name, args, { signal });
      onEvent({ type: 'result', ...step, text });
      return text;
    } catch (err) {
      onEvent({ type: 'result', ...step, error: err.message });
      throw err;
    }
  };

  for (let turn = 0; turn < MAX_TURNS; turn += 1) {
    signal?.throwIfAborted();
    onEvent({ type: 'thinking' });
    const tools = [host.resolver, OPEN_TOOL, ...(surface?.tools || [])]
      .map(({ name, description, inputSchema }) => ({ name, description, inputSchema }));
    const reply = await model({ system, transcript, tools, signal });
    signal?.throwIfAborted();
    transcript.push({ role: 'model', text: reply.text || '', calls: reply.calls || [] });

    if (!reply.calls?.length) {
      onEvent({ type: 'done', text: reply.text || '' });
      return { text: reply.text || '', transcript };
    }

    // One at a time, in the order given: a later call may need the site an earlier one opened.
    for (const { name, args } of reply.calls) {
      if (++calls > MAX_CALLS) throw new Error('This run used all its steps.');
      try {
        transcript.push({ role: 'tool', name, text: await execute(name, args) });
      } catch (err) {
        if (err.name === 'AbortError') throw err;
        transcript.push({ role: 'tool', name, text: `Error: ${err.message}`, error: true });
      }
    }
  }
  throw new Error('This run used all its steps.');
}
