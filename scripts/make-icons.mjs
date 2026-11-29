// Draws the app icons (the smug chip, plus the dealer, table flip and Sharky as
// alternates) and writes them as PNGs. No dependencies: shapes are rendered with 4×4
// supersampling and encoded with Node's zlib.
//
// Run once after changing the design:  node scripts/make-icons.mjs

import { deflateSync } from 'node:zlib';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');

/* ---------- PNG encoding ---------- */
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
// rgb: drop the alpha channel (the App Store icon must have none)
function encodePNG(size, rgba, rgb = false) {
  const bpp = rgb ? 3 : 4, stride = size * bpp;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    if (!rgb) { rgba.copy(raw, y * (stride + 1) + 1, y * size * 4, (y + 1) * size * 4); continue; }
    for (let x = 0; x < size; x++) for (let c = 0; c < 3; c++) raw[y * (stride + 1) + 1 + x * 3 + c] = rgba[(y * size + x) * 4 + c];
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = rgb ? 2 : 6;   // RGB or RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ---------- Drawing ---------- */
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const FELT_IN = hex('#17804f');
const FELT_OUT = hex('#063a24');
const GOLD_HI = hex('#f6dd94');
const GOLD_LO = hex('#c4923a');

// A tiny vector renderer. Each design is a list of shapes in a 100×100 box, painted
// bottom to top over the felt. A shape is { box: [x0, y0, x1, y1], hit(x, y), col }.
const rot = (a, cx, cy) => {
  const r = a * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  return { to: (x, y) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c],
           back: (x, y) => [cx + (x - cx) * c + (y - cy) * s, cy - (x - cx) * s + (y - cy) * c] };
};
const shape = (box, hit, col, t) => {
  if (!t) return { box, hit, col: hex(col) };
  const pts = [[box[0], box[1]], [box[2], box[1]], [box[0], box[3]], [box[2], box[3]]].map(p => t.to(...p));
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return { box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], hit: (x, y) => hit(...t.back(x, y)), col: hex(col) };
};
const circle = (cx, cy, r, col, t) => shape([cx - r, cy - r, cx + r, cy + r], (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r, col, t);
const ellipse = (cx, cy, rx, ry, col) => shape([cx - rx, cy - ry, cx + rx, cy + ry], (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1, col);
const rect = (x0, y0, w, h, r, col, t) => shape([x0, y0, x0 + w, y0 + h], (x, y) => {
  const dx = Math.max(x0 + r - x, 0, x - (x0 + w - r)), dy = Math.max(y0 + r - y, 0, y - (y0 + h - r));
  return x >= x0 && x <= x0 + w && y >= y0 && y <= y0 + h && dx * dx + dy * dy <= r * r;
}, col, t);
// A ring (a stroked circle), optionally dashed into n equal dashes
const ring = (cx, cy, r, w, col, n = 0) => shape([cx - r - w, cy - r - w, cx + r + w, cy + r + w], (x, y) => {
  if (Math.abs(Math.hypot(x - cx, y - cy) - r) > w / 2) return false;
  return !n || ((Math.atan2(y - cy, x - cx) / (2 * Math.PI) + 1) * n) % 1 < 0.5;
}, col);
// SVG-style path data (M L H V Q Z, absolute or relative) → a list of points
function pathPts(d) {
  const tok = d.match(/[MLHVQZmlhvqz]|-?\d*\.?\d+/g);
  const out = [];
  let i = 0, cmd = '', x = 0, y = 0;
  const num = () => parseFloat(tok[i++]);
  while (i < tok.length) {
    if (/[a-z]/i.test(tok[i])) cmd = tok[i++];
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    if (C === 'Z') continue;
    if (C === 'M' || C === 'L') { const nx = num(), ny = num(); x = rel ? x + nx : nx; y = rel ? y + ny : ny; out.push([x, y]); }
    else if (C === 'H') { const n = num(); x = rel ? x + n : n; out.push([x, y]); }
    else if (C === 'V') { const n = num(); y = rel ? y + n : n; out.push([x, y]); }
    else if (C === 'Q') {
      let cx = num(), cy = num(), ex = num(), ey = num();
      if (rel) { cx += x; cy += y; ex += x; ey += y; }
      for (let k = 1; k <= 24; k++) { const t = k / 24, u = 1 - t; out.push([u * u * x + 2 * u * t * cx + t * t * ex, u * u * y + 2 * u * t * cy + t * t * ey]); }
      x = ex; y = ey;
    }
  }
  return out;
}
const bounds = (pts, pad = 0) => [Math.min(...pts.map(p => p[0])) - pad, Math.min(...pts.map(p => p[1])) - pad, Math.max(...pts.map(p => p[0])) + pad, Math.max(...pts.map(p => p[1])) + pad];
// A filled path (even-odd)
const fill = (d, col, t) => {
  const pts = pathPts(d);
  return shape(bounds(pts), (x, y) => {
    let inside = false;
    for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) {
      const [xa, ya] = pts[a], [xb, yb] = pts[b];
      if ((ya > y) !== (yb > y) && x < xa + (y - ya) * (xb - xa) / (yb - ya)) inside = !inside;
    }
    return inside;
  }, col, t);
};
// A stroked path with round ends
const stroke = (d, w, col) => {
  const pts = pathPts(d), h = w / 2;
  return shape(bounds(pts, h), (x, y) => {
    for (let k = 1; k < pts.length; k++) {
      const [ax, ay] = pts[k - 1], [bx, by] = pts[k];
      const vx = bx - ax, vy = by - ay, l = vx * vx + vy * vy;
      const t = l ? Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / l)) : 0;
      if ((x - ax - t * vx) ** 2 + (y - ay - t * vy) ** 2 <= h * h) return true;
    }
    return false;
  }, col);
};
// A casino chip: a coloured disc with a dashed white edge
const chip = (cx, cy, r, col) => [circle(cx, cy, r + 1.3, '#ffffff'), circle(cx, cy, r, col), ring(cx, cy, r, 2.6, col === '#e9c46a' ? '#b8862e' : '#ffffff', Math.round(2 * Math.PI * r / 6))];

