// Draws docs/github-social-preview.png, the 1280x640 card for the repository's
// social preview. GitHub has no API for that image, so it is uploaded by hand —
// which is why it is generated: a card drawn once and committed would keep an
// old mark, an old overlay colour and an old flag shape, and nothing in the app
// reads the file to notice.
//
// resvg rather than a browser: the map is a drawing, not a screenshot, so there
// is no app to drive and no Chromium to install. The flag silhouette and its
// number placement come from flagMark.js, the overlay colour from
// overlayColor.js, and the marker radii from draw.js, so the card cannot drift
// from what the app paints on a map.
//
// The markers are drawn larger than the app's: at 1280 px wide a 40 px flag and
// a 6 px dot read as specks, and this is an illustration of a map view rather
// than a screenshot of one. The flag is 1.8x the app's height and the dot 2x its
// radius, while the accuracy ring stays a real ground distance.
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import { MARK, MARK_BOUNDS, POINT_FLAG } from '../src/lib/flagMark.js';
import { DEFAULT_OVERLAY_COLOR, overlayColorWithAlpha } from '../src/lib/overlayColor.js';
import { USER_MARKER_RADIUS, USER_MARKER_INNER_RADIUS } from '../src/lib/draw.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const CARD = { width: 1280, height: 640 };
const SHEET = { width: 1500, height: 1000 };
const OVERLAY = DEFAULT_OVERLAY_COLOR;

// Card pixels per sheet pixel. The window this leaves (948x474 sheet pixels)
// is what the sheet's features are composed inside.
const ZOOM = 1.35;
const FIX = { x: 700, y: 520 };
const ORIGIN = {
  x: FIX.x - CARD.width / ZOOM / 2,
  y: FIX.y - CARD.height / ZOOM / 2,
};

// Metres per sheet pixel: the sheet spans 0.01° of longitude at 46°N, which is
// what makes the accuracy ring a real ground distance rather than decoration.
const METRES_PER_PIXEL = 771 / SHEET.width;
const ACCURACY = 15;

const FLAG_SCALE = 1.8;
const MARKER_SCALE = 2;

const round = (value, digits = 2) => Number(value.toFixed(digits));
const toCard = ({ x, y }) => ({ x: (x - ORIGIN.x) * ZOOM, y: (y - ORIGIN.y) * ZOOM });

const PAPER = '#f6ecd4';
const INK = 'rgba(90, 70, 45, 0.8)';

// A fixed seed keeps the grain and the contour wobble identical on every run,
// so regenerating the card produces a diff only when something really changed.
let seed = 9973;
const random = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

/** A closed wobbling ring, as a polygon in sheet coordinates. */
function contour(cx, cy, radius, phase, squash = 0.82) {
  const points = [];
  for (let i = 0; i < 72; i += 1) {
    const t = (i / 72) * Math.PI * 2;
    const r = radius * (1 + 0.13 * Math.sin(t * 3 + phase) + 0.07 * Math.sin(t * 5 + phase * 2.3));
    points.push(`${round(cx + Math.cos(t) * r)},${round(cy + Math.sin(t) * r * squash)}`);
  }
  return `M${points.join('L')}Z`;
}

function hills() {
  const centres = [
    [1150, 300, 210, 1.7],
    [1290, 660, 190, 4.1],
    [930, 130, 150, 0.6],
    [560, 250, 150, 2.9],
    [420, 830, 170, 5.2],
  ];
  return centres
    .flatMap(([cx, cy, radius, phase], hill) =>
      Array.from({ length: 6 }, (_, k) => contour(cx, cy, (radius * (k + 1)) / 6, phase + k, 0.78)),
    )
    .map((d) => `    <path d="${d}" fill="none" stroke="rgba(150, 120, 80, 0.5)" stroke-width="2"/>`)
    .join('\n');
}

function trees() {
  const clumps = [
    [330, 350, 110, 5],
    [380, 700, 120, 7],
    [980, 620, 150, 8],
    [1080, 400, 120, 5],
  ];
  const out = [];
  for (const [cx, cy, spread, count] of clumps) {
    for (let i = 0; i < count; i += 1) {
      const x = cx + (random() - 0.5) * spread * 2;
      const y = cy + (random() - 0.5) * spread * 1.4;
      const size = 15 + random() * 8;
      out.push(
        `    <path d="M${round(x)},${round(y - size)}L${round(x + size * 0.62)},${round(y + size * 0.5)}L${round(x - size * 0.62)},${round(y + size * 0.5)}Z" fill="rgba(92, 130, 88, 0.85)"/>`,
      );
    }
  }
  return out.join('\n');
}

