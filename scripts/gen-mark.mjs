// Generates src/lib/brand-mark.svg: the parchment-scroll app mark.
//
// The sheet height is the only knob, and it is a design decision, not a detail:
// the mark doubles as the app icon, and a wide sheet is width-limited in a
// square tile (424x300 could only reach 61% of the tile height before hitting
// the sides, which made the icon read as a band of paper with two posts).
// 424x340 fills the tile without going square and losing the scroll shape.
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const SHEET = { w: 424, h: 340, roll: 62, sag: 8 };

// The drop shadow reaches ~20 units past the drawing on every side and ~42
// below it. The viewBox is that alpha bbox plus two units of slack: anything
// tighter clips the shadow into a hard vertical edge at the sides.
const VIEWBOX = { x: -22, y: -30, w: SHEET.w + 44, h: SHEET.h + 82 };

const C = {
  paper: '#f8ebcd',
  paperLight: '#fffaf0',
  paperDark: '#eddcb8',
  rim: '#bf8f4d',
  ink: '#5b3f24',
  accent: '#1d4ed8',
};

const n1 = (v) => Number(v.toFixed(1));

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- paper ----------
const sagY = (t, sag) => sag * 4 * t * (1 - t);

function tornEdge(x0, x1, baseY, sag, seed, { amp = 1.5, step = 9, wave = 0, waves = 2.4 } = {}) {
  const rnd = mulberry32(seed);
  const n = Math.max(4, Math.round((x1 - x0) / step));
  const span = x1 - x0;
  const pts = [];
  for (let i = 0; i <= n; i += 1) {
    const t = i / n;
    const x = x0 + span * t;
    const u = Math.min(1, Math.min(t, 1 - t) / 0.2);
    const taper = u * u * (3 - 2 * u);
    const undulate = wave * Math.sin(t * Math.PI * waves + seed * 0.9) * taper;
    const j = (rnd() - 0.5) * 2 * amp * taper;
    pts.push([x, baseY + sagY(t, sag) + undulate + j]);
  }
  return pts;
}

/** A sheet held between two rolls: torn top and bottom edges, sagging in the middle. */
function paperPath(w, h, sag, seed, edge = {}) {
  const top = tornEdge(0, w, 0, sag, seed, edge);
  const bot = tornEdge(0, w, h, sag, seed + 1, { ...edge, wave: (edge.wave ?? 0) * 0.8 }).reverse();
  const pts = [...top, ...bot];
  return `M${pts.map((p) => `${n1(p[0])},${n1(p[1])}`).join('L')}Z`;
}

// ---------- rolls ----------
function rollBodyPath(x, y0, y1, roll) {
  const ry = roll * 0.2;
  const r = n1(roll / 2);
  return `M${n1(x)},${n1(y0)} A${r},${n1(ry)} 0 0 1 ${n1(x + roll)},${n1(y0)} L${n1(x + roll)},${n1(y1)} A${r},${n1(ry)} 0 0 1 ${n1(x)},${n1(y1)} Z`;
}

/** A vertical roll: cylinder body, end face at the top, paper layers in the face. */
function rollArt(id, x, y0, y1, roll) {
  const ry = roll * 0.2;
  const cx = x + roll / 2;
  const inner = x > 0 ? x : x + roll;

  return `<g><path d="${rollBodyPath(x, y0, y1, roll)}" fill="url(#${id}-roll)"/>
    <path d="M${n1(inner)},${n1(y0 + ry)} L${n1(inner)},${n1(y1 - ry)}" stroke="${C.rim}" stroke-opacity="0.55" stroke-width="1.4"/>
    <path d="M${n1(inner)},${n1(y0 + ry)} L${n1(inner)},${n1(y1 - ry)}" stroke="#fff" stroke-opacity="0.28" stroke-width="1.2" transform="translate(${x > 0 ? -1.8 : 1.8} 0)"/>
    <ellipse cx="${n1(cx)}" cy="${n1(y0)}" rx="${n1(roll / 2)}" ry="${n1(ry)}" fill="url(#${id}-rolltop)" stroke="${C.rim}" stroke-opacity="0.55" stroke-width="1.4"/>
  </g>`;
}

