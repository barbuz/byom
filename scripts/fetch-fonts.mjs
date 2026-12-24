#!/usr/bin/env node
// Vendors the app's webfonts: downloads the woff2 files Google Fonts would have
// served, writes them to src/assets/fonts/, and regenerates src/styles/fonts.css
// with local @font-face rules. The app then serves its own fonts and makes no
// request to fonts.googleapis.com or fonts.gstatic.com.
//
// Run: npm run fonts

import { mkdir, readdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FONT_DIR = resolve(ROOT, 'src/assets/fonts');
const CSS_OUT = resolve(ROOT, 'src/styles/fonts.css');

// The exact request the app used to make from index.html. Fraunces' SOFT and
// WONK are custom axes: naming them is what makes Google return the wonky
// drawing (WONK 1) rather than the straight two-axis file, and keeping the
// request unchanged keeps the vendored bytes identical to what was served.
const CSS_URL =
  'https://fonts.googleapis.com/css2' +
  '?family=Fraunces:SOFT,WONK,opsz,wght@0..100,0..1,9..144,100..900' +
  '&family=Instrument+Sans:wght@400;500;600' +
  '&family=JetBrains+Mono:wght@400;500' +
  '&display=swap';

// A woff2-capable UA is what makes the CSS2 API answer with woff2 URLs; its
// default response is ttf.
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// All three families are SIL Open Font License 1.1. The licence text has to
// travel with the font software, so it is vendored beside the files.
const FAMILIES = [
  { family: 'Fraunces', slug: 'fraunces', licensePath: 'ofl/fraunces/OFL.txt' },
  { family: 'Instrument Sans', slug: 'instrument-sans', licensePath: 'ofl/instrumentsans/OFL.txt' },
  { family: 'JetBrains Mono', slug: 'jetbrains-mono', licensePath: 'ofl/jetbrainsmono/OFL.txt' },
];

const byFamily = new Map(FAMILIES.map((entry) => [entry.family, entry]));

async function get(url) {
  const response = await fetch(url, { headers: { 'user-agent': UA } });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response;
}

// Google emits one @font-face per subset, each introduced by a /* subset */
// comment. The subset name becomes the file name; the unicode-range stays
// exactly as Google wrote it, so a browser only downloads what a page uses.
function parseFaces(css) {
  const faces = [];
  const pattern = /\/\*\s*([^*]+?)\s*\*\/\s*@font-face\s*\{([^}]*)\}/g;
  for (const [, subset, body] of css.matchAll(pattern)) {
    const family = body.match(/font-family:\s*'([^']+)'/)?.[1];
    const url = body.match(/url\((https:[^)]+\.woff2)\)/)?.[1];
    if (!family || !url) throw new Error(`unparsed @font-face for ${subset}`);
    if (!byFamily.has(family)) throw new Error(`unexpected family ${family}`);
    faces.push({ subset: subset.trim(), family, url, body });
  }
  if (faces.length === 0) throw new Error('the stylesheet carried no @font-face rules');
  return faces;
}

function localFace({ subset, file, body }) {
  const declarations = body
    .split(';')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('src:'))
    .map((line) => `  ${line};`);
  return [
    `/* ${subset} */`,
    '@font-face {',
    ...declarations,
    `  src: url('../assets/fonts/${file}') format('woff2');`,
    '}',
  ].join('\n');
}

async function main() {
  await mkdir(FONT_DIR, { recursive: true });

  const faces = parseFaces(await (await get(CSS_URL)).text());

  // Drop the previous set so a subset Google no longer emits cannot linger.
  for (const name of await readdir(FONT_DIR)) {
    if (name.endsWith('.woff2')) await unlink(resolve(FONT_DIR, name));
  }

  // Google repeats the same file for each requested weight (one @font-face per
  // weight, all pointing at one variable font), so download each URL once.
  const downloaded = new Set();
  const blocks = [];
  for (const face of faces) {
    const { slug } = byFamily.get(face.family);
    const file = `${slug}-${face.subset}.woff2`;
    if (!downloaded.has(file)) {
      const bytes = Buffer.from(await (await get(face.url)).arrayBuffer());
      await writeFile(resolve(FONT_DIR, file), bytes);
      console.log(`  ${file.padEnd(34)} ${String(bytes.length).padStart(7)} bytes`);
      downloaded.add(file);
    }
    blocks.push(localFace({ ...face, file }));
  }

  for (const { slug, licensePath } of FAMILIES) {
    const text = await (await get(`https://raw.githubusercontent.com/google/fonts/main/${licensePath}`)).text();
    await writeFile(resolve(FONT_DIR, `OFL-${slug}.txt`), text);
  }

  const css = `/* Vendored webfonts — GENERATED FILE, DO NOT EDIT.
   Regenerate: npm run fonts (scripts/fetch-fonts.mjs)
   Source: ${CSS_URL}

   Served from the app's own origin, so nothing is requested from
   fonts.googleapis.com or fonts.gstatic.com. The files keep Google's own
   unicode-range blocks, so a browser downloads only the subsets it needs, and
   the licence texts (SIL OFL 1.1) sit beside the files. */

${blocks.join('\n\n')}
`;

  await writeFile(CSS_OUT, css);
  console.log(`Wrote ${blocks.length} faces to src/styles/fonts.css`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