/** Paper grain: a scatter of faint specks, the same trick the sheet uses. */
function grain() {
  const out = [];
  for (let i = 0; i < 700; i += 1) {
    const x = random() * CARD.width;
    const y = random() * CARD.height;
    out.push(
      `    <rect x="${round(x)}" y="${round(y)}" width="2" height="2" fill="rgba(120, 96, 60, ${round(0.03 + random() * 0.05)})"/>`,
    );
  }
  return out.join('\n');
}

function mapFeatures() {
  return [
    hills(),
    trees(),
    // River, then the lake it feeds.
    `    <path d="M770,-60 C700,220 840,520 700,1060" fill="none" stroke="rgba(120, 178, 200, 0.9)" stroke-width="9"/>`,
    `    <ellipse cx="870" cy="830" rx="200" ry="88" fill="rgba(150, 205, 218, 0.92)" transform="rotate(-8 870 830)"/>`,
    // Road: the wide casing, then its dashed centre line.
    `    <path d="M-60,800 C420,620 900,430 1560,110" fill="none" stroke="rgba(168, 108, 62, 0.95)" stroke-width="13"/>`,
    `    <path d="M-60,800 C420,620 900,430 1560,110" fill="none" stroke="rgba(246, 236, 212, 0.95)" stroke-width="4" stroke-dasharray="15 13"/>`,
    // A farmhouse, the one landmark the eye can land on.
    `    <path d="M${430 - 22},${556} h44 v34 h-44 Z" fill="#e9dcc0" stroke="#7a5a3a" stroke-width="3"/>`,
    `    <path d="M${430 - 30},${556} L430,${532} L${430 + 30},${556} Z" fill="#9c4b3a"/>`,
  ].join('\n');
}

/** A lat/lon graticule, straight because the card's fit is a similarity. */
function graticule() {
  const lines = [];
  for (let x = 160; x < CARD.width; x += 320) {
    lines.push(
      `    <line x1="${x}" y1="0" x2="${x}" y2="${CARD.height}" stroke="${overlayColorWithAlpha(OVERLAY, 0.16)}" stroke-width="1.5"/>`,
    );
  }
  for (let y = 110; y < CARD.height; y += 210) {
    lines.push(
      `    <line x1="0" y1="${y}" x2="${CARD.width}" y2="${y}" stroke="${overlayColorWithAlpha(OVERLAY, 0.16)}" stroke-width="1.5"/>`,
    );
  }
  return lines.join('\n');
}

// The flag numbers are real glyph outlines, not strokes: draw.js sets them in
// `bold sans-serif`, and a stroke font reads as a technical drawing. These are
// the ink outlines of DejaVu Sans Bold — the face a Linux browser resolves
// `bold sans-serif` to — flattened so the card needs no font file at render
// time. Regenerate with fontTools:
//
//   pen = SVGPathPen(glyphSet); glyph.draw(pen); bounds = BoundsPen(glyphSet)
//
// `box` is the glyph's ink bounds in font units (y-up), which is what lets the
// number be sized and centred on its ink rather than on an em box.
const DIGITS = {
  1: {
    d: 'M240 266H580V1231L231 1159V1421L578 1493H944V266H1284V0H240Z',
    box: [231, 0, 1284, 1493],
  },
  2: {
    d: 'M590 283H1247V0H162V283L707 764Q780 830 815 893Q850 956 850 1024Q850 1129 779.5 1193Q709 1257 592 1257Q502 1257 395 1218.5Q288 1180 166 1104V1432Q296 1475 423 1497.5Q550 1520 672 1520Q940 1520 1088.5 1402Q1237 1284 1237 1073Q1237 951 1174 845.5Q1111 740 909 563Z',
    box: [162, 0, 1247, 1520],
  },
};

// draw.js sets the number at 0.4 of the pennant's width; DejaVu's digits are
// 0.729 em tall, so this is the app's own proportion rather than a guess.
const NUMBER_HEIGHT = 0.4 * 0.729;

