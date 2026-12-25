// asking.js: a resolver you can see.
//
// The visitor says what they need. Each need goes to resolve_surface by itself, the same call
// a visiting agent makes, and each answer letters one blank arm. A need nobody has declared
// leaves its arm blank. Then it all goes dark.
//
// It isn't an agent and it doesn't plan. If someone types several needs, this page (not the
// resolver) takes the sentence apart at its commas and "and"s, and says so. Signpost never
// receives more than one need at a time, or hears that there were others.
import { GENERAL } from './retrieve.js';
import { capabilityWords, fontUrl, letteredArm } from './signs.js';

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
export function mountAsking({ resolver, signFor, health, pause = 650, darkAfter = DARK_AFTER }) {
  const form = $('#ask');
  const box = $('#request');
  const list = $('#answers');
  const note = $('#note');
  const dark = $('#dark');
  const arms = [...document.querySelectorAll('.arm')];
  const lights = [...document.querySelectorAll('.far')];
  const example = box.value;
  let round = 0;
  let timer = null;

  function clear() {
    round += 1;
    clearTimeout(timer);
    timer = null;
    for (const arm of arms) { arm.classList.remove('lettered', 'asked', 'swing'); arm.querySelector('.sign').replaceChildren(); }
    for (const light of lights) light.classList.remove('lit');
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
  }
  const stayLit = () => { if (timer) { clearTimeout(timer); timer = setTimeout(goDark, darkAfter); } };
  for (const type of ['pointermove', 'pointerdown', 'keydown', 'scroll', 'focusin']) addEventListener(type, stayLit, { passive: true });

  async function letter(arm, match, mine) {
    const sign = signFor(match.surface_url);
    const href = fontUrl(sign);
    if (href && !document.querySelector(`link[href="${CSS.escape(href)}"]`)) document.head.append(el('link', { rel: 'stylesheet', href }));
    const holder = arm.querySelector('.sign');
    holder.innerHTML = letteredArm(sign, capabilityWords(match.capability.id), arm.classList.contains('left'));
    // Somebody else's name in somebody else's font: measure it once the font is in, and make
    // it fit. A slow font doesn't hold up the answer; it's measured again when it arrives.
    const fit = () => {
      if (mine !== round) return;
      for (const text of holder.querySelectorAll('text')) {
        const wide = text.getComputedTextLength?.() || 0;
        if (wide > 290) text.setAttribute('font-size', (Number(text.getAttribute('font-size')) * 290 / wide).toFixed(1));
      }
    };
    const font = sign.font && document.fonts ? document.fonts.load(`${sign.weight} 40px "${sign.font}"`, sign.name).catch(() => {}) : null;
    await Promise.race([font, wait(1200)]);
    if (mine !== round) return;
    fit();
    font?.then(fit);
    arm.classList.add('lettered');
  }

  async function ask(text) {
    clear();
    const mine = round;
    const said = needsIn(text);
    const needs = said.slice(0, ARMS);
    if (!needs.length) return;
    document.body.classList.add('awake');
    let nowhere = 0;
    for (const [i, need] of needs.entries()) {
      const row = el('li', {}, el('span', { className: 'need', textContent: need }));
      list.append(row);
      const { matches } = JSON.parse((await resolver.execute({ capability: need })).content[0].text);
      if (mine !== round) return;
      const arm = arms[i];
      arm.classList.add('asked', 'swing');
      if (matches.length) {
        await letter(arm, matches[0], mine);
        if (mine !== round) return;
        lights[i]?.classList.add('lit');
        const answer = el('span', { className: 'answer' });
        for (const m of matches) {
          const { name, host } = signFor(m.surface_url);
          answer.append(el('a', { href: m.surface_url, textContent: name === host ? host : name }), name === host ? '' : el('small', { textContent: host }));
        }
        row.append(answer);
      } else {
        nowhere += 1;
        row.classList.add('nowhere');
        row.append(el('span', { className: 'answer', textContent: health().loaded ? 'No site has declared that.' : 'Can\'t tell right now.' }));
      }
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
    dark.hidden = false;
    timer = setTimeout(goDark, darkAfter);
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); ask(box.value); });
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  dark.addEventListener('click', goDark);
  return { ask, goDark };
}
