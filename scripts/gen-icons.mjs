// Generates the app icon set from src/lib/brand-mark.svg, so the checked-in
// icons cannot drift from the mark. The mark is an illustration — gradients, a
// paper grain and soft shadows — which the hand-rolled rasteriser this script
// used to carry (written for the flat flag) cannot draw, so PNGs go via resvg.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'public');
const mark = readFileSync(resolve(root, 'src/lib/brand-mark.svg'), 'utf8');

// The tile colour is the app's night background, not the paper: on the paper
// the mark had no edge of its own and read as an object floating in an empty
// tile. Ink also keeps the pin's blue as the only saturated thing in the icon.
const TILE = '#0a0e17';

// 0.82 x 1.1: the "crop 1.1" framing, the largest the parchment can be before
// a squircle mask starts cutting it rather than the shadow.
const MASKED = 0.902;

const body = mark
  .slice(mark.indexOf('>', mark.indexOf('<svg')) + 1, mark.lastIndexOf('</svg>'))
  .trim();

const [vx, vy, vw, vh] = mark
  .match(/viewBox="([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)"/)
  .slice(1)
  .map(Number);
const center = [vx + vw / 2, vy + vh / 2];
const side = Math.max(vw, vh);

const round = (value) => Number(value.toFixed(4));

// `scale` is the mark's width as a fraction of the tile. 0.86 is the "fit"
// framing: the whole scroll with its shadow, which is what the unmasked icons
// need (a rounded tile cuts its own corners, so nothing may sit in them).
//
// The masked icons — Android maskable, iOS touch — take the "crop 1.1" framing
// at 0.902 instead, because there the launcher's mask is what cuts and the
// parchment should reach it. Measured on the rendered tile, the parchment's
// furthest pixel sits at 321 x scale from the centre, against 232 for a
// full-tile circle mask and about 262 for a squircle edge: 0.902 fills a
// squircle (the rolls almost touch its sides) and a round-mask launcher clips
// only their tops. The 0.66 it shipped with was framed for the 80% safe circle,
// which no launcher uses as its mask — that is why the Android icon looked small.
function iconSvg(px, { scale, background, radius = 0 }) {
  const rx = radius ? ` rx="${round(side * radius)}"` : '';
  return [
    `<svg width="${px}" height="${px}" viewBox="0 0 ${side} ${side}" xmlns="http://www.w3.org/2000/svg">`,
    ...(background ? [`  <rect width="${side}" height="${side}"${rx} fill="${background}"/>`] : []),
    `  <g transform="translate(${round(side / 2)} ${round(side / 2)}) scale(${round(scale)}) translate(${round(-center[0])} ${round(-center[1])})">`,
    body,
    '  </g>',
    '</svg>',
    '',
  ].join('\n');
}

function png(svg, px) {
  return new Resvg(svg, { fitTo: { mode: 'width', value: px } }).render().asPng();
}

// A rounded tile, so the favicon has an edge on a light tab bar and still reads
// on a dark one; the mark itself never touches the tile.
writeFileSync(resolve(outDir, 'favicon.svg'), iconSvg(64, { scale: 0.86, background: TILE, radius: 0.22 }));
console.log('wrote', 'favicon.svg');

// "any" icons are shown as-is (desktop install, taskbar), so they carry the
// rounded tile and the mark at 0.86. "maskable" icons are cropped to whatever
// shape the launcher uses, so they are full-bleed and the mark is sized to fill
// the mask rather than the safe circle.
for (const size of [192, 512]) {
  for (const [suffix, opts] of [
    ['', { scale: 0.86, background: TILE, radius: 0.22 }],
    ['-maskable', { scale: MASKED, background: TILE }],
  ]) {
    const file = `icon-${size}${suffix}.png`;
    writeFileSync(resolve(outDir, file), png(iconSvg(size, opts), size));
    console.log('wrote', file);
  }
}

// iOS ignores manifest icons for the home screen and falls back to a page
// screenshot, so it needs its own link and asset. It masks the corners itself,
// so the tile is full-bleed and the mark can sit larger than a maskable icon allows.
writeFileSync(resolve(outDir, 'apple-touch-icon.png'), png(iconSvg(180, { scale: MASKED, background: TILE }), 180));
console.log('wrote', 'apple-touch-icon.png');

// The link preview reuses the icon at the size index.html declares.
writeFileSync(resolve(outDir, 'og.png'), png(iconSvg(512, { scale: 0.86, background: TILE, radius: 0.22 }), 512));
console.log('wrote', 'og.png');
