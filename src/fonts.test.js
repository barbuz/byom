// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// The fonts are vendored so the app never asks Google for them. These tests
// pin the two halves of that: index.html makes no third-party font request, and
// the generated stylesheet only points at files that are actually committed.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FONT_DIR = resolve(ROOT, 'src/assets/fonts');
const css = readFileSync(resolve(ROOT, 'src/styles/fonts.css'), 'utf8');
const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map(([, body]) => body);

describe('vendored fonts', () => {
  it('index.html does not request fonts from Google', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    expect(html).not.toMatch(/fonts\.googleapis\.com/);
    expect(html).not.toMatch(/fonts\.gstatic\.com/);
    expect(html).not.toMatch(/<link[^>]+rel="preconnect"/);
  });

  it('declares the three families the app uses', () => {
    const families = new Set(
      faces.map((body) => body.match(/font-family:\s*'([^']+)'/)?.[1]),
    );
    expect([...families].sort()).toEqual(['Fraunces', 'Instrument Sans', 'JetBrains Mono']);
  });

  it('points every @font-face at a committed local file', () => {
    const urls = faces.map((body) => body.match(/src:\s*url\('([^']+)'\)/)?.[1]);
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      expect(url).toMatch(/^\.\.\/assets\/fonts\/[\w-]+\.woff2$/);
      const file = resolve(ROOT, 'src/styles', url);
      expect(existsSync(file)).toBe(true);
      // wOF2, the woff2 signature.
      expect(readFileSync(file).subarray(0, 4).toString('latin1')).toBe('wOF2');
    }
  });

  it('leaves no downloaded font unreferenced', () => {
    const referenced = new Set(
      faces.map((body) => body.match(/url\('\.\.\/assets\/fonts\/([^']+)'\)/)?.[1]),
    );
    const vendored = readdirSync(FONT_DIR).filter((name) => name.endsWith('.woff2'));
    expect(vendored.sort()).toEqual([...referenced].sort());
  });

  it('keeps the licence texts beside the files', () => {
    for (const slug of ['fraunces', 'instrument-sans', 'jetbrains-mono']) {
      const text = readFileSync(resolve(FONT_DIR, `OFL-${slug}.txt`), 'utf8');
      expect(text).toContain('SIL OPEN FONT LICENSE');
    }
  });

  it('swaps in each face and scopes it by unicode-range', () => {
    for (const body of faces) {
      expect(body).toContain('font-display: swap');
      expect(body).toMatch(/unicode-range:/);
    }
  });

  it('keeps Fraunces a variable face so the display weight works', () => {
    const fraunces = faces.filter((body) => body.includes("'Fraunces'"));
    expect(fraunces.length).toBeGreaterThan(0);
    for (const body of fraunces) {
      // A single-weight descriptor would pin --font-display-weight (560) to
      // that instance instead of the wght axis.
      expect(body).toMatch(/font-weight:\s*100 900;/);
    }
    // The custom axes are baked into the file; overriding them here would undo
    // the wonk substitution Google applies when they are named.
    expect(css).not.toMatch(/font-variation-settings/);
  });
});
