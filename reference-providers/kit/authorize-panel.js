// kit/authorize-panel.js — CHALLENGE-PERIOD work. Shared, identical across the
// gated providers. The provider-local authorization UI, in plain JS (no framework).
//
// When a provider tool proposes a consequential action it calls announcePending();
// this panel discloses the exact proposed terms and waits for authorization through
// the visible control. The click is checked by authorize-gesture.js before this
// panel calls authority.authorize().
import { authorizeFromGesture } from './authorize-gesture.js';
import { PENDING_EVENT, AUTHORIZED_EVENT, CANCEL_EVENT, SETTLED_EVENT } from './authorize-events.js';
import { framedByStranger } from './consumers.js';

// Snapshot the material terms placed on the event so the event-visible object is NOT
// the same reference the candidate/execution path retains. A page-script listener that
// mutates event.detail.material_terms then cannot reach the execution candidate.
function snapshotTerms(t) {
  if (!t || typeof t !== 'object') return t;
  try { return structuredClone(t); } catch { return JSON.parse(JSON.stringify(t)); }
}

// Called by a provider tool to disclose proposed terms to the human panel.
export function announcePending(proposal) {
  if (typeof window === 'undefined') return;
  const detail = proposal && typeof proposal === 'object'
    ? { ...proposal, material_terms: snapshotTerms(proposal.material_terms) }
    : proposal;
  window.dispatchEvent(new CustomEvent(PENDING_EVENT, { detail }));
}

// The panel takes its look from the shop it is in. Each page sets these custom properties;
// the defaults are plain on purpose.
const STYLE = `
#authorize-panel{position:fixed;inset:auto 16px 16px 16px;z-index:70;max-width:440px;margin:0 auto;padding:20px 22px;
  background:var(--az-bg,#fff);color:var(--az-ink,#111);border:var(--az-border,1px solid #1112);
  border-radius:var(--az-radius,12px);box-shadow:0 22px 60px -18px rgba(0,0,0,.5);font:400 16px/1.45 var(--az-font,system-ui,sans-serif)}
#authorize-panel[hidden]{display:none}
#authorize-panel h2{margin:0 0 6px;font:var(--az-title,600 20px/1.2 system-ui,sans-serif);letter-spacing:0}
#authorize-panel .aterms{margin:0 0 16px;font-size:18px;line-height:1.35}
#authorize-panel .arow{display:flex;gap:10px;flex-wrap:wrap}
#authorize-panel button{font:600 16px/1 var(--az-font,system-ui,sans-serif);min-height:46px;padding:0 20px;cursor:pointer;
  border-radius:var(--az-button-radius,8px);border:2px solid var(--az-accent,#111);background:transparent;color:inherit}
#authorize-panel #authz-btn{background:var(--az-accent,#111);color:var(--az-on-accent,#fff)}
#authorize-panel button:disabled{opacity:.5;cursor:default}
#authorize-panel button:focus-visible{outline:3px solid var(--az-ink,#111);outline-offset:2px}
#authorize-panel .astatus{display:block;font-size:14px;line-height:1.4}
#authorize-panel .astatus:not(:empty){margin-top:12px}
#authorize-panel .anote{margin:14px 0 0;font-size:14px;line-height:1.45;opacity:.75}`;

const TEXT = {
  title: 'Your OK is needed',
  approve: 'Authorize these exact terms',
  decline: 'No thanks',
};

export function mountAuthorizePanel({ authority, text = {} } = {}) {
  if (typeof document === 'undefined') return null; // Node no-op
  const copy = { ...TEXT, ...text };

  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);

  const panel = document.createElement('section');
  panel.id = 'authorize-panel';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-labelledby', 'authz-title');
  panel.setAttribute('aria-live', 'polite');
  panel.innerHTML =
    '<h2 id="authz-title"></h2><p class="aterms" id="authz-terms"></p>' +
    '<div class="arow"><button id="authz-btn" type="button"></button>' +
    '<button id="authz-no" type="button"></button></div>' +
    '<span class="astatus" id="authz-status"></span>' +
    '<p class="anote">Your OK covers these exact terms, once. If anything changes first, it won\'t run. ' +
    'This is a demo, so nothing is charged.</p>';
  document.body.appendChild(panel);

  const termsEl = panel.querySelector('#authz-terms');
  const btn = panel.querySelector('#authz-btn');
  const noBtn = panel.querySelector('#authz-no');
  const statusEl = panel.querySelector('#authz-status');
  panel.querySelector('#authz-title').textContent = copy.title;
  btn.textContent = copy.approve;
  noBtn.textContent = copy.decline;
  let pending = null;

  window.addEventListener(PENDING_EVENT, (e) => {
    pending = e.detail || {};
    termsEl.textContent = pending.display || JSON.stringify(pending.material_terms || {});
    const stranger = framedByStranger();
    statusEl.textContent = stranger ? 'Another site is showing this page, so it can\'t take your OK here. Open it in its own tab.' : '';
    btn.disabled = stranger;
    noBtn.disabled = false;
    panel.hidden = false;
  });

  // The wait is over: approved, declined, timed out or stopped. A late click would mint an
  // authorization with no invocation behind it, so the panel closes with the wait.
  window.addEventListener(SETTLED_EVENT, (e) => {
    if (!pending || e.detail?.action !== pending.action) return;
    pending = null;
    btn.disabled = true;
    noBtn.disabled = true;
    panel.hidden = true;
  });

  btn.addEventListener('click', async (event) => {
    if (!pending || framedByStranger()) return;

    const result = await authorizeFromGesture(event, {
      authority,
      proposal: {
        provider_id: pending.provider_id,
        action: pending.action,
        material_terms: pending.material_terms,
      },
      onReject: () => {
        statusEl.textContent = 'refused — untrusted (scripted) gesture';
        console.warn('[authorize] refused: gesture was not a trusted user activation');
      },
    });

    if (!result.authorized) return;
    btn.disabled = true;
    statusEl.textContent = `authorized ✓ (${String(result.auth.authorization_id).slice(0, 12)}…)`;
    window.dispatchEvent(new CustomEvent(AUTHORIZED_EVENT, { detail: result.auth }));
  });

  // Saying no needs no trusted-gesture check: the worst a script can do here is stop an action.
  noBtn.addEventListener('click', () => {
    if (!pending) return;
    window.dispatchEvent(new CustomEvent(CANCEL_EVENT, {
      detail: { provider_id: pending.provider_id, action: pending.action },
    }));
  });

  return { panel };
}

export default { mountAuthorizePanel, announcePending };
