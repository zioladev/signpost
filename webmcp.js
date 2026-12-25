// webmcp.js: the one place Signpost's own pages touch WebMCP.
//
// NAMES. The API is still moving. Today's builds use document.modelContext. The 24 December
// 2026 spec draft renames this side to window.toolManager. No browser here has shipped that
// yet, so it isn't implemented; when one does, this file and reference-providers/kit/webmcp.js
// are the two that change.
const usable = (c) => c && typeof c.registerTool === 'function';

export function modelContext() {
  if (typeof document !== 'undefined' && usable(document.modelContext)) return document.modelContext;
  if (typeof navigator !== 'undefined' && usable(navigator.modelContext)) return navigator.modelContext;
  if (typeof navigator !== 'undefined' && usable(navigator.modelContextTesting)) return navigator.modelContextTesting;
  return null;
}

// Native registration where the browser has WebMCP. False where it doesn't.
export function registerTool(tool) {
  const mc = modelContext();
  if (!mc) return false;
  mc.registerTool(tool);
  return true;
}
