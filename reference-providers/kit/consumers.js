// kit/consumers.js: who may show this provider in a frame and use its tools there.
//
// One list, three uses:
//   - registerTool(..., { exposedTo })  native WebMCP, cross-origin exposure
//   - the stand-in (kit/stand-in.js)    the same calls, for browsers without WebMCP
//   - the authorize panel               an approval click counts only on this page itself
//                                       or inside one of these origins
//
// Exact origins, no wildcards. The matching HTTP header is in ../vercel.json
// (Content-Security-Policy: frame-ancestors), which is the browser-enforced half.
export const CONSUMERS = ['https://signpost.ziola.dev'];

export const isConsumer = (origin) => CONSUMERS.includes(origin);

// True when some other site is showing this page in a frame. A framing page can lay
// things over a button, so an approval click under a stranger is not an approval.
export function framedByStranger(win = typeof window !== 'undefined' ? window : null) {
  if (!win || win.top === win) return false;
  const ancestors = win.location && win.location.ancestorOrigins;
  if (!ancestors) return false; // not every browser has it; the CSP header covers those
  return ![...ancestors].every((o) => o === win.location.origin || isConsumer(o));
}

export default { CONSUMERS, isConsumer, framedByStranger };
