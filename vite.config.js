import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { resolve } from 'path';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'fs';

const pkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8'));

const BASE = '/'; // Served from the root of the custom domain (muaps.app)
const SW_SOURCE = resolve(__dirname, 'public/sw.js');

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The entry JS/CSS the built index.html loads. Derived from BASE so renaming
// the repo cannot silently leave the offline bundle unprecached.
const ENTRY_ASSET_PATTERN = new RegExp(
  `(?:src|href)="(${escapeRegExp(BASE)}assets/[^"?]+)"`,
  'g',
);

// The fixed-URL public files the built index.html links, with or without the
// base prefix (Vite writes the base in, so both forms are matched).
const PUBLIC_ASSET_PATTERN = new RegExp(
  `href="(${escapeRegExp(BASE)}|\\/)?(favicon\\.svg|apple-touch-icon\\.png|manifest\\.json)"`,
  'g',
);

// The webfonts the entry CSS references. They are content-hashed like the rest
// of the bundle, but nothing else would precache them, and the shell's first
// offline launch would then render in the fallback faces.
const FONT_URL_PATTERN = /url\((['"]?)([^)'"]+\.woff2)\1\)/g;

// The CSS splits each family into per-script subsets. A Latin UI paints with
// the `latin` files alone, so precaching the other scripts would ship ~184 kB
// of glyphs most installs never draw; they still arrive through the worker's
// runtime font cache when a map's name needs them. A name that does not match
// is precached, so a future naming change fails safe toward working offline.
const PRECACHED_FONT_SUBSETS = new Set(['latin']);
const FONT_SUBSET_PATTERN = /-(latin-ext|vietnamese|greek|cyrillic|latin)-[^/-]+\.woff2$/;

// Lazy-loaded build output that has to be on the device before the first
// offline use: the PDF reader and its worker, which are otherwise fetched only
// when a PDF is first imported. MapLibre is deliberately absent — the online
// map needs OSM tiles, so its renderer can never do its job offline and would
// be weight for nothing. The names are Vite's, derived from the dynamic import
// specifiers in src/lib/pdf.js; the build fails if they stop matching, because
// an empty prewarm would silently break the offline PDF promise.
const PREWARM_ASSET_PATTERNS = [/^pdf-[^/]+\.js$/, /^pdf\.worker\.min-[^/]+\.mjs$/];

// A new cache name per deployment is what makes the browser install the new
// service worker and drop the previous app shell. The commit SHA is unique by
// construction, so no number is bumped by hand; local builds fall back to a
// timestamp, and each dev server run gets its own id so dev never serves a
// stale shell.
const BUILD_ID = process.env.GITHUB_SHA?.slice(0, 7) ?? Date.now().toString(36);

const renderServiceWorker = (code, bundleAssets = [], prewarmAssets = []) =>
  code
    .replaceAll('__APP_VERSION__', pkg.version)
    .replaceAll('__BUILD_ID__', BUILD_ID)
    .replaceAll('__BUNDLE_ASSETS__', JSON.stringify(bundleAssets))
    .replaceAll('__PREWARM_ASSETS__', JSON.stringify(prewarmAssets));

/**
 * The webfonts the entry CSS references, as the URLs the built page would
 * request. Vite rewrites each @font-face url() to a content-hashed asset, so
 * these are immutable and safe to precache; a data: URI is already inside the
 * CSS and needs no entry of its own.
 */
function collectFontAssets(bundleAssets) {
  const fonts = new Set();
  for (const asset of bundleAssets) {
    if (!asset.endsWith('.css')) continue;
    const file = resolve(__dirname, 'dist', asset.slice(BASE.length));
    if (!existsSync(file)) continue;
    for (const [, , url] of readFileSync(file, 'utf8').matchAll(FONT_URL_PATTERN)) {
      if (url.startsWith('data:')) continue;
      const subset = url.match(FONT_SUBSET_PATTERN)?.[1];
      if (subset && !PRECACHED_FONT_SUBSETS.has(subset)) continue;
      fonts.add(url.startsWith(BASE) ? url : `${BASE}${url}`);
    }
  }
  return [...fonts];
}

/**
 * The lazy chunks the service worker fetches for offline use right after
 * install, as the URLs the built page would request.
 */
function collectPrewarmAssets(plugin) {
  const dir = resolve(__dirname, 'dist', 'assets');
  const files = existsSync(dir) ? readdirSync(dir) : [];
  return PREWARM_ASSET_PATTERNS.map((pattern) => {
    const file = files.find((name) => pattern.test(name));
    if (!file) {
      plugin.error(
        `vite.config.js: no dist/assets file matches ${pattern}; the offline PDF prewarm would ship nothing`,
      );
    }
    return `${BASE}assets/${file}`;
  });
}

/**
 * Vite copies public/ verbatim, so the placeholders in public/sw.js survive
 * the build untouched. Substitute them here: sw.js sits outside the bundle
 * graph, and rewriting its bytes is also what signals the update.
 */
function serviceWorkerVersioning() {
  let isBuild = false;

  return {
    name: 'muaps:service-worker-versioning',

    configResolved(config) {
      isBuild = config.command === 'build';
    },

    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const [path] = (req.url ?? '').split('?');
        if (path !== `${BASE}sw.js`) return next();

        res.setHeader('Content-Type', 'text/javascript');
        res.setHeader('Cache-Control', 'no-cache');
        res.end(renderServiceWorker(readFileSync(SW_SOURCE, 'utf8')));
      });
    },

    closeBundle() {
      // vite build --watch and closing a dev server both end up here.
      if (!isBuild) return;

      const output = resolve(__dirname, 'dist/sw.js');
      if (!existsSync(output)) {
        this.warn(`sw.js not found at ${output}; version placeholders left as-is`);
        return;
      }

      // Precaching the shell is not enough for an offline launch: the HTML
      // still has to fetch the hashed JS/CSS. Take exactly the entry bundle the
      // built index.html loads, so the worker can cache it at install time.
      const indexPath = resolve(__dirname, 'dist/index.html');
      const html = existsSync(indexPath) ? readFileSync(indexPath, 'utf8') : '';
      const entryAssets = [
        ...new Set([...html.matchAll(ENTRY_ASSET_PATTERN)].map((match) => match[1])),
      ];
      const bundleAssets = [...new Set([...entryAssets, ...collectFontAssets(entryAssets)])];
      const prewarmAssets = collectPrewarmAssets(this);

      writeFileSync(
        output,
        renderServiceWorker(readFileSync(output, 'utf8'), bundleAssets, prewarmAssets),
      );
    },
  };
}

