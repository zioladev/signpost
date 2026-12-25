// kit/stand-in.js: NOT WebMCP. A small stand-in for browsers that don't have it yet.
//
// Native WebMCP lets a page list and run the tools of a framed site on another origin.
// Where the browser can't, this passes the same two requests over postMessage, so the
// provider's own tool code runs unchanged: same schemas, same execute(), same
// authorization, same evidence. Only the transport differs, and the consumer is told
// which one it got.
//
//   consumer -> provider   call   { id, name, args }
//   consumer -> provider   abort  { id }
//   provider -> consumer   ready  { native, tools: [{ name, description, inputSchema, annotations }] }
//   provider -> consumer   result { id, ok, result | error }
//   provider -> consumer   evidence { event }   (display only; see kit/evidence.js)
//
// It answers only its parent window, and only when the parent's origin is on the list
// in kit/consumers.js.
import { CONSUMERS, isConsumer } from './consumers.js';

export const CHANNEL = 'signpost-stand-in/1';

const framed = () => typeof window !== 'undefined' && window.parent && window.parent !== window;

// The parent's origin can't be read from here, so each allowed origin is addressed by
// name; the browser delivers the message only if the parent really is that origin.
export function tellConsumer(message) {
  if (!framed()) return;
  for (const origin of CONSUMERS) {
    try { window.parent.postMessage({ channel: CHANNEL, ...message }, origin); } catch {}
  }
}

export function serveStandIn(tools, { native = false } = {}) {
  if (!framed()) return false;
  const byName = new Map(tools.map((t) => [t.name, t]));
  const running = new Map();

  window.addEventListener('message', async (event) => {
    if (event.source !== window.parent || !isConsumer(event.origin)) return;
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
      native,
      tools: tools.map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, annotations })),
    });
  }
  ready();
  return true;
}

export default { CHANNEL, serveStandIn, tellConsumer };