// ---------- map marks ----------
function route(d, { color = C.ink, opacity = 0.5, width = 3.2 } = {}) {
  return `<path d="${d}" fill="none" stroke="${color}" stroke-opacity="${opacity}" stroke-width="${width}" stroke-linecap="round" stroke-dasharray="9 8"/>`;
}

function xMark(x, y, s, { color = C.ink, opacity = 0.8, width = 5.5 } = {}) {
  return `<g stroke="${color}" stroke-opacity="${opacity}" stroke-width="${width}" stroke-linecap="round" fill="none">
    <path d="M${n1(x - s)},${n1(y - s)} Q${n1(x)},${n1(y - s * 0.15)} ${n1(x + s)},${n1(y + s)}"/>
    <path d="M${n1(x + s)},${n1(y - s)} Q${n1(x)},${n1(y - s * 0.15)} ${n1(x - s)},${n1(y + s)}"/>
  </g>`;
}

function joinContourSegments(segs) {
  const key = (p) => `${Math.round(p[0] * 8)},${Math.round(p[1] * 8)}`;
  const adj = new Map();
  segs.forEach((seg, i) => {
    for (const p of seg) {
      const k = key(p);
      if (!adj.has(k)) adj.set(k, []);
      adj.get(k).push(i);
    }
  });

  const used = new Array(segs.length).fill(false);
  const lines = [];

  const walk = (startKey) => {
    const pts = [];
    let cur = startKey;
    for (;;) {
      const next = (adj.get(cur) || []).find((i) => !used[i]);
      if (next === undefined) break;
      used[next] = true;
      const seg = segs[next];
      const from = key(seg[0]) === cur ? seg[0] : seg[1];
      const to = key(seg[0]) === cur ? seg[1] : seg[0];
      if (pts.length === 0) pts.push(from);
      pts.push(to);
      cur = key(to);
    }
    return pts;
  };

  for (const [k, list] of adj) {
    if (list.length === 1) {
      const pts = walk(k);
      if (pts.length > 1) lines.push(pts);
    }
  }
  segs.forEach((seg, i) => {
    if (used[i]) return;
    const pts = walk(key(seg[0]));
    if (pts.length > 1) lines.push(pts);
  });

  return lines;
}

