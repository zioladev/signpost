// panel.js: the agent's side panel, embedded, so nobody has to bring one.
//
// It wires three things together and holds no opinions of its own:
//   agent.js     decides (through whichever model is plugged in)
//   webmcp.js    reaches the sites, natively or through the stand-in
//   this page    shows both, and shows each provider's own evidence beside the agent's words
import { runAgent } from './agent.js';
import { DEMO_REQUEST, scriptedModel } from './scripted.js';
import { Surface, originsOf, ownTool } from './webmcp.js';

const $ = (sel) => document.querySelector(sel);
const hostOf = (url) => new URL(url).host.replace(/^www\./, '');

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const TRANSPORT = { webmcp: 'WebMCP', 'stand-in': 'stand-in' };
const TRANSPORT_NOTE = {
  webmcp: 'This browser has WebMCP, so these are native cross-origin tool calls.',
  'stand-in': 'This browser has no WebMCP, so the same tool calls travel by postMessage instead. The site, its tools and its approval are the real ones.',
};

// What the provider itself reported, in its own order. Never fed to the agent.
const PROOF = {
  state_change_proposed: () => 'terms shown',
  authorization_granted: () => 'you said yes',
  authorization_cancelled: () => 'you said no',
  authorization_timeout: () => 'timed out',
  execution_allowed: () => 'allowed',
  execution_blocked: () => 'blocked',
  provider_call_observed: () => 'ran',
  provider_result_observed: (e) => (e.result_ref ? String(e.result_ref) : 'done'),
};

const pretty = (text) => { try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return String(text); } };

