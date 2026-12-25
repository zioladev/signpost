// Vercel branch previews only. Each push gives Signpost and the three demo shops an address of
// their own, all from the same branch. There, Signpost points at the shops' previews instead of
// the live shops, so a change to all four can be tried together before anything is live.
//
// Previews sit behind a Vercel login that this server can't pass, so the declarations come
// from this repository's own copies. On any live address this returns null.
const SHOPS = {
  deckhouse: require('./fixtures/deckhouse.json'),
  chairandcomb: require('./fixtures/chairandcomb.json'),
  hexregistry: require('./fixtures/hexregistry.json'),
};

module.exports = function branchPreview(req, env = process.env) {
  if (env.VERCEL_ENV === 'production') return null;
  const host = String((req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || '');
  const branch = /^signpost-(git-[a-z0-9-]+\.vercel\.app)$/.exec(host);
  if (!branch) return null;
  return new Map(Object.entries(SHOPS).map(([name, declaration]) => {
    const surface_url = `https://${name}-${branch[1]}`;
    return [`${surface_url}/agent-capabilities.json`, { ...declaration, surface_url }];
  }));
};