/* ---------- The designs ---------- */
const DESIGNS = {
  // The smug chip: the main icon
  chip: () => [
    circle(50, 52, 39, '#8f1f19'),
    circle(50, 51, 38, '#c8342c'),
    ring(50, 51, 33.5, 8, '#ffffff', 12),
    circle(50, 51, 26, '#b02a23'),
    ring(50, 51, 26, 2.6, '#e9c46a'),
    circle(40, 46, 8, '#ffffff'), circle(43, 48, 3.8, '#111111'),
    circle(61, 46, 6, '#ffffff'), circle(63, 48, 3, '#111111'),
    stroke('M31 37 L47 41', 3.6, '#3a0b08'),
    stroke('M55 40 L69 35', 3.6, '#3a0b08'),
    rect(55, 61, 5, 5.5, 1, '#e9c46a'),
    stroke('M38 61 Q52 69 64 57', 3.6, '#3a0b08'),
  ],
  // The dealer: a googly-eyed monster in a gold visor, holding a card
  dealer: () => {
    const card = rot(18, 80, 76);
    return [
      ellipse(50, 60, 33, 31, '#7f4fc9'),
      fill('M17 40 Q50 14 83 40 L78 44 Q50 26 22 44Z', '#e9c46a'),
      stroke('M28 34 Q50 18 72 34', 2, '#f6dd94'),
      circle(38, 54, 11, '#ffffff'), circle(42, 57, 5, '#111111'),
      circle(63, 52, 7.5, '#ffffff'), circle(60, 50, 3.5, '#111111'),
      stroke('M30 44 L46 47', 3.5, '#2a1650'),
      fill('M33 70 Q52 86 70 68 Q52 76 33 70Z', '#2a1650'),
      rect(48, 72, 5, 5, 0.5, '#e9c46a'), rect(40, 71, 5, 4, 0.5, '#ffffff'),
      rect(70, 62, 17, 24, 3, '#ffffff', card),
      fill('M78.5 69 l-4 5 4 5 4-5z', '#c8342c', card),
    ];
  },
  // Table flip: the table on its side, chips and a card in the air
  flip: () => {
    const t = rot(-32, 48, 62);
    return [
      rect(22, 69, 6, 18, 0, '#8a5a2b', t), rect(66, 69, 6, 18, 0, '#8a5a2b', t),
      rect(14, 56, 66, 13, 4, '#0a4a2e', t),
      rect(14, 56, 66, 5, 2, '#e9c46a', t),
      ...chip(70, 24, 9, '#c8342c'), ...chip(34, 20, 7, '#111111'), ...chip(84, 48, 6, '#e9c46a'),
      rect(55, 34, 11, 15, 2, '#ffffff', rot(30, 60, 41)),
      stroke('M50 12 V20', 3, '#ff5a4e'), stroke('M46 16 H54', 3, '#ff5a4e'),
      stroke('M58 14 L64 10', 2, '#f6dd94'), stroke('M60 20 L68 20', 2, '#f6dd94'),
    ];
  },
  // Sharky: the loan shark in a top hat and monocle, with a gold chip
  shark: () => [
    fill('M10 104 Q14 46 50 42 Q86 46 90 104Z', '#8a9bb0'),
    fill('M24 104 Q30 74 50 72 Q70 74 76 104Z', '#dfe6ee'),
    rect(30, 14, 40, 26, 3, '#151515'), rect(22, 38, 56, 7, 3, '#151515'), rect(30, 30, 40, 6, 0, '#e9c46a'),
    circle(38, 56, 5, '#111111'),
    ring(62, 56, 6.5, 2.5, '#e9c46a'), circle(62, 56, 3.5, '#111111'),
    stroke('M32 52 L43 54', 3, '#4d5a6a'), stroke('M57 53 L68 50', 3, '#4d5a6a'),
    fill('M28 68 Q50 82 72 68 Z', '#3a1010'),
    fill('M30 68.6 l4 5 4-4 4 5 4-4.5 4 5 4-5 4 4.5 4-5 4 4 L70 68.4 L72 68 Q50 72 28 68Z', '#ffffff'),
    ...chip(82, 82, 11, '#e9c46a'),
  ],
};

