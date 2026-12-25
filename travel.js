// travel.js: what happens after Signpost has pointed. Not part of Signpost.
//
// Signpost says where and stops. This is a visitor to it: it takes the request, asks
// resolve_surface about one need at a time like anyone else, and goes to each site in one real
// window (visit.js), using that site's own tools. Orders and bookings wait for the person's OK
// on the site's own page.
//
// Who the visitor is can be swapped, and the page says which it is: a live model (live.js) that
// chooses its own steps, or a helper (steps.js) with a set routine and no AI. To let something
// else travel, or nothing, change this file; the asking doesn't depend on it.
import { runAgent } from './agent.js';
import { helper } from './steps.js';
import { ShopWindow } from './visit.js';

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const pretty = (text) => { try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return String(text); } };

const HELPER = {
  name: 'helper',
  short: 'The helper has a set routine and no AI. ',
  about: 'A helper can go for you, in one window beside this one. There\'s no AI in it: it has a set routine for ordering, booking and checking a color. Anything it wants to order or book waits for your OK on the shop\'s own page.',
  create: (o) => helper(o),
};
const PHONE = 'On a phone, you\'re the one who goes. Tap a name to visit that shop. You can look around, but the ordering and booking there are tools for an agent, so that part needs a computer.';
const MESSAGES = 'The calls between the two windows are plain messages, not WebMCP. Browsers can\'t run WebMCP tools from one window to another yet.';

// What a shop itself reports. Shown to the person, never given to the visitor.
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

// post      what mountAsking returned: the arms, and who they name
// live      a promise of a live model, or of null
// siblings  on a branch preview, the shops' addresses; empty anywhere else
export function mountTravel({ post, resolver, live = null, siblings = () => [], pause = 700, shop = new ShopWindow() }) {
  const card = $('#going');
  const title = $('#going-title');
  const pointed = title.textContent;
  const about = $('#about');
  const send = $('#send');
  const stop = $('#stop');
  const trip = $('#trip');
  const phone = matchMedia('(hover: none) and (pointer: coarse)').matches;
  let who = HELPER;
  let request = '';
  let controller = null;
  let step = null;      // the tool call in progress
  let waiting = null;   // the row that says a shop wants an OK

  const introduce = (next) => {
    who = next;
    about.textContent = phone ? PHONE : who.about;
    send.textContent = `Send the ${who.name}`;
    send.hidden = phone;
  };
  introduce(HELPER);
  Promise.resolve(live).then((m) => { if (m && !controller) introduce(m); });

  const add = (className, ...kids) => { const li = el('li', { className }, ...kids); trip.append(li); li.scrollIntoView?.({ block: 'nearest' }); return li; };
  const settle = () => { waiting?.remove(); waiting = null; };

  shop.onEvidence = (url, event) => {
    if (!step || step.url !== url) return;
    if (event?.kind === 'awaiting_authorization' && !waiting) {
      waiting = add('wait', `${post.nameOf(url)} wants your OK, in the other window. `,
        el('button', { type: 'button', className: 'quiet', textContent: 'Show it', onclick: () => shop.show() }));
      shop.show();
    }
    const say = Object.hasOwn(PROOF, event?.kind || '') ? PROOF[event.kind] : null;
    if (!say) return;
    if (event.kind.startsWith('authorization_')) settle();
    step.proof.textContent += (step.proof.textContent ? ', ' : 'The shop reports: ') + say(event);
  };

  const onEvent = (e) => {
    if (e.type === 'ask') post.hear(e.capability);
    else if (e.type === 'answer') post.answer(e.matches);
    else if (e.type === 'opening') { post.drive(e.url); add('site', `At ${post.nameOf(e.url)}`); }
    else if (e.type === 'opened' && !e.transport) add('no', 'It didn\'t answer, so nothing was done there.');
    else if (e.type === 'call') {
      const proof = el('span', { className: 'proof' });
      const pre = el('pre', { textContent: `sent ${JSON.stringify(e.args, null, 2)}` });
      step = { url: e.url, proof, pre, row: add('', el('details', {}, el('summary', { textContent: e.name.replace(/_/g, ' ') }), pre), proof) };
    } else if (e.type === 'result') {
      settle();
      step.pre.textContent += `\n\n${e.error ? `failed: ${e.error}` : `got ${pretty(e.text)}`}`;
      if (e.error) step.row.classList.add('no');
      step = null;
    } else if (e.type === 'done') for (const line of (e.text || 'Done.').split('\n')) add('done', line);
  };

  async function go() {
    // First thing in the press, or the browser blocks it.
    if (!shop.open()) {
      trip.replaceChildren();
      add('no', 'Your browser blocked the window. Allow pop-ups for this page, then press it again.');
      return;
    }
    controller = new AbortController();
    const { signal } = controller;
    trip.replaceChildren();
    document.body.classList.add('travelling');
    post.begin(); // Signpost kept nothing, so the visitor asks it again as it goes
    send.hidden = true;
    stop.hidden = false;
    stop.textContent = 'Stop';
    title.textContent = `Where the ${who.name} went`;
    $('#crossing').textContent = (who.short || '') + MESSAGES;
    let closed = false;
    const watch = setInterval(() => { if (!shop.isOpen) { closed = true; controller?.abort(); } }, 400);
    try {
      await runAgent({ objective: request, model: who.create({ pause }), host: { resolver, open: (url, o) => shop.visit(url, o) }, onEvent, signal });
    } catch (err) {
      settle();
      if (err.unavailable) introduce(HELPER);
      add('no', closed ? 'The other window was closed, so this stopped. Nothing else will be ordered or booked.'
        : err.name === 'AbortError' ? 'Stopped. Nothing else will be ordered or booked.' : err.message);
    } finally {
      clearInterval(watch);
      controller = null;
      step = null;
      stop.textContent = 'Ask something else';
      post.end();
    }
  }

  const over = () => { document.body.classList.remove('travelling'); stop.hidden = true; send.hidden = phone; };
  send.addEventListener('click', () => { if (!controller) go(); });
  stop.addEventListener('click', () => { if (controller) controller.abort(); else { over(); card.hidden = true; post.goDark(); } });
  addEventListener('pagehide', () => controller?.abort());

  // Someone asked the signpost something new. Offer to go only if it pointed somewhere.
  post.onAsk = () => { over(); card.hidden = true; card.classList.remove('home-again'); trip.replaceChildren(); title.textContent = pointed; $('#crossing').textContent = ''; };
  post.onAnswered = (text, places) => {
    request = text;
    card.hidden = !places;
    const shops = phone ? [] : siblings();
    $('#first').replaceChildren(...(shops.length ? ['Preview only: Vercel guards each address separately, so open each shop once first. ',
      ...shops.flatMap((url) => [el('a', { href: url, target: '_blank', rel: 'noopener', textContent: post.nameOf(url) }), ' '])] : []));
    if (places) card.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  };
  // Signpost has gone dark. What the visitor brought back is the visitor's, so it stays.
  post.onDark = () => { over(); card.classList.add('home-again'); if (!trip.childElementCount) card.hidden = true; };
}
