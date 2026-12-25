// webmcp.js: the one place Signpost's own pages touch WebMCP.
//
// Two jobs:
//   registerTool(tool)        offer a tool from this page, as any WebMCP page does
//   Surface                   use the tools of another site shown in a frame on this page
//
// NAMES. The API is still moving. Chrome's docs and today's builds use
// document.modelContext with getTools({ fromOrigins }) and executeTool(tool, args). The
// 24 December 2026 spec draft renames this side to window.toolManager and ToolSource. No
// browser here has shipped that yet, so it isn't implemented; when one does, this file and
// reference-providers/kit/webmcp.js are the two that change.
//
// NATIVE OR STAND-IN. For native cross-origin use, both sides opt in: this page frames the
// site with allow="tools", and the site registers its tools with exposedTo naming this
// origin. Where the browser has no WebMCP, a site running kit/stand-in.js answers the same
// requests over postMessage. That is not WebMCP, and Surface.transport says which one ran.

const usable = (c) => c && typeof c.registerTool === 'function';

export function modelContext() {
  if (typeof document !== 'undefined' && usable(document.modelContext)) return document.modelContext;
  if (typeof navigator !== 'undefined' && usable(navigator.modelContext)) return navigator.modelContext;
  if (typeof navigator !== 'undefined' && usable(navigator.modelContextTesting)) return navigator.modelContextTesting;
  return null;
}

// Tools this page offers, kept so the page's own panel can call them the way a visiting
// agent would, whether or not the browser has WebMCP.
const own = new Map();

export function registerTool(tool) {
  own.set(tool.name, tool);
  const mc = modelContext();
  if (!mc) return false;
  mc.registerTool(tool);
  return true;
}

export const ownTool = (name) => own.get(name) || null;

// ── Results. Tools may return a string, an object, or { content: [...] }. ───────────────
export function resultText(result) {
  if (result == null) return '';
  if (typeof result === 'string') {
    // Some builds hand back the whole result object as a JSON string.
    try {
      const parsed = JSON.parse(result);
      if (parsed && Array.isArray(parsed.content)) return resultText(parsed);
    } catch {}
    return result;
  }
  if (Array.isArray(result.content)) {
    return result.content.map((c) => (typeof c === 'string' ? c : typeof c?.text === 'string' ? c.text : JSON.stringify(c))).join('\n');
  }
  return JSON.stringify(result);
}

// Chrome returned inputSchema as a JSON string in earlier builds, and an object now.
function schemaObject(schema) {
  if (schema && typeof schema === 'object') return schema;
  try { return JSON.parse(schema) || {}; } catch { return {}; }
}

// ── A site in a frame ───────────────────────────────────────────────────────────────────
const CHANNEL = 'signpost-stand-in/1'; // matches reference-providers/kit/stand-in.js
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A site may answer at its bare domain or at www, and redirect between them. A frame's
// `tools` permission and getTools() are both per exact origin, so both have to be named.
export function originsOf(surfaceUrl) {
  const u = new URL(surfaceUrl);
  const bare = u.host.replace(/^www\./, '');
  return [...new Set([u.origin, `${u.protocol}//${bare}`, `${u.protocol}//www.${bare}`])];
}

export class Surface {
  constructor(surfaceUrl, frame, { origins = originsOf(surfaceUrl), onEvidence = () => {}, win = window } = {}) {
    this.url = surfaceUrl;
    this.frame = frame;
    this.origins = origins;
    this.transport = null; // 'webmcp' | 'stand-in' | null
    this.tools = [];
    this.win = win;
    this.onEvidence = onEvidence;
    this.offer = null;     // what the site's stand-in said it has
    this.waiting = new Map();
    this.calls = 0;
    this.native = new Map();
    this.listen = (e) => this.#receive(e);
    win.addEventListener('message', this.listen);
  }