/** The number inside a flag's pennant, in card pixels. */
function flagNumber(label, box) {
  const glyph = DIGITS[label];
  if (!glyph) throw new Error(`no glyph for flag number ${label}`);
  const [x0, y0, x1, y1] = glyph.box;
  const scale = (box.width * NUMBER_HEIGHT) / (y1 - y0);
  const left = box.left + box.width * POINT_FLAG.labelX - ((x1 - x0) * scale) / 2;
  const top = box.top + box.height * POINT_FLAG.labelY - (box.width * NUMBER_HEIGHT) / 2;
  return `    <g transform="translate(${round(left)} ${round(top)}) scale(${round(scale, 5)} ${round(-scale, 5)}) translate(${-x0} ${-y1})"><path d="${glyph.d}" fill="white"/></g>`;
}

/** One reference-point flag, foot on `at`, drawn the way draw.js draws it. */
function flag(at, label, scale) {
  const k = POINT_FLAG.scale * scale;
  const { pennant, pole } = MARK;
  const y = (markY) => (markY - MARK_BOUNDS.maxY) * k;
  const spanX = pennant.tipX - pennant.left;
  const controlX = (pennant.left + pennant.control.x * spanX) * k;
  const controlTop = y(pennant.top + (pennant.tipY - pennant.top) * pennant.control.y);
  const controlBottom = y(pennant.bottom - (pennant.bottom - pennant.tipY) * pennant.control.y);
  const outline = [
    `M${round(pennant.left * k)},${round(y(pennant.top))}`,
    `Q${round(controlX)},${round(controlTop)} ${round(pennant.tipX * k)},${round(y(pennant.tipY))}`,
    `Q${round(controlX)},${round(controlBottom)} ${round(pennant.left * k)},${round(y(pennant.bottom))}`,
    'Z',
  ].join(' ');
  const mast = `M0,${round(y(pole.base))} L0,${round(y(pole.end))}`;
  const poleWidth = pole.width * k;
  const halo = POINT_FLAG.halo * 2 * scale;

  const box = {
    left: pennant.left * k,
    top: y(pennant.top),
    width: (pennant.tipX - pennant.left) * k,
    height: (pennant.bottom - pennant.top) * k,
  };

  return [
    `  <g transform="translate(${round(at.x)} ${round(at.y)})">`,
    `    <path d="${outline}" fill="none" stroke="white" stroke-width="${round(halo)}"/>`,
    `    <path d="${mast}" fill="none" stroke="white" stroke-width="${round(poleWidth + halo)}" stroke-linecap="round"/>`,
    `    <path d="${outline}" fill="${OVERLAY}"/>`,
    `    <path d="${mast}" fill="none" stroke="${OVERLAY}" stroke-width="${round(poleWidth)}" stroke-linecap="round"/>`,
    flagNumber(label, box),
    '  </g>',
  ].join('\n');
}

function userMarker(at) {
  const ring = (ACCURACY / METRES_PER_PIXEL) * ZOOM;
  return [
    `  <circle cx="${round(at.x)}" cy="${round(at.y)}" r="${round(ring)}" fill="${overlayColorWithAlpha(OVERLAY, 0.15)}" stroke="${overlayColorWithAlpha(OVERLAY, 0.4)}" stroke-width="2"/>`,
    `  <circle cx="${round(at.x)}" cy="${round(at.y)}" r="${USER_MARKER_RADIUS * MARKER_SCALE}" fill="${OVERLAY}" stroke="white" stroke-width="3"/>`,
    `  <circle cx="${round(at.x)}" cy="${round(at.y)}" r="${USER_MARKER_INNER_RADIUS * MARKER_SCALE}" fill="white"/>`,
  ].join('\n');
}

const POINTS = [
  { x: 520, y: 640 },
  { x: 990, y: 380 },
];

const svg = [
  `<svg width="${CARD.width}" height="${CARD.height}" viewBox="0 0 ${CARD.width} ${CARD.height}" xmlns="http://www.w3.org/2000/svg">`,
  `  <rect width="${CARD.width}" height="${CARD.height}" fill="${PAPER}"/>`,
  grain(),
  `  <g transform="translate(${round(-ORIGIN.x * ZOOM)} ${round(-ORIGIN.y * ZOOM)}) scale(${ZOOM})">`,
  mapFeatures(),
  '  </g>',
  graticule(),
  ...POINTS.map((point, index) => flag(toCard(point), String(index + 1), FLAG_SCALE)),
  userMarker(toCard(FIX)),
  '</svg>',
  '',
].join('\n');

const png = new Resvg(svg, { fitTo: { mode: 'width', value: CARD.width } }).render().asPng();
writeFileSync(resolve(root, 'docs/github-social-preview.png'), png);
console.log('wrote', 'docs/github-social-preview.png', `${png.length} bytes`);
