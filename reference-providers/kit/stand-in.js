// kit/stand-in.js: NOT WebMCP. A stand-in for the one thing WebMCP can't do yet.
//
// A page can't list or run the WebMCP tools of a page in another window. So where Signpost
// opened this window, the same two requests cross as postMessage, and the provider's own tool
// code runs unchanged: same schemas, same execute(), same authorization, same evidence.
//
//   opener   -> provider   call   { id, name, args }
//   opener   -> provider   abort  { id }
//   provider -> opener     ready  { tools: [{ name, description, inputSchema, annotations }] }
//   provider -> opener     result { id, ok, result | error }
//   provider -> opener     evidence { event }   (display only; see kit/evidence.js)
//
// It answers only the window that opened this one, and only when that window is showing an
// origin on the list in kit/consumers.js. In a frame it answers nobody.
import { CONSUMERS, isConsumer, isFramed } from './consumers.js';

export const CHANNEL = 'signpost-stand-in/1';

const opener = () => (typeof window !== 'undefined' && !isFramed() ? window.opener || null : null);

// The opener's origin can't be read from here, so each allowed origin is addressed by
// name; the browser delivers the message only if the opener really is that origin.
export function tellConsumer(message) {
  const to = opener();
  if (!to) return;
  for (const origin of CONSUMERS) {
    try { to.postMessage({ channel: CHANNEL, ...message }, origin); } catch {}
  }
}

export function serveStandIn(tools) {
  if (!opener()) return false;
  const byName = new Map(tools.map((t) => [t.name, t]));
  const running = new Map();

  window.addEventListener('message', async (event) => {
    if (event.source !== opener() || !isConsumer(event.origin)) return;
    const msg = event.data;
    if (!msg || msg.channel !== CHANNEL) return;

    if (msg.type === 'hello') { ready(); return; }
    if (msg.type === 'abort') { running.get(msg.id)?.abort(); return; }
    if (msg.type !== 'call') return;

    const { id, name, args } = msg;
    const tool = byName.get(name);
    if (!tool) { tellConsumer({ type: 'result', id, ok: false, error: `no tool named ${name}` }); return; }

    const controller = new AbortController();
    running.set(id, controller);
    try {
      const result = await tool.execute(args || {}, { signal: controller.signal });
      tellConsumer({ type: 'result', id, ok: true, result });
    } catch (err) {
      tellConsumer({ type: 'result', id, ok: false, error: String((err && err.message) || err) });
    } finally {
      running.delete(id);
    }
  });

  function ready() {
    tellConsumer({
      type: 'ready',
      tools: tools.map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, annotations })),
    });
  }
  ready();
  return true;
}

export default { CHANNEL, serveStandIn, tellConsumer };
