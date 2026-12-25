// visit.js: one real browser window, moved from shop to shop. No frames.
//
// NOT WebMCP. A page can't yet use the WebMCP tools of a page in another window, so the calls
// cross as messages and each shop answers with kit/stand-in.js, which runs that shop's own
// tools. When browsers can do this natively, this is the file that changes.
const CHANNEL = 'signpost-stand-in/1'; // matches reference-providers/kit/stand-in.js

// Tools may return a string, an object, or { content: [...] }.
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

// A site may answer at its bare domain or at www, and redirect between them.
export function originsOf(surfaceUrl) {
  const u = new URL(surfaceUrl);
  const bare = u.host.replace(/^www\./, '');
  return [...new Set([u.origin, `${u.protocol}//${bare}`, `${u.protocol}//www.${bare}`])];
}

const stopped = () => new DOMException('stopped', 'AbortError');

export class ShopWindow {
  // place: surface_url -> { src, origins }. Only tests need another one.
  constructor({ win = window, place = (url) => ({ src: url, origins: originsOf(url) }), onEvidence = () => {}, patience = 20_000 } = {}) {
    Object.assign(this, { win, place, onEvidence, patience });
    this.there = null;    // the window
    this.at = null;       // the site it's on: { url, origins, origin, tools, waiting, arrived }
    this.calls = 0;
    win.addEventListener('message', (e) => this.#receive(e));
  }

  // Call this inside the visitor's own press, or the browser will block it. Opens at the right
  // of the screen; a second press uses the same window again.
  open() {
    if (this.isOpen) return true;
    const { availWidth: w = 1280, availHeight: h = 800, availLeft: x = 0, availTop: y = 0 } = this.win.screen || {};
    const width = Math.min(680, Math.round(w * 0.45));
    const height = Math.min(960, h);
    this.there = this.win.open('', 'signpost-visit', `popup,width=${width},height=${height},left=${x + w - width},top=${y + Math.round((h - height) / 2)}`);
    try { this.there.document.title = 'On the way'; this.there.document.documentElement.style.background = '#090a12'; } catch {}
    return this.isOpen;
  }

  get isOpen() { return Boolean(this.there && !this.there.closed); }
  show() { if (this.isOpen) this.there.focus(); }

  // Moves the window to a site and waits for that site to say which tools it has. transport is
  // null if it never does.
  async visit(url, { signal } = {}) {
    if (this.at?.url === url && this.at.tools) return this.#surface();
    if (!this.isOpen) throw stopped();
    this.#leave();
    const { src, origins } = this.place(url);
    const at = { url, origins, origin: null, tools: null, waiting: new Map() };
    this.at = at;
    await new Promise((resolve, reject) => {
      at.arrived = resolve;
      const timer = setTimeout(resolve, this.patience);
      signal?.addEventListener('abort', () => { clearTimeout(timer); reject(stopped()); }, { once: true });
      if (signal?.aborted) { clearTimeout(timer); reject(stopped()); return; }
      this.there.location.href = src;
    });
    return this.#surface();
  }

  #surface() {
    const { at } = this;
    return { url: at.url, transport: at.tools ? 'messages' : null, tools: at.tools || [], call: (name, args, o) => this.#call(at, name, args, o) };
  }

  #leave() {
    for (const { reject } of this.at?.waiting.values() || []) reject(new Error('the window moved on'));
    this.at = null;
  }

  // Only this window, and only while it is showing the site it was sent to.
  #receive(event) {
    const { at } = this;
    if (!at || !this.there || event.source !== this.there || !at.origins.includes(event.origin)) return;
    const msg = event.data;
    if (!msg || msg.channel !== CHANNEL) return;
    if (msg.type === 'ready' && Array.isArray(msg.tools)) {
      at.origin = event.origin;
      at.tools = msg.tools.map((t) => ({ name: t.name, description: t.description || '', inputSchema: t.inputSchema || {}, annotations: t.annotations || {} }));
      // It was reloaded in the middle of a call. That call is gone with the page that had it.
      for (const { reject } of at.waiting.values()) reject(new Error('the shop\'s page was reloaded'));
      at.waiting.clear();
      at.arrived();
    } else if (msg.type === 'evidence') this.onEvidence(at.url, msg.event);
    else if (msg.type === 'result' && at.waiting.has(msg.id)) {
      const { resolve, reject } = at.waiting.get(msg.id);
      at.waiting.delete(msg.id);
      if (msg.ok) resolve(resultText(msg.result)); else reject(new Error(msg.error || 'the tool failed'));
    }
  }

  #call(at, name, args, { signal } = {}) {
    if (this.at !== at || !at.origin) return Promise.reject(new Error('that shop isn\'t open now'));
    const send = (message) => { try { this.there.postMessage({ channel: CHANNEL, ...message }, at.origin); } catch {} };
    const id = `${++this.calls}`;
    return new Promise((resolve, reject) => {
      if (signal?.aborted) { reject(stopped()); return; }
      signal?.addEventListener('abort', () => {
        if (!at.waiting.delete(id)) return;
        send({ type: 'abort', id });
        reject(stopped());
      }, { once: true });
      at.waiting.set(id, { resolve, reject });
      send({ type: 'call', id, name, args });
    });
  }
}