function smoothOpen(pts) {
  if (pts.length < 3) return pts;
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i += 1) {
    out.push([(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Highest point of the field near `near`, so the X sits on the real summit. */
function summitOf(bumps, near, r = 70) {
  const f = (x, y) =>
    bumps.reduce((sum, b) => sum + b.a * Math.exp(-((x - b.x) ** 2 + (y - b.y) ** 2) / (2 * b.s * b.s)), 0);
  let best = near;
  let bestV = -Infinity;
  for (let i = -10; i <= 10; i += 1) {
    for (let j = -10; j <= 10; j += 1) {
      const x = near[0] + (r * i) / 10;
      const y = near[1] + (r * j) / 10;
      const v = f(x, y);
      if (v > bestV) { bestV = v; best = [x, y]; }
    }
  }
  return best;
}

/**
 * Contour lines from a smooth height field, via marching squares: the lines
 * never cross, and they cover the whole sheet the way a real topo map does.
 * Segments are chained back into polylines so the strokes stay continuous.
 */
function terrainArt({ w, h, bumps, count = 12, nx = 72, ny = 52, opacity = 0.18, weight = 1.3 }) {
  const field = (x, y) =>
    bumps.reduce((sum, b) => sum + b.a * Math.exp(-((x - b.x) ** 2 + (y - b.y) ** 2) / (2 * b.s * b.s)), 0);

  const xs = [];
  const ys = [];
  for (let i = 0; i <= nx; i += 1) xs.push((i / nx) * w);
  for (let j = 0; j <= ny; j += 1) ys.push((j / ny) * h);

  const V = [];
  let lo = Infinity;
  let hi = -Infinity;
  for (let j = 0; j <= ny; j += 1) {
    V[j] = [];
    for (let i = 0; i <= nx; i += 1) {
      const v = field(xs[i], ys[j]);
      V[j][i] = v;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  }

  const levels = [];
  for (let k = 1; k <= count; k += 1) levels.push(lo + ((hi - lo) * k) / (count + 1));

  const paths = levels.map((L) => {
    const segs = [];
    for (let j = 0; j < ny; j += 1) {
      for (let i = 0; i < nx; i += 1) {
        const x0 = xs[i];
        const x1 = xs[i + 1];
        const y0 = ys[j];
        const y1 = ys[j + 1];
        const v00 = V[j][i];
        const v10 = V[j][i + 1];
        const v11 = V[j + 1][i + 1];
        const v01 = V[j + 1][i];
        let idx = 0;
        if (v00 > L) idx |= 1;
        if (v10 > L) idx |= 2;
        if (v11 > L) idx |= 4;
        if (v01 > L) idx |= 8;
        if (idx === 0 || idx === 15) continue;

        const top = [x0 + ((x1 - x0) * (L - v00)) / (v10 - v00), y0];
        const right = [x1, y0 + ((y1 - y0) * (L - v10)) / (v11 - v10)];
        const bottom = [x0 + ((x1 - x0) * (L - v01)) / (v11 - v01), y1];
        const left = [x0, y0 + ((y1 - y0) * (L - v00)) / (v01 - v00)];
        const avg = (v00 + v10 + v11 + v01) / 4;

        switch (idx) {
          case 1: case 14: segs.push([left, top]); break;
          case 2: case 13: segs.push([top, right]); break;
          case 3: case 12: segs.push([left, right]); break;
          case 4: case 11: segs.push([right, bottom]); break;
          case 6: case 9: segs.push([top, bottom]); break;
          case 7: case 8: segs.push([left, bottom]); break;
          case 5:
            if (avg > L) { segs.push([top, right], [bottom, left]); }
            else { segs.push([left, top], [right, bottom]); }
            break;
          case 10:
            if (avg > L) { segs.push([left, top], [right, bottom]); }
            else { segs.push([top, right], [bottom, left]); }
            break;
          default: break;
        }
      }
    }
    return joinContourSegments(segs);
  });

  return `<g fill="none" stroke-linecap="round" stroke-linejoin="round">${paths
    .map((lines, i) => {
      const index = i % 4 === 2;
      const d = lines
        .filter((pts) => {
          let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
          for (const [px, py] of pts) {
            minX = Math.min(minX, px); maxX = Math.max(maxX, px);
            minY = Math.min(minY, py); maxY = Math.max(maxY, py);
          }
          return Math.hypot(maxX - minX, maxY - minY) > 9;
        })
        .map((pts) => {
          const sp = smoothOpen(pts);
          let out = `M${n1(sp[0][0])},${n1(sp[0][1])}`;
          for (let k = 1; k < sp.length - 1; k += 1) out += `Q${n1(pts[k][0])},${n1(pts[k][1])} ${n1(sp[k][0])},${n1(sp[k][1])}`;
          out += `L${n1(sp[sp.length - 1][0])},${n1(sp[sp.length - 1][1])}`;
          return out;
        })
        .join('');
      return `<path d="${d}" stroke="${C.ink}" stroke-opacity="${index ? opacity + 0.12 : opacity}" stroke-width="${index ? weight + 0.7 : weight}"/>`;
    })
    .join('')}</g>`;
}

function scrollContent({ w, h, sag, id, route: road, xAt, contours }) {
  const out = [];
  const inset = 26;
  for (let i = 1; i <= 2; i += 1) {
    const x = inset + ((w - 2 * inset) * i) / 3;
    out.push(`<path d="M${n1(x)},${n1(sagY(x / w, sag))} L${n1(x)},${n1(h + sagY(x / w, sag))}" stroke="${C.ink}" stroke-opacity="0.15" stroke-width="2" stroke-linecap="round"/>`);
  }
  for (let i = 1; i <= 2; i += 1) {
    const y = inset + ((h - 2 * inset) * i) / 3;
    out.push(`<path d="M0,${n1(y)} Q${n1(w / 2)},${n1(y + sag)} ${w},${n1(y)}" fill="none" stroke="${C.ink}" stroke-opacity="0.15" stroke-width="2" stroke-linecap="round"/>`);
  }
  if (contours) out.push(contours);
  if (road) {
    out.push(road);
    out.push(xMark(xAt[0], xAt[1], 12, { width: 5 }));
  }
  return out.join('');
}

/** The scroll: paper between two rolls, with the pin planted on the open middle. */
function scrollArt({ id, w, h, roll, sag, content, pinScale, pinAt }) {
  const path = paperPath(w, h, sag, 7, { wave: 11, amp: 1.8, step: 8, waves: 1.4 });
  const pad = 8;
  const y0 = -pad;
  const y1 = h + pad;
  const defs = `<defs>
    <linearGradient id="${id}-paper" x1="0" y1="0" x2="0.2" y2="1">
      <stop offset="0" stop-color="${C.paperLight}"/>
      <stop offset="0.45" stop-color="${C.paper}"/>
      <stop offset="1" stop-color="${C.paperDark}"/>
    </linearGradient>
    <linearGradient id="${id}-roll" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#a8803f"/>
      <stop offset="0.07" stop-color="#d9b884"/>
      <stop offset="0.24" stop-color="#f7ebcf"/>
      <stop offset="0.38" stop-color="#fffaf0"/>
      <stop offset="0.62" stop-color="#f3e4c4"/>
      <stop offset="0.85" stop-color="#e5cda4"/>
      <stop offset="1" stop-color="#ab8344"/>
    </linearGradient>
    <linearGradient id="${id}-rolltop" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fffaf0"/>
      <stop offset="0.55" stop-color="#f7ebcf"/>
      <stop offset="1" stop-color="#ecd8b0"/>
    </linearGradient>
    <linearGradient id="${id}-shade-l" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${C.ink}" stop-opacity="0.3"/>
      <stop offset="1" stop-color="${C.ink}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="${id}-shade-r" x1="1" y1="0" x2="0" y2="0">
      <stop offset="0" stop-color="${C.ink}" stop-opacity="0.3"/>
      <stop offset="1" stop-color="${C.ink}" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="${id}-vig" cx="0.5" cy="0.42" r="0.75">
      <stop offset="0.5" stop-color="${C.rim}" stop-opacity="0"/>
      <stop offset="1" stop-color="${C.rim}" stop-opacity="0.24"/>
    </radialGradient>
    <filter id="${id}-shadow" x="-20%" y="-25%" width="140%" height="150%">
      <feDropShadow dx="0" dy="11" stdDeviation="12" flood-color="#3a2a12" flood-opacity="0.32"/>
    </filter>
    <filter id="${id}-grain" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="4" seed="11"/>
      <feColorMatrix type="matrix" values="0 0 0 0 0.4 0 0 0 0 0.27 0 0 0 0 0.14 0 0 0 0.34 0"/>
    </filter>
    <filter id="${id}-soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="4"/></filter>
    <clipPath id="${id}-clip"><path d="${path}"/></clipPath>
  </defs>`;

  const pinX = w * pinAt[0];
  const pinY = h * pinAt[1];
  const pin = `<ellipse cx="${n1(pinX)}" cy="${n1(pinY + 3 * pinScale)}" rx="${n1(27 * pinScale)}" ry="${n1(8 * pinScale)}" fill="#3a2a12" fill-opacity="0.22" filter="url(#${id}-soft)"/>
       <g transform="translate(${n1(pinX)} ${n1(pinY)}) scale(${pinScale})">
         <path d="M0,0 C-7,-26 -40,-46 -40,-72 A40,40 0 1 1 40,-72 C40,-46 7,-26 0,0 Z" fill="${C.accent}"/>
         <circle cx="0" cy="-72" r="13" fill="${C.paperLight}"/>
       </g>`;

  const silhouette = `<path d="${path}"/><path d="${rollBodyPath(0, y0, y1, roll)}"/><path d="${rollBodyPath(w - roll, y0, y1, roll)}"/>`;

  return `<g>
    ${defs}
    <g filter="url(#${id}-shadow)" fill="#f8ebcd">${silhouette}</g>
    <path d="${path}" fill="url(#${id}-paper)"/>
    <g clip-path="url(#${id}-clip)">
      <rect x="0" y="-20" width="${w}" height="${h + 40}" filter="url(#${id}-grain)" opacity="0.42"/>
      <rect x="0" y="-20" width="${w}" height="${h + 40}" fill="url(#${id}-vig)"/>
      ${content}
      <rect x="${n1(roll - 4)}" y="-20" width="56" height="${h + 40}" fill="url(#${id}-shade-l)"/>
      <rect x="${n1(w - roll - 52)}" y="-20" width="56" height="${h + 40}" fill="url(#${id}-shade-r)"/>
    </g>
    ${pin}
    ${rollArt(id, 0, y0, y1, roll)}
    ${rollArt(id, w - roll, y0, y1, roll)}
  </g>`;
}

// Hills, authored against the 300-high sheet the mark was first drawn at; the
// y positions stretch with SHEET.h so every height is the same picture.
const BUMPS = [
  { x: 32, y: 46, a: 0.8, s: 50 },
  { x: 140, y: 30, a: 0.55, s: 40 },
  { x: 62, y: 176, a: 0.6, s: 44 },
  { x: 190, y: 236, a: 0.75, s: 46 },
  { x: 344, y: 258, a: 0.7, s: 48 },
  { x: 392, y: 120, a: 0.6, s: 42 },
  { x: 424 * 0.7, y: 300 * 0.27, a: 1.05, s: 42 },
  { x: 250, y: 150, a: 0.4, s: 60 },
];

export function markSvg() {
  const { w, h, roll, sag } = SHEET;
  const ky = h / 300;
  const bumps = BUMPS.map((b) => ({ ...b, y: b.y * ky }));
  const summit = summitOf(bumps, [w * 0.7, h * 0.27], 64);
  const foot = [w * 0.38, h * 0.82];
  const road = `M${n1(22)},${n1(h * 0.94)} C${n1(64)},${n1(h * 0.87)} ${n1(118)},${n1(h * 0.9)} ${n1(foot[0])},${n1(foot[1])} C${n1(foot[0] + 46)},${n1(foot[1] - 26)} ${n1(foot[0] + 72)},${n1(foot[1] - 78)} ${n1(foot[0] + 92)},${n1(foot[1] - 116)} C${n1(summit[0] - 36)},${n1(summit[1] + 74)} ${n1(summit[0] - 17)},${n1(summit[1] + 40)} ${n1(summit[0] - 9)},${n1(summit[1] + 13)}`;

  const content = scrollContent({
    w,
    h,
    sag,
    id: 'muaps-mark',
    contours: terrainArt({ w, h, bumps }),
    route: route(road, { opacity: 0.45, width: 3.4 }),
    xAt: summit,
  });

  const body = scrollArt({ id: 'muaps-mark', w, h, roll, sag, content, pinScale: 1.28, pinAt: [0.38, 0.82] });

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VIEWBOX.x} ${VIEWBOX.y} ${VIEWBOX.w} ${VIEWBOX.h}">
  ${body}
</svg>
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = resolve(root, 'src/lib/brand-mark.svg');
  writeFileSync(file, markSvg());
  console.log('wrote', 'src/lib/brand-mark.svg');
}