// Renders a design at size×size. scale < 1 shrinks the art toward the middle (for
// maskable icons, which get cropped to a circle).
function drawIcon(size, design, { scale = 1, rgb = false } = {}) {
  const shapes = DESIGNS[design]();
  const px = Buffer.alloc(size * size * 4);
  const S = 4, unit = 100 / size;
  for (let y = 0; y < size; y++) {
    // Only the shapes that touch this row
    const y0 = ((y * unit - 50) / scale) + 50, y1 = (((y + 1) * unit - 50) / scale) + 50;
    const row = shapes.filter(s => s.box[3] >= y0 && s.box[1] <= y1);
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size - 0.5, dy = (y + 0.5) / size - 0.42;
      const felt = mix(FELT_IN, FELT_OUT, Math.min(1, Math.hypot(dx, dy) / 0.75));
      const x0 = ((x * unit - 50) / scale) + 50, x1 = (((x + 1) * unit - 50) / scale) + 50;
      const here = row.filter(s => s.box[2] >= x0 && s.box[0] <= x1);
      const acc = [0, 0, 0];
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
        const u = (((x + (sx + 0.5) / S) * unit - 50) / scale) + 50, v = (((y + (sy + 0.5) / S) * unit - 50) / scale) + 50;
        let col = felt;
        for (let k = here.length - 1; k >= 0; k--) if (here[k].hit(u, v)) { col = here[k].col; break; }
        acc[0] += col[0]; acc[1] += col[1]; acc[2] += col[2];
      }
      const i = (y * size + x) * 4;
      px[i] = Math.round(acc[0] / (S * S)); px[i + 1] = Math.round(acc[1] / (S * S)); px[i + 2] = Math.round(acc[2] / (S * S)); px[i + 3] = 255;
    }
  }
  return encodePNG(size, px, rgb);
}

