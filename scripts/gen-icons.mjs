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

const PAPER = '#faf8f3';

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

// `scale` is the mark's width as a fraction of the tile: 1 fills it, 0.66 keeps
// the mark inside the maskable safe circle, whose diameter is 0.8 of the tile.
function iconSvg(px, { scale, background }) {
  return [
    `<svg width="${px}" height="${px}" viewBox="0 0 ${side} ${side}" xmlns="http://www.w3.org/2000/svg">`,
    ...(background ? [`  <rect width="${side}" height="${side}" fill="${background}"/>`] : []),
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

writeFileSync(resolve(outDir, 'favicon.svg'), iconSvg(64, { scale: 1.1, background: null }));
console.log('wrote', 'favicon.svg');

// "any" icons are shown as-is (desktop install, taskbar), so the mark can fill
// them; "maskable" icons may be cropped to a circle, so they carry the padding.
for (const size of [192, 512]) {
  for (const [suffix, scale] of [['', 0.88], ['-maskable', 0.66]]) {
    const file = `icon-${size}${suffix}.png`;
    writeFileSync(resolve(outDir, file), png(iconSvg(size, { scale, background: PAPER }), size));
    console.log('wrote', file);
  }
}

// iOS ignores manifest icons for the home screen and falls back to a page
// screenshot, so it needs its own link and asset. It masks the corners itself,
// so the mark can sit larger than a maskable icon allows.
writeFileSync(resolve(outDir, 'apple-touch-icon.png'), png(iconSvg(180, { scale: 0.8, background: PAPER }), 180));
console.log('wrote', 'apple-touch-icon.png');

// The link preview reuses the icon at the size index.html declares.
writeFileSync(resolve(outDir, 'og.png'), png(iconSvg(512, { scale: 0.82, background: PAPER }), 512));
console.log('wrote', 'og.png');
