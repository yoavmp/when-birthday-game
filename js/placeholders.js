// Generates inline SVG placeholder images (as data: URLs) so a brand-new
// game has something visible to look at before any real assets are
// uploaded. No binary asset files are needed for these.
'use strict';

function svgDataUrl(svg) {
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}

const PLACEHOLDER_PHOTO_W = 1600;
const PLACEHOLDER_PHOTO_H = 1000;

function placeholderPhotoDataUrl(label, bg1, bg2) {
  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${PLACEHOLDER_PHOTO_W}" height="${PLACEHOLDER_PHOTO_H}">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${bg1}"/>
      <stop offset="1" stop-color="${bg2}"/>
    </linearGradient>
  </defs>
  <rect width="100%" height="100%" fill="url(#g)"/>
  <g font-family="Verdana, Arial, sans-serif" text-anchor="middle" fill="#ffffff">
    <text x="50%" y="46%" font-size="64" font-weight="700">PLACEHOLDER PHOTO</text>
    <text x="50%" y="56%" font-size="34">${label}</text>
    <text x="50%" y="68%" font-size="26" opacity="0.85">Replace me in the Organizer editor</text>
  </g>
</svg>`.trim();
  return svgDataUrl(svg);
}

const PLACEHOLDER_CAMPUS_W = 2000;
const PLACEHOLDER_CAMPUS_H = 1400;

function placeholderCampusMapDataUrl() {
  let blocks = '';
  const rnd = mulberry32(42);
  for (let i = 0; i < 14; i++) {
    const w = 80 + rnd() * 220;
    const h = 60 + rnd() * 160;
    const x = 60 + rnd() * (PLACEHOLDER_CAMPUS_W - w - 120);
    const y = 60 + rnd() * (PLACEHOLDER_CAMPUS_H - h - 120);
    blocks += `<rect x="${x.toFixed(0)}" y="${y.toFixed(0)}" width="${w.toFixed(0)}" height="${h.toFixed(0)}" fill="#ffffff" opacity="0.18" rx="6"/>`;
  }
  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${PLACEHOLDER_CAMPUS_W}" height="${PLACEHOLDER_CAMPUS_H}">
  <rect width="100%" height="100%" fill="#2f6b4f"/>
  <g stroke="#ffffff" stroke-opacity="0.12" stroke-width="2">
    ${Array.from({ length: 20 }, (_, i) => `<line x1="${(i * PLACEHOLDER_CAMPUS_W) / 20}" y1="0" x2="${(i * PLACEHOLDER_CAMPUS_W) / 20}" y2="${PLACEHOLDER_CAMPUS_H}"/>`).join('')}
    ${Array.from({ length: 14 }, (_, i) => `<line x1="0" y1="${(i * PLACEHOLDER_CAMPUS_H) / 14}" x2="${PLACEHOLDER_CAMPUS_W}" y2="${(i * PLACEHOLDER_CAMPUS_H) / 14}"/>`).join('')}
  </g>
  ${blocks}
  <g font-family="Verdana, Arial, sans-serif" text-anchor="middle" fill="#ffffff">
    <text x="50%" y="46%" font-size="70" font-weight="700">PLACEHOLDER CAMPUS MAP</text>
    <text x="50%" y="55%" font-size="34">Upload the real campus map image</text>
    <text x="50%" y="63%" font-size="26" opacity="0.85">Organizer -&gt; Campus Map -&gt; Upload Image</text>
  </g>
</svg>`.trim();
  return svgDataUrl(svg);
}

function mulberry32(seed) {
  let a = seed;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