// model:  null for the scripted run, or { label, create() } where create() returns a model
//         for agent.js. A live model takes any request; the script knows one.
// place:  where a surface_url is loaded from (the preview build overrides it).
export function mountPanel({ model = null, place = (url) => ({ src: url, origins: originsOf(url) }) } = {}) {
  const form = $('#ask');
  const box = $('#request');
  const log = $('#log');
  const tabs = $('#tabs');
  const frames = $('#frames');
  const windowEl = $('#window');
  const stopBtn = $('#stop');
  const post = $('#post');
  const postHome = post.parentElement;
  let open = new Map(); // surface_url -> { surface, frame, tab }

  // The signpost shows what the agent has been told so far, and nothing it hasn't.
  const point = (url, state) => {
    for (const node of document.querySelectorAll(`[data-host="${CSS.escape(hostOf(url))}"]`)) {
      if (state === 'lit' && !node.classList.contains('lit') && node.matches('.arm')) node.classList.add('swing');
      node.classList.add(state);
    }
  };
  const sleep = () => {
    document.body.classList.remove('awake');
    for (const node of document.querySelectorAll('.lit,.swing')) node.classList.remove('lit', 'swing');
  };
  let controller = null;

  box.value = DEMO_REQUEST;
  const setModel = (next) => {
    model = next;
    box.readOnly = !model;
    if (!model) box.value = DEMO_REQUEST;
    $('#how').textContent = model
      ? `${model.label} decides each step, so ask for anything these shops do. ${model.note || ''}`.trim()
      : 'A scripted agent on live sites. Two of them will ask for your OK.';
  };
  setModel(model);

  const add = (className, ...children) => {
    const li = el('li', { className }, ...children);
    log.append(li);
    if (log.parentElement.scrollHeight > innerHeight) li.scrollIntoView({ block: 'nearest' });
    return li;
  };

  const bringForward = (url) => {
    for (const [u, s] of open) {
      s.frame.classList.toggle('on', u === url);
      s.tab.setAttribute('aria-selected', String(u === url));
    }
  };

  const wants = (on) => windowEl.classList.toggle('wants', on);

  function closeAll() {
    for (const { surface, frame, tab } of open.values()) { surface.close(); frame.remove(); tab.remove(); }
    open = new Map();
    wants(false);
  }

  async function run(objective) {
    closeAll();
    sleep();
    log.replaceChildren();
    controller = new AbortController();
    const { signal } = controller;
    document.body.classList.add('running', 'awake');
    $('.side').prepend(post);
    $('#said').textContent = objective;
    $('#mode').textContent = model ? `${model.label} is choosing each step.` : 'Scripted choices, live sites.';
    stopBtn.textContent = 'Stop';
    scrollTo(0, 0);

    let thinking = null;
    let acted = false;    // a tool on some site has been called
    let again = false;
    let step = null;      // the tool row in progress
    let waiting = null;   // the "needs your OK" row
    const settle = () => { waiting?.remove(); waiting = null; wants(false); };

    const evidence = (url) => (event) => {
      if (event?.kind === 'awaiting_authorization' && step?.url === url && !waiting) {
        waiting = add('wait', `${hostOf(url)} needs your OK. Answer it on their page.`);
        wants(true);
        bringForward(url);
        if (matchMedia('(max-width:880px)').matches) windowEl.scrollIntoView({ behavior: 'smooth' });
      }
      const say = PROOF[event?.kind];
      if (!say || step?.url !== url) return;
      if (event.kind.startsWith('authorization_')) settle();
      step.proof.textContent += (step.proof.textContent ? ' · ' : `${hostOf(url)} reports: `) + say(event);
    };

    const host = {
      resolver: ownTool('resolve_surface'),
      async open(url, opts) {
        if (!open.has(url)) {
          const { src, origins, sandbox = 'allow-scripts allow-same-origin allow-forms allow-popups' } = place(url);
          const frame = el('iframe', { title: hostOf(url) });
          // Both the bare and www origins: the permission doesn't follow a redirect by itself.
          frame.setAttribute('allow', `tools ${origins.filter((o) => o !== 'null').join(' ')}`.trim());
          frame.setAttribute('sandbox', sandbox);
          const tab = el('button', { type: 'button', textContent: hostOf(url), onclick: () => bringForward(url) });
          tab.setAttribute('role', 'tab');
          frames.append(frame);
          tabs.append(tab);
          const surface = new Surface(url, frame, { origins, onEvidence: evidence(url) });
          open.set(url, { surface, frame, tab });
          frame.src = src;
        }
        bringForward(url);
        const { surface } = open.get(url);
        if (!surface.transport) await surface.discover(opts);
        return surface;
      },
    };

    const onEvent = (e) => {
      if (e.type === 'thinking') { thinking ??= add('', 'Choosing the next step…'); return; }
      thinking?.remove(); thinking = null;

      if (e.type === 'answer') {
        const hit = e.matches[0];
        if (hit) point(hit.surface_url, 'lit');
        add('', 'Where can I ', el('b', { textContent: e.capability || '' }), '? ',
          hit ? el('b', { textContent: hostOf(hit.surface_url) }) : 'Signpost knows nowhere.');
      } else if (e.type === 'opened') {
        point(e.url, 'lit');
        const badge = el('small', { textContent: TRANSPORT[e.transport] || 'no tools' });
        if (e.transport) badge.title = TRANSPORT_NOTE[e.transport];
        add('site', badge, hostOf(e.url));
      } else if (e.type === 'call') {
        acted = true;
        const proof = el('span', { className: 'proof' });
        const pre = el('pre', { textContent: `sent ${JSON.stringify(e.args, null, 2)}` });
        step = { url: e.url, proof, pre };
        step.row = add('', el('details', {}, el('summary', { textContent: e.name }), pre), proof);
      } else if (e.type === 'result') {
        settle();
        step.pre.textContent += `\n\n${e.error ? `failed: ${e.error}` : `got ${pretty(e.text)}`}`;
        if (e.error) step.row.classList.add('no');
        step = null;
      } else if (e.type === 'done') {
        add('done', e.text || 'Done.');
      }
    };

    try {
      if (!host.resolver) throw new Error('Signpost isn\'t ready yet. Try again in a moment.');
      await runAgent({ objective, model: model ? model.create() : scriptedModel(), host, onEvent, signal });
    } catch (err) {
      thinking?.remove();
      settle();
      if (err.unavailable) {
        // Out of budget, or down. If nothing has been done yet and it's the request the
        // script knows, play the script instead; otherwise say so and leave it to them.
        setModel(null);
        if (!acted && objective === DEMO_REQUEST) { again = true; return; }
      }
      add('no', err.name === 'AbortError' ? 'Stopped. Nothing else will run.' : err.message);
    } finally {
      controller = null;
      stopBtn.textContent = 'Start over';
      if (again) run(objective);
    }
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const objective = box.value.trim();
    if (objective && !controller) run(objective);
  });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); }
  });
  stopBtn.addEventListener('click', () => {
    if (controller) { controller.abort(); return; }
    closeAll();
    sleep();
    document.body.classList.remove('running');
    postHome.append(post);
    box.focus();
  });

  $('#copytext').textContent = DEMO_REQUEST;
  $('#copy').addEventListener('click', async (e) => {
    try { await navigator.clipboard.writeText(DEMO_REQUEST); e.target.textContent = 'Copied'; }
    catch { getSelection().selectAllChildren($('#copytext')); }
  });

  return { setModel };
}