// The old spade, kept for the launch screen. In its own units: a heart curve turned
// point-up, plus a flared stem; spans u in [-1.14, 1.14] and v in [-1, 1.75].
function inSpade(u, v) {
  const a = u * u + v * v - 1;
  if (a * a * a - u * u * v * v * v <= 0) return true;
  if (v >= 0.75 && v <= 1.75) {
    const t = (v - 0.75) / 1.0;
    return Math.abs(u) <= 0.07 + 0.43 * Math.pow(t, 1.7);
  }
  return false;
}

// The iPhone app's launch screen: the gold spade, small, on the floor's night colour
function drawSplash(size) {
  const px = Buffer.alloc(size * size * 4);
  const bg = hex('#07040c');
  const k = (0.13 * size) / 2.75;
  const cx = size / 2, cy = size / 2 - 0.375 * k;
  const x0 = Math.floor(cx - 1.2 * k), x1 = Math.ceil(cx + 1.2 * k), y0 = Math.floor(cy - 1.05 * k), y1 = Math.ceil(cy + 1.8 * k);
  const S = 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let color = bg;
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) {
        let cov = 0;
        for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) if (inSpade((x + (sx + 0.5) / S - cx) / k, (y + (sy + 0.5) / S - cy) / k)) cov++;
        cov /= S * S;
        if (cov) { const t = Math.min(1, Math.max(0, (y - (cy - k)) / (2.75 * k))); color = mix(bg, mix(GOLD_HI, GOLD_LO, t), cov); }
      }
      const i = (y * size + x) * 4;
      px[i] = Math.round(color[0]); px[i + 1] = Math.round(color[1]); px[i + 2] = Math.round(color[2]); px[i + 3] = 255;
    }
  }
  return encodePNG(size, px, true);
}

await mkdir(outDir, { recursive: true });
const files = [
  ['icon-192.png', 192, {}],
  ['icon-512.png', 512, {}],
  ['icon-maskable-512.png', 512, { scale: 0.8 }],   // keep the art in the central safe zone
  ['apple-touch-icon.png', 180, {}],
];
for (const [name, size, opts] of files) {
  await writeFile(join(outDir, name), drawIcon(size, 'chip', opts));
  console.log(`wrote public/icons/${name}`);
}
// Small previews for the app icon picker in Settings
for (const d of Object.keys(DESIGNS)) {
  await writeFile(join(outDir, `alt-${d}.png`), drawIcon(120, d));
  console.log(`wrote public/icons/alt-${d}.png`);
}

// The iPhone app (ios/, made by Capacitor): its App Store icon, the alternate icons
// (picked in Settings) and the launch screen
const assets = join(dirname(fileURLToPath(import.meta.url)), '..', 'ios', 'App', 'App', 'Assets.xcassets');
await writeFile(join(assets, 'AppIcon.appiconset', 'AppIcon-512@2x.png'), drawIcon(1024, 'chip', { rgb: true }));
console.log('wrote the iOS app icon (1024, no alpha)');
export const ALT_ICONS = { dealer: 'AppIcon-Dealer', flip: 'AppIcon-Flip', shark: 'AppIcon-Sharky' };
for (const [d, set] of Object.entries(ALT_ICONS)) {
  const dir = join(assets, `${set}.appiconset`);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'icon-1024.png'), drawIcon(1024, d, { rgb: true }));
  await writeFile(join(dir, 'Contents.json'), JSON.stringify({
    images: [{ filename: 'icon-1024.png', idiom: 'universal', platform: 'ios', size: '1024x1024' }],
    info: { author: 'xcode', version: 1 },
  }, null, 2) + '\n');
  console.log(`wrote the iOS alternate icon ${set}`);
}
const splash = drawSplash(2732);
for (const f of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) await writeFile(join(assets, 'Splash.imageset', f), splash);
console.log('wrote the iOS launch screen');
