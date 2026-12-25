// signs.js: letters one arm of the post, and draws the shop at the end of its road. It draws whatever sign a provider declares for
// itself and knows no provider by name.
//
// A declaration may carry a `sign`. It is optional and only decoration: it isn't part of what
// resolve_surface returns, and it plays no part in matching. Without one, the arm gets plain
// lettering and the site's own address.
//
//   "sign": { "name", "font", "weight", "board", "ink", "accent",
//             "shape": "plank" | "arrow" | "tag",
//             "front": "house" | "porch" | "storefront" | "gallery",
//             "edge": { "style": "line" | "checks" | "chips", "colors": ["#rrggbb", ...] } }
//
// Everything in it was written by someone else, so nothing is used that doesn't fit the form.
const COLOR = /^#[0-9a-f]{6}$/i;
const PLAIN = { font: '', weight: 400, board: '#6d5140', ink: '#f4efe6', accent: '#f4efe6', shape: 'plank', front: 'house', edge: null };

const SHAPES = { // pointing right, 400 wide
  plank: 'M0 6L330 0 398 54 332 112 4 106Z',
  arrow: 'M0 0H330L400 57 332 114H0Z',
  tag: 'M18 0H316Q330 0 340 9L386 46Q394 53 386 60L340 97Q330 106 316 106H18Q0 106 0 88V18Q0 0 18 0Z',
};
const INSET = { plank: 'M11 13L328 7 388 54 329 105 12 99Z', arrow: 'M8 8H326L386 57 328 106H8Z', tag: 'M20 7H314Q326 7 334 14L378 50Q382 53 378 56L334 92Q326 99 314 99H20Q7 99 7 86V20Q7 7 20 7Z' };

// Four plain buildings, in the provider's own colors. Each stands on y = 0, about 120 wide.
const LIGHT = '#ffd38a';
const dots = (at) => at.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6"/>`).join('');
const FRONTS = {
  house: ({ board }) => `<path d="M-60 -52L0 -96 60 -52Z" fill="#3a2d2a"/><path d="M-50 -54H50V0H-50Z" fill="${board}"/><path d="M-38 -40h28v24h-28ZM12 -42h24v42h-24Z" fill="${LIGHT}"/>`,
  porch: ({ board }) => `<path d="M-62 -74L0 -116 62 -74Z" fill="#5e4534"/><path d="M-52 -76H52V-18H-52Z" fill="${board}"/><path d="M-40 -62h30v26h-30ZM8 -64h26v46h-26Z" fill="${LIGHT}"/><path d="M-70 -18H74M-62 -18V0M-28 -18V0M28 -18V0M66 -18V0" stroke="#8a6a4d" stroke-width="6"/><g fill="#ffe9b8">${dots([[-40, -86], [-24, -81], [-8, -79], [8, -79], [24, -81], [40, -86]])}</g>`,
  storefront: ({ board, accent }) => `<path d="M-60 0V-78h22v-14h72v14h22V0Z" fill="${board}"/><path d="M-50 -54h60v38h-60ZM18 -50h22V0h-22Z" fill="${LIGHT}"/><path d="M-28 -54v38M-50 -35h60" stroke="${board}" stroke-width="2"/><path d="M-40 -68q10 -9 18 0t18 0 18 0 20 -2" fill="none" stroke="${accent}" stroke-width="3"/><rect x="46" y="-56" width="8" height="40" fill="#ffffff"/><path d="M46 -46l8 -6M46 -36l8 -6M46 -26l8 -6" stroke="${board}" stroke-width="4"/>`,
  gallery: ({ board, accent, edge }) => {
    const colors = edge?.colors || [accent];
    let wall = '';
    for (let i = 0; i < 18; i += 1) wall += `<rect x="${-40 + (i % 6) * 13}" y="${-75 + Math.floor(i / 6) * 13}" width="11" height="11" fill="${colors[(i * 5 + Math.floor(i / 6)) % colors.length]}"/>`;
    return `<path d="M-60 0V-74a26 26 0 0 1 26 -26h68a26 26 0 0 1 26 26V0Z" fill="${board}"/><rect x="-44" y="-79" width="84" height="45" fill="#fffaf0"/>${wall}<path d="M34 0v-30a9 9 0 0 1 18 0V0Z" fill="#6b5a48"/>`;
  },
};
export const shopFront = (sign) => FRONTS[sign.front](sign);