  // Only this frame, and only while it is still showing one of this site's origins.
  #receive(event) {
    if (event.source !== this.frame.contentWindow || !this.origins.includes(event.origin)) return;
    const msg = event.data;
    if (!msg || msg.channel !== CHANNEL) return;
    this.replyTo = event.origin;
    if (msg.type === 'ready' && Array.isArray(msg.tools)) this.offer = msg;
    else if (msg.type === 'evidence') this.onEvidence(msg.event);
    else if (msg.type === 'result' && this.waiting.has(msg.id)) {
      const { resolve, reject } = this.waiting.get(msg.id);
      this.waiting.delete(msg.id);
      if (msg.ok) resolve(msg.result); else reject(new Error(msg.error || 'the tool failed'));
    }
  }

  #send(message) {
    // 'null' is a sandboxed frame's origin; it can only be addressed as '*'.
    const target = this.replyTo === 'null' ? '*' : this.replyTo;
    this.frame.contentWindow.postMessage({ channel: CHANNEL, ...message }, target);
  }

  // Tools register whenever the site gets round to it, so look more than once. Native wins
  // whenever the browser actually hands tools over; the stand-in is only ever second.
  async discover({ signal, waits = [0, 150, 300, 600, 1000, 1500, 2500] } = {}) {
    const mc = modelContext();
    const canAsk = mc && typeof mc.getTools === 'function' && typeof mc.executeTool === 'function';
    for (const ms of waits) {
      if (ms) await sleep(ms);
      if (signal?.aborted) throw new DOMException('stopped', 'AbortError');
      if (canAsk) {
        const found = await mc.getTools({ fromOrigins: this.origins }).catch(() => []);
        const here = found.filter((t) => this.origins.includes(t.origin) && (!t.source || t.source === this.frame.contentWindow));
        if (here.length) {
          this.native = new Map(here.map((t) => [t.name, t]));
          return this.#use('webmcp', here);
        }
      }
      // If the site says its tools are registered natively, give the browser its chance first.
      const settled = this.offer && (!canAsk || !this.offer.native || ms >= 1000);
      if (settled) return this.#use('stand-in', this.offer.tools);
    }
    return this.#use(null, []);
  }

  #use(transport, tools) {
    this.transport = transport;
    this.tools = tools.map((t) => ({
      name: t.name,
      description: t.description || '',
      inputSchema: schemaObject(t.inputSchema),
      annotations: t.annotations || {},
    }));
    return this.tools;
  }

  async call(name, args, { signal } = {}) {
    const result = this.transport === 'webmcp'
      ? await this.#callNative(name, args, signal)
      : await this.#callStandIn(name, args, signal);
    return resultText(result);
  }

  async #callNative(name, args, signal) {
    const mc = modelContext();
    const tool = this.native.get(name);
    try {
      return await mc.executeTool(tool, args, { signal });
    } catch (err) {
      // Builds before Chrome 155 take the arguments as a JSON string and reject an object
      // before the tool runs. Only that refusal is retried: a tool that ran is never rerun.
      if (err instanceof TypeError && /parameter 2|not of type/i.test(err.message)) {
        return mc.executeTool(tool, JSON.stringify(args), { signal });
      }
      throw err;
    }
  }

  #callStandIn(name, args, signal) {
    if (!this.replyTo) return Promise.reject(new Error('this site is not answering'));
    const id = `${++this.calls}`;
    return new Promise((resolve, reject) => {
      const stop = () => {
        if (!this.waiting.delete(id)) return;
        this.#send({ type: 'abort', id });
        reject(new DOMException('stopped', 'AbortError'));
      };
      if (signal?.aborted) return reject(new DOMException('stopped', 'AbortError'));
      signal?.addEventListener('abort', stop, { once: true });
      this.waiting.set(id, { resolve, reject });
      this.#send({ type: 'call', id, name, args });
    });
  }

  close() {
    this.win.removeEventListener('message', this.listen);
    for (const { reject } of this.waiting.values()) reject(new Error('the site was closed'));
    this.waiting.clear();
  }
}
