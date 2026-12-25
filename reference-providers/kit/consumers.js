// kit/consumers.js: which site may use this provider's tools from the window that opened it.
//
// Used by kit/stand-in.js. Exact origins, no wildcards. Nobody may show a provider in a frame:
// the header in ../vercel.json tells the browser so, and the authorize panel refuses there too.
const LIVE = 'https://signpost.ziola.dev';

// A Vercel branch preview of a provider trusts the preview of Signpost from the same branch,
// and nothing else. This can't match a live address.
const PREVIEW = /^(?:deckhouse|chairandcomb|hexregistry)-(git-[a-z0-9-]+\.vercel\.app)$/;

export function consumersFor(host = '') {
  const preview = PREVIEW.exec(host);
  return [preview ? `https://signpost-${preview[1]}` : LIVE];
}

export const CONSUMERS = consumersFor(typeof location !== 'undefined' ? location.host : '');
export const isConsumer = (origin) => CONSUMERS.includes(origin);

// A framing page can lay things over a button, so an approval click in a frame isn't one.
export const isFramed = (win = typeof window !== 'undefined' ? window : null) => Boolean(win && win.top && win.top !== win);

export default { CONSUMERS, consumersFor, isConsumer, isFramed };
