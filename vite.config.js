import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { resolve } from 'path';
import { existsSync, readFileSync, writeFileSync } from 'fs';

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

// A new cache name per deployment is what makes the browser install the new
// service worker and drop the previous app shell. The commit SHA is unique by
// construction, so no number is bumped by hand; local builds fall back to a
// timestamp, and each dev server run gets its own id so dev never serves a
// stale shell.
const BUILD_ID = process.env.GITHUB_SHA?.slice(0, 7) ?? Date.now().toString(36);

const renderServiceWorker = (code, bundleAssets = []) =>
  code
    .replaceAll('__APP_VERSION__', pkg.version)
    .replaceAll('__BUILD_ID__', BUILD_ID)
    .replaceAll('__BUNDLE_ASSETS__', JSON.stringify(bundleAssets));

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
      fonts.add(url.startsWith(BASE) ? url : `${BASE}${url}`);
    }
  }
  return [...fonts];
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

      writeFileSync(output, renderServiceWorker(readFileSync(output, 'utf8'), bundleAssets));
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
