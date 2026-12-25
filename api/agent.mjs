// The live model behind the agent in travel.js (Vercel Function). One request here is one step of
// agent.js: the page sends what has happened so far and the tools that exist right now, and
// gets back the model's choice. Nothing is stored. The page runs the tools, never this.
//
// Someone else's site could try to use this as a free model, so it is narrow on purpose:
//   - off until AGENT_LIVE=on, so a deploy can't start spending before a budget exists
//   - the prompt is written here; a caller can't supply one
//   - this site's own pages only (Origin; a script can fake that, so it isn't the cap)
//   - small requests, short answers, and a pace limit per visitor (best effort: it is kept
//     in memory, so each server instance counts on its own)
// The real cap is the project's AI Gateway budget. Past it the gateway answers 402, this
// answers 503, and the page sends the helper in steps.js instead.
import { systemPrompt } from '../agent-prompt.mjs';

const GATEWAY = 'https://ai-gateway.vercel.sh/v1/chat/completions';
const DEFAULT_MODEL = 'anthropic/claude-haiku-5.5';

export const LIMITS = {
  body: 60_000,      // characters in the whole request
  objective: 600,    // characters a visitor can type
  turns: 60,
  tools: 14,
  answer: 500,       // tokens per step
  steps: 60,         // steps per visitor...
  window: 10 * 60_000, // ...in this long: four or five runs
};

const visitors = new Map(); // ip -> [time of each step]

function paced(ip, now) {
  for (const [k, times] of visitors) if (times[times.length - 1] < now - LIMITS.window) visitors.delete(k);
  const recent = (visitors.get(ip) || []).filter((t) => t > now - LIMITS.window);
  if (recent.length >= LIMITS.steps) return false;
  visitors.set(ip, [...recent, now]);
  return true;
}

const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const isName = (v) => typeof v === 'string' && /^[\w.-]{1,64}$/.test(v);

// agent.js's transcript, in the shape Chat Completions wants. Results follow their calls in
// order, so the ids that tie them together can be made here. Returns null if it doesn't add up.
export function toMessages(transcript) {
  const [first, ...rest] = transcript;
  if (first?.role !== 'user' || !text(first.text, 1)) return null;
  const messages = [{ role: 'user', content: text(first.text, LIMITS.objective) }];
  let owed = [];
  for (const [i, t] of rest.entries()) {
    if (t?.role === 'model') {
      const calls = Array.isArray(t.calls) ? t.calls : [];
      if (owed.length || !calls.length || !calls.every((c) => isName(c?.name))) return null;
      owed = calls.map((c, n) => ({ id: `call_${i}_${n}`, name: c.name }));
      messages.push({
        role: 'assistant',
        content: text(t.text, 4000) || null,
        tool_calls: calls.map((c, n) => ({ id: owed[n].id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args || {}) } })),
      });
    } else if (t?.role === 'tool') {
      const call = owed.shift();
      if (!call || call.name !== t.name) return null;
      messages.push({ role: 'tool', tool_call_id: call.id, content: text(t.text, 12_000) || '(nothing)' });
    } else return null;
  }
  return owed.length ? null : messages;
}

const toTool = (t) => (isName(t?.name) && t.inputSchema && typeof t.inputSchema === 'object'
  ? { type: 'function', function: { name: t.name, description: text(t.description, 1500), parameters: { type: 'object', ...t.inputSchema } } }
  : null);

const args = (json) => { try { const v = JSON.parse(json); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };

const sameSite = (req) => { try { return new URL(req.headers.origin).host === req.headers.host; } catch { return false; } };

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  let raw = typeof req.body === 'string' ? req.body : '';
  if (!raw) for await (const chunk of req) { raw += chunk; if (raw.length > LIMITS.body) return null; }
  try { return JSON.parse(raw); } catch { return null; }
}

export default async function handler(req, res) {
  const live = process.env.AGENT_LIVE === 'on';
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') { res.status(200).json({ live }); return; }
  if (req.method !== 'POST') { res.status(405).json({ error: 'method not allowed' }); return; }
  if (!live) { res.status(503).json({ error: 'no live model here' }); return; }
  if (!sameSite(req)) { res.status(403).json({ error: 'not from this site' }); return; }

  const body = await readBody(req);
  const { transcript, tools } = body || {};
  if (!Array.isArray(transcript) || !Array.isArray(tools) || transcript.length > LIMITS.turns || tools.length > LIMITS.tools
    || JSON.stringify(body).length > LIMITS.body) { res.status(400).json({ error: 'bad request' }); return; }
  const messages = toMessages(transcript);
  const offered = tools.map(toTool);
  if (!messages || offered.includes(null)) { res.status(400).json({ error: 'bad request' }); return; }

  const ip = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  if (!paced(ip, Date.now())) { res.status(429).json({ error: 'too many steps, try later' }); return; }

  // On Vercel each request carries a short-lived identity for this project, so there is no
  // key to store and the spend counts against this project's budget.
  const token = process.env.AI_GATEWAY_API_KEY || req.headers['x-vercel-oidc-token'] || process.env.VERCEL_OIDC_TOKEN;
  try {
    const upstream = await fetch(GATEWAY, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: process.env.AGENT_MODEL || DEFAULT_MODEL,
        messages: [{ role: 'system', content: systemPrompt() }, ...messages],
        tools: offered,
        max_tokens: LIMITS.answer,
        reasoning: { effort: 'none' },
        stream: false,
      }),
      signal: AbortSignal.timeout(25_000),
    });
    const data = await upstream.json().catch(() => ({}));
    const message = data.choices?.[0]?.message;
    if (!upstream.ok || !message) {
      // The reason is for the logs. A visitor only needs to know that the script still works.
      console.error('[agent] gateway', upstream.status, data.error?.type || data.error?.message || 'no message');
      res.status(503).json({ error: 'the live model isn\'t available' });
      return;
    }
    res.status(200).json({
      text: message.content || '',
      calls: (message.tool_calls || []).filter((c) => isName(c.function?.name)).map((c) => ({ name: c.function.name, args: args(c.function.arguments) })),
    });
  } catch (err) {
    console.error('[agent]', err?.name || err);
    res.status(503).json({ error: 'the live model isn\'t available' });
  }
}
