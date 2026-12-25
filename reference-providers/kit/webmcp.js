// kit/webmcp.js — CHALLENGE-PERIOD work. Shared, identical across providers.
// Native WebMCP registration on document.modelContext, with navigator.modelContext
// and navigator.modelContextTesting fallbacks when available. If no usable
// registerTool surface exists, registration returns cleanly without throwing.
//
// Every WebMCP name a provider depends on is in this file. The spec is still moving (the
// 24 December 2026 draft moves modelContext to window.toolManager), so a rename lands here.
//
// `exposedTo` lets the listed origins see and run these tools when they show this page in
// <iframe allow="tools">. Browsers without WebMCP get the stand-in instead.
import { CONSUMERS } from './consumers.js';
import { serveStandIn } from './stand-in.js';

const usable = (c) => c && typeof c.registerTool === 'function';

export function modelContext() {
  const doc = typeof document !== 'undefined' ? document.modelContext : null;
  if (usable(doc)) return doc;
  const nav = typeof navigator !== 'undefined' ? navigator.modelContext : null;
  if (usable(nav)) return nav;
  const test = typeof navigator !== 'undefined' ? navigator.modelContextTesting : null;
  if (usable(test)) return test;
  return doc ?? nav ?? null;
}

export const wrap = (value) => ({
  content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
});

export async function registerTools(tools, { onLog } = {}) {
  const mc = modelContext();
  const offered = tools.length;

  if (!mc || typeof mc.registerTool !== 'function') {
    if (onLog) onLog('webmcp_absent');
    serveStandIn(tools, { native: false });
    return { ok: false, available: !!mc, offered, count: 0 };
  }

  let count = 0, lastErr = '';
  for (const tool of tools) {
    try {
      await mc.registerTool(tool, { exposedTo: CONSUMERS });
      count += 1;
    } catch (err) {
      lastErr = (err && err.message) || String(err);
      console.warn('[webmcp] registerTool failed on', tool.name, err);
    }
  }

  if (onLog) onLog('webmcp_present');
  serveStandIn(tools, { native: count > 0 });
  return {
    ok: count > 0,
    available: true,
    offered,
    count,
    reason: count < offered ? lastErr : undefined,
  };
}

export default { modelContext, wrap, registerTools };
