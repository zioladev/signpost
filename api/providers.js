const { declarationUrls } = require('../provider-sources.cjs');
const branchPreview = require('../branch-preview.cjs');

module.exports = function handler(req, res) {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const preview = branchPreview(req);
    res.status(200).json(preview ? { declaration_urls: [...preview.keys()], preview: true } : { declaration_urls: declarationUrls() });
  } catch {
    res.status(500).json({ error: 'Invalid provider source configuration' });
  }
};
