// asking.js: a resolver you can see.
//
// The visitor says what they need. Each need goes to resolve_surface by itself, the same call
// a visiting agent makes, and each answer letters one blank arm. A need nobody has declared
// leaves its arm blank. A site that is named comes up, lit, at the end of its road. Then it
// all goes dark.
//
// It isn't an agent and it doesn't plan. If someone types several needs, this page (not the
// resolver) takes the sentence apart at its commas and "and"s, and says so. Signpost never
// receives more than one need at a time, or hears that there were others.
import { GENERAL } from './retrieve.js';
import { capabilityWords, fontUrl, letteredArm, shopFront } from './signs.js';

export const ARMS = 4;
export const DARK_AFTER = 90_000; // without anyone moving, typing or scrolling

const STARTS = new Set(['a', 'an', 'the', 'my', 'some', 'one']);

// "order a coffee, book a haircut and fix my sink" -> three needs. An "and" splits only where
// a new need plainly starts, so "a cut and beard trim" stays whole.
export function needsIn(text) {
  const out = [];
  for (const part of String(text || '').split(/[,;\n]+|[.?!]+(?=\s|$)/)) {
    let rest = part;
    for (;;) {
      const at = [...rest.matchAll(/\s+(?:and then|and|then)\s+(?=([a-z]+))/gi)].find((m) => m.index > 0 && (GENERAL.has(m[1].toLowerCase()) || STARTS.has(m[1].toLowerCase())));
      if (!at) break;
      out.push(rest.slice(0, at.index));
      rest = rest.slice(at.index + at[0].length);
    }
    out.push(rest);
  }
  return out.map((n) => n.replace(/^\s*(?:(?:and|then|also|please)\s+)*/i, '').trim()).filter((n) => /[a-z0-9]/i.test(n));
}

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// resolver  the page's own resolve_surface tool
// signFor   surface_url -> the sign that provider declared (decoration only)
// health    () -> { loaded, total } declarations, so "nowhere" is never said by mistake
//
// Returns the post, for whoever travels next (travel.js). It can be asked through hear() and
// answer(), one need at a time, and it never learns what was done with an answer.
export function mountAsking({ resolver, signFor, health, pause = 650, darkAfter = DARK_AFTER }) {
  const form = $('#ask');
  const box = $('#request');
  const list = $('#answers');
  const note = $('#note');
  const dark = $('#dark');
  const arms = [...document.querySelectorAll('.arm')];
  const plots = [...document.querySelectorAll('.far')];   // where a shop can stand, one per arm
  const lanes = [...document.querySelectorAll('.lane')];  // the road to each
  const car = $('#car');
  const example = box.value;
  const post = { ask, begin, hear, answer, end, drive, goDark, nameOf, onAsk() {}, onAnswered() {}, onDark() {} };
  let round = 0;
  let timer = null;
  let row = null;            // the need being asked about now
  let asked = 0;
  let nowhere = 0;
  let standing = new Map();  // surface_url -> which plot its shop is on

  function nameOf(url) { const { name, host } = signFor(url); return name === host ? host : name; }

  function clear() {
    round += 1;
    clearTimeout(timer);
    timer = null;
    row = null;
    asked = 0;
    nowhere = 0;
    standing = new Map();
    for (const arm of arms) { arm.classList.remove('lettered', 'asked', 'swing'); arm.querySelector('.sign').replaceChildren(); }
    for (const plot of plots) { plot.classList.remove('lit'); plot.querySelector('.front').replaceChildren(); }
    car.classList.remove('out');
    list.replaceChildren();
    note.textContent = '';
    dark.hidden = true;
    document.body.classList.remove('awake');
  }
  function goDark() {
    const had = document.activeElement === dark;
    clear();
    box.value = example;
    note.textContent = 'Dark again. It kept nothing.';
    if (had) box.focus();
    post.onDark();
  }
  const stayLit = () => { if (timer) { clearTimeout(timer); timer = setTimeout(goDark, darkAfter); } };
  for (const type of ['pointermove', 'pointerdown', 'keydown', 'scroll', 'focusin']) addEventListener(type, stayLit, { passive: true });

  // One stylesheet per font. Its load is what says the font can be asked for: before that,
  // document.fonts.load() finds no such family and resolves at once with nothing.
  const sheets = new Map();
  function sheet(href) {
    if (!sheets.has(href)) sheets.set(href, new Promise((done) => document.head.append(el('link', { rel: 'stylesheet', href, onload: () => done(), onerror: () => done() }))));
    return sheets.get(href);
  }

  async function letter(arm, match, mine) {
    const sign = signFor(match.surface_url);
    const href = fontUrl(sign);
    const styled = href ? sheet(href) : Promise.resolve();
    const holder = arm.querySelector('.sign');
    holder.innerHTML = letteredArm(sign, capabilityWords(match.capability.id), arm.classList.contains('left'));
    // Somebody else's name in somebody else's font: measure it once the font is in, and make
    // it fit. A slow font doesn't hold up the answer; it's measured again when it arrives.
    const lines = [...holder.querySelectorAll('text')].map((text) => [text, Number(text.getAttribute('font-size'))]);
    const fit = () => {
      if (mine !== round) return;
      for (const [text, size] of lines) {
        text.setAttribute('font-size', size);
        const wide = text.getComputedTextLength?.() || 0;
        if (wide > 290) text.setAttribute('font-size', (size * 290 / wide).toFixed(1));
      }
    };
    const font = sign.font && document.fonts ? styled.then(() => document.fonts.load(`${sign.weight} 40px "${sign.font}"`, sign.name)).catch(() => {}) : null;
    await Promise.race([font, wait(1200)]);
    if (mine !== round) return;
    fit();
    font?.then(fit);
    arm.classList.add('lettered');
  }

  function begin() { clear(); document.body.classList.add('awake'); }

  // One need, said to the post.
  function hear(need) {
    row = el('li', {}, el('span', { className: 'need', textContent: need }));
    list.append(row);
    arms[asked]?.classList.add('asked', 'swing');
    asked += 1;
  }

  // What the resolver said about it. The first site named gets the arm, and its shop comes up
  // at the end of that road. A site already standing isn't built twice.
  async function answer(matches) {
    const mine = round;
    const i = asked - 1;
    const here = row;
    if (!here) return;
    if (!matches.length) {
      nowhere += 1;
      here.classList.add('nowhere');
      here.append(el('span', { className: 'answer', textContent: health().loaded ? 'No site has declared that.' : 'Can\'t tell right now.' }));
      return;
    }
    const [first] = matches;
    if (plots[i] && !standing.has(first.surface_url)) {
      standing.set(first.surface_url, i);
      plots[i].querySelector('.front').innerHTML = shopFront(signFor(first.surface_url));
      plots[i].classList.add('lit');
    }
    const answer = el('span', { className: 'answer' });
    for (const m of matches) {
      const { name, host } = signFor(m.surface_url);
      // An MCP server's address is for an agent to connect to, not a page to visit.
      if (m.transport === 'mcp-streamable-http') { answer.append(el('b', { textContent: name }), el('small', { textContent: 'an MCP server, for agents' })); continue; }
      answer.append(el('a', { href: m.surface_url, target: '_blank', rel: 'noopener', textContent: name }), name === host ? '' : el('small', { textContent: host }));
    }
    const mini = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); // on a phone the shops come up here
    mini.setAttribute('class', 'mini');
    mini.setAttribute('viewBox', '-72 -120 148 122');
    mini.setAttribute('aria-hidden', 'true');
    mini.innerHTML = shopFront(signFor(first.surface_url));
    answer.prepend(mini);
    here.append(answer);
    if (arms[i]) await letter(arms[i], first, mine);
  }

  // Nothing more to ask: it goes dark by itself after a while.
  function end() { dark.hidden = false; clearTimeout(timer); timer = setTimeout(goDark, darkAfter); }

  // Headlights on the road to a shop that is standing. Only a picture of where the visitor is.
  function drive(url) {
    const lane = lanes[standing.get(url)];
    if (!lane?.getTotalLength) return;
    const mine = round;
    const length = lane.getTotalLength();
    const took = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 2200;
    const from = performance.now();
    car.classList.add('out');
    const frame = (now) => {
      if (mine !== round) return;
      const t = Math.min(1, Math.max(0, (now - from) / took));
      const { x, y } = lane.getPointAtLength(length * (0.12 + 0.86 * (1 - (1 - t) ** 2)));
      car.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${(1 - 0.62 * t).toFixed(2)})`);
      if (t < 1) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  async function ask(text) {
    const said = needsIn(text);
    const needs = said.slice(0, ARMS);
    clear();
    post.onAsk();
    if (!needs.length) return;
    const mine = round;
    document.body.classList.add('awake');
    for (const [i, need] of needs.entries()) {
      hear(need);
      const { matches } = JSON.parse((await resolver.execute({ capability: need })).content[0].text);
      if (mine !== round) return;
      await answer(matches);
      if (i < needs.length - 1) await wait(pause);
      if (mine !== round) return;
    }
    const { loaded, total } = health();
    note.textContent = [
      said.length > ARMS ? `Four arms, so this is the first four of ${said.length}.` : '',
      needs.length > 1 ? 'This page split your sentence, and asked Signpost one need at a time.' : '',
      !loaded ? 'Signpost couldn\'t read what any site has declared. Try again in a minute.'
        : loaded < total ? `${total - loaded} of ${total} sites couldn't be read just now, so a blank arm may be wrong.` : '',
      nowhere && loaded && loaded === total ? 'Signpost goes by the words, so it can help to ask another way.' : '',
    ].filter(Boolean).join(' ');
    end();
    post.onAnswered(text, standing.size);
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); ask(box.value); });
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  dark.addEventListener('click', goDark);
  return post;
}