const VERSION_QUERY = `v=${pkg.version}`;

const withVersion = (url) => `${url}${url.includes('?') ? '&' : '?'}${VERSION_QUERY}`;

/**
 * The icon, the favicon and the manifest keep fixed URLs, and browsers cache
 * them hard — an installed PWA can keep an old home-screen icon for days after
 * a deploy. Stamping the release onto those URLs makes every release a URL the
 * browser has never seen, so the icon is fetched again.
 */
function publicAssetVersioning() {
  let isBuild = false;

  return {
    name: 'muaps:public-asset-versioning',
    enforce: 'post',

    configResolved(config) {
      isBuild = config.command === 'build';
    },

    transformIndexHtml(html) {
      return html.replace(
        PUBLIC_ASSET_PATTERN,
        (_match, prefix = '', file) => `href="${withVersion(`${prefix}${file}`)}"`,
      );
    },

    closeBundle() {
      // public/ is copied verbatim after the bundle is written, so the manifest
      // is patched on disk here rather than through generateBundle.
      if (!isBuild) return;

      const output = resolve(__dirname, 'dist/manifest.json');
      if (!existsSync(output)) {
        this.warn(`manifest.json not found at ${output}; icon URLs left unversioned`);
        return;
      }
      const manifest = JSON.parse(readFileSync(output, 'utf8'));
      manifest.icons = manifest.icons.map((icon) => ({ ...icon, src: withVersion(icon.src) }));
      writeFileSync(output, `${JSON.stringify(manifest, null, 2)}\n`);
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [svelte(), serviceWorkerVersioning(), publicAssetVersioning()],
  define: {
    // Single source of truth for the release id shown in the UI.
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  base: BASE,
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
  },
  publicDir: 'public',
  server: {
    https: {
      key: resolve(__dirname, 'localhost-key.pem'),
      cert: resolve(__dirname, 'localhost-cert.pem')
    },
    host: true,  // Allow external access (useful for mobile testing)
  },
});