export function readSign(decl) {
  const host = new URL(decl.surface_url).host.replace(/^www\./, '');
  const s = decl.sign && typeof decl.sign === 'object' ? decl.sign : {};
  const color = (v, or) => (typeof v === 'string' && COLOR.test(v) ? v : or);
  const edge = s.edge && ['line', 'checks', 'chips'].includes(s.edge.style) && Array.isArray(s.edge.colors)
    ? { style: s.edge.style, colors: s.edge.colors.filter((c) => color(c)).slice(0, 12) } : null;
  return {
    host,
    name: typeof s.name === 'string' && s.name.trim() ? s.name.trim().slice(0, 32) : host,
    font: typeof s.font === 'string' && /^[A-Za-z0-9 ]{2,40}$/.test(s.font) ? s.font : PLAIN.font,
    weight: [400, 500, 600, 700, 800, 900].includes(s.weight) ? s.weight : PLAIN.weight,
    board: color(s.board, PLAIN.board),
    ink: color(s.ink, PLAIN.ink),
    accent: color(s.accent, color(s.ink, PLAIN.accent)),
    shape: Object.hasOwn(SHAPES, s.shape) ? s.shape : PLAIN.shape,
    front: Object.hasOwn(FRONTS, s.front) ? s.front : PLAIN.front,
    edge: edge && edge.colors.length ? edge : null,
  };
}

// The lettering is the provider's own, so its font is fetched only when its arm is lettered.
export const fontUrl = ({ font, weight }) =>
  (font ? `https://fonts.googleapis.com/css2?family=${encodeURIComponent(font).replace(/%20/g, '+')}:wght@${weight}&display=swap` : '');

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function edgeArt({ edge, shape }) {
  if (!edge) return '';
  const { style, colors } = edge;
  if (style === 'line') return `<path d="${INSET[shape]}" fill="none" stroke="${colors[0]}" stroke-width="2.5" stroke-opacity=".8"/>`;
  if (style === 'chips') { const w = 252 / colors.length; return `<g transform="translate(34 93)">${colors.map((c, i) => `<rect x="${(i * w).toFixed(2)}" width="${w.toFixed(2)}" height="13" fill="${c}"/>`).join('')}</g>`; }
  const [a, b = '#ffffff'] = colors; // two columns of checks at the post end
  let out = `<rect width="28" height="114" fill="${b}"/>`;
  for (let i = 0; i < 8; i += 1) out += `<rect x="${i % 2 ? 0 : 14}" y="${i * 14.25}" width="14" height="14.25" fill="${a}"/>`;
  return out;
}

// left: this arm points left, so the board is mirrored and the words are not.
// says: the provider's own name for the capability, from its declaration.
export function letteredArm(sign, says, left) {
  const mirror = left ? ' transform="translate(400 0) scale(-1 1)"' : '';
  const x = left ? 62 : sign.edge?.style === 'checks' ? 44 : 26;
  const size = Math.min(50, Math.round(560 / Math.max(8, sign.name.length)));
  const family = sign.font ? `'${sign.font}',Georgia,serif` : "'Instrument Serif',Georgia,serif";
  return `<g${mirror}><path class="board" d="${SHAPES[sign.shape]}" fill="${sign.board}"/>${edgeArt(sign)}</g>` +
    `<text class="name" x="${x}" y="62" font-family="${family}" font-weight="${sign.weight}" font-size="${size}" fill="${sign.ink}">${esc(sign.name)}</text>` +
    `<text class="says" x="${x + 2}" y="86" font-family="${family}" font-weight="${sign.weight}" font-size="19" fill="${sign.accent}">${esc(says)}</text>`;
}

export const capabilityWords = (id) => String(id).replace(/[_-]+/g, ' ').trim().slice(0, 40);
