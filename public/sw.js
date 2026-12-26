/* v8 ignore start -- service worker runs in the browser, not in jsdom */

// Substituted at build time by vite.config.js. Neither value is edited by hand:
// APP_VERSION comes from package.json, BUILD_ID from the deployed commit.
const APP_VERSION = '__APP_VERSION__';
const BUILD_ID = '__BUILD_ID__';

// The hashed entry bundle (JS + CSS) that the built index.html loads, injected
// by vite.config.js. Content-hashed, so precaching it is always safe; without
// it the precached HTML would still have to fetch the app from the network.
const BUNDLE_ASSETS = __BUNDLE_ASSETS__;

// Build output that makes a feature work offline but is not needed to boot: the
// PDF reader and its worker, injected by vite.config.js. Kept apart from
// BUNDLE_ASSETS because failing to fetch them must never fail the install — the
// app still opens, and the next navigation retries them (see prewarm()).
const PREWARM_ASSETS = __PREWARM_ASSETS__;

// The app shell is versioned per deployment. Changing this name is what makes
// the browser install a new worker and drop the previous shell: without it,
// index.html would be served from the cache forever (see AGENTS.md).
const SHELL_CACHE = `muaps-shell-${APP_VERSION}-${BUILD_ID}`;

// Deliberately NOT versioned. Vite gives bundled assets content-hashed names,
// so a cached copy can never be stale, and keeping them means a tab left open
// across a deployment can still resolve the hashes it was built against.
const ASSET_CACHE = 'muaps-assets';

// Files handed over by another app through the Web Share Target (see
// `share_target` in public/manifest.json) wait here until the page consumes
// them. Kept out of the activate sweep so a handoff survives a deploy.
const SHARE_TARGET_CACHE = 'muaps-share-target';

// Anything cached under a `muaps-` prefix that is no longer current is cleared
// on activate.
const CURRENT_CACHES = [SHELL_CACHE, ASSET_CACHE, SHARE_TARGET_CACHE];

// Must match the constants in src/lib/shareTarget.js (the worker is a plain
// script outside the bundle graph, so the key shape is duplicated).
const SHARE_TARGET_PATH = '/share-target';
const SHARE_TARGET_PREFIX = '/__share-target/';
const MAX_SHARED_FILES = 10;
const MAX_SHARED_FILE_BYTES = 50 * 1024 * 1024;
const MAX_SHARED_TOTAL_BYTES = 100 * 1024 * 1024;

const OFFLINE_URL = '/index.html';
const SHELL_ASSETS = [
  '/',
  OFFLINE_URL,
  '/manifest.json',
  '/favicon.svg',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-192-maskable.png',
  '/icon-512.png',
  '/icon-512-maskable.png',
];

// Public files keep fixed URLs, so they belong in the versioned shell cache: a
// cached icon in the unversioned ASSET_CACHE would outlive every deploy. The
// build stamps the release onto these URLs (see vite.config.js), but the
// pathname is what decides the cache, so a stale query never pins an old file.
const SHELL_PATHS = new Set([
  '/',
  '/index.html',
  '/manifest.json',
  '/favicon.svg',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-192-maskable.png',
  '/icon-512.png',
  '/icon-512-maskable.png',
]);

// PDF.js runs its parser in a worker, which the browser fetches with
// destination 'worker'; without it here, PDF import would fail offline.
const CACHEABLE_DESTINATIONS = ['script', 'style', 'image', 'font', 'worker'];

// Fetched once per worker lifetime. Every prewarm URL is content-hashed and
// stays byte-identical across releases, so this is one download per device
// rather than one per deploy. The promise resolves even when a fetch fails: a
// failed attempt is forgotten so the next navigation tries again, and the
// install that follows it still succeeds.
let prewarmPromise = null;

function prewarm() {
  if (!PREWARM_ASSETS.length) return Promise.resolve();
  if (prewarmPromise) return prewarmPromise;

  prewarmPromise = (async () => {
    const cache = await caches.open(ASSET_CACHE);
    let complete = true;
    for (const url of PREWARM_ASSETS) {
      if (await cache.match(url)) continue;
      try {
        await cache.add(url);
      } catch {
        complete = false;
      }
    }
    if (!complete) prewarmPromise = null;
  })().catch(() => {
    prewarmPromise = null;
  });

  return prewarmPromise;
}

// Install event - cache essential assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const shell = await caches.open(SHELL_CACHE);
      await shell.addAll(SHELL_ASSETS);

      // The shell HTML alone is not the app: without the hashed JS/CSS it
      // references, the launch would still wait on the network. Cache the entry
      // bundle the build declared. Its URL is content-hashed, so an entry that
      // is already in the shared asset cache is left untouched.
      const assets = await caches.open(ASSET_CACHE);
      await Promise.all(
        BUNDLE_ASSETS.map(async (url) => {
          if (await assets.match(url)) return;
          await assets.add(url);
        })
      );

      // Waiting here is what makes a first offline launch able to import a PDF;
      // prewarm() itself never rejects, so a dropped connection cannot block the
      // install.
      await prewarm();
    })()
  );
  self.skipWaiting();
});

// The asset cache is deliberately unversioned, so a deployment adds a new entry
// bundle and a PDF.js upgrade adds a new reader — and the superseded copies stay
// behind, never to be fetched again. Prune exactly those two shapes. Everything
// else in the cache (the webfonts, the brand mark, the MapLibre chunks) is
// content-hashed and immutable, so it survives every deploy, and refetching it
// is the cost this cache exists to avoid.
const REPLACED_ASSET_PATTERNS = [
  /^\/assets\/index-[^/]+\.(?:js|css)$/,
  /^\/assets\/pdf(?:\.worker\.min)?-[^/]+\.(?:js|mjs)$/,
];

async function pruneStaleBuildOutput() {
  const cache = await caches.open(ASSET_CACHE);
  const keep = new Set([...BUNDLE_ASSETS, ...PREWARM_ASSETS]);
  for (const request of await cache.keys()) {
    const { pathname } = new URL(request.url);
    if (keep.has(pathname)) continue;
    if (!REPLACED_ASSET_PATTERNS.some((pattern) => pattern.test(pathname))) continue;
    await cache.delete(request);
  }
}

// Activate event - clean up old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames
          .filter(
            (name) => name.startsWith('muaps-') && !CURRENT_CACHES.includes(name)
          )
          .map((name) => caches.delete(name))
      );
      await pruneStaleBuildOutput();
    })()
  );
  self.clients.claim();
});

function isCacheable(response) {
  return !!response && response.status === 200 && response.type !== 'error';
}

// Cache-first: the app is offline-first, so a cached response always wins.
async function cacheFirst(request, cacheName, matchOptions = {}) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request, matchOptions);
  if (cached) return cached;

  const response = await fetch(request);
  if (isCacheable(response)) {
    // Caching is best-effort: a failed write must not fail the response.
    await cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}

// A launch must never wait for the network. The shell is answered from the
// precached copy alone: an installed PWA opened on a poor connection would
// otherwise sit on a fetch that hangs or fails before falling back. Any
// same-origin navigation resolves to the shell because routing is hash-based;
// the query is ignored so `?share-target=1` and launcher-added parameters
// still hit the cache. Only a missing shell (evicted storage, a first load
// before install finished) falls through to the network.
async function serveShell(request) {
  const cached =
    (await caches.match(request, { cacheName: SHELL_CACHE, ignoreSearch: true })) ||
    (await caches.match(OFFLINE_URL, { cacheName: SHELL_CACHE }));
  if (cached) return cached;

  return fetch(request);
}

function shareRedirect(status) {
  return Response.redirect(
    new URL(`/?share-target=${status}`, self.location.origin).href,
    303,
  );
}

// A Web Share Target handoff arrives as a multipart POST from another app.
// Stash each file in a cache (the page cannot receive it directly) and redirect
// to the landing page with a marker so MapList can consume the stash.
async function handleShareTarget(request) {
  try {
    const form = await request.formData();
    const files = form
      .getAll('files')
      .filter((entry) => entry instanceof File)
      .slice(0, MAX_SHARED_FILES);

    const cache = await caches.open(SHARE_TARGET_CACHE);
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let stored = 0;
    let storedBytes = 0;

    for (const [index, file] of files.entries()) {
      if (file.size > MAX_SHARED_FILE_BYTES) continue;
      if (storedBytes + file.size > MAX_SHARED_TOTAL_BYTES) continue;

      const key = new URL(
        `${SHARE_TARGET_PREFIX}${encodeURIComponent(id)}/${index}/${encodeURIComponent(file.name || 'file')}`,
        self.location.origin,
      ).href;
      await cache.put(
        new Request(key),
        new Response(file, {
          headers: { 'content-type': file.type || 'application/octet-stream' },
        }),
      );
      stored += 1;
      storedBytes += file.size;
    }

    return shareRedirect(stored > 0 ? '1' : 'empty');
  } catch {
    return shareRedirect('error');
  }
}

// Fetch event - serve from cache, fallback to network
self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Skip cross-origin requests
  if (!request.url.startsWith(self.location.origin)) {
    return;
  }

  // Handle the share handoff before the GET-only gate below.
  if (request.method === 'POST' && new URL(request.url).pathname === SHARE_TARGET_PATH) {
    event.respondWith(handleShareTarget(request));
    return;
  }

  if (request.method !== 'GET') return;

  if (request.mode === 'navigate') {
    event.respondWith(serveShell(request));
    // Best effort, and free once the assets are present: a device whose install
    // prewarm failed gets another chance on the next launch, so the PDF reader
    // reaches offline-capable without the user asking for anything.
    event.waitUntil(prewarm());
    return;
  }

  if (SHELL_PATHS.has(new URL(request.url).pathname)) {
    // Public files keep fixed pathnames and are precached without the release
    // query that the build stamps onto them, so match on the pathname alone.
    event.respondWith(cacheFirst(request, SHELL_CACHE, { ignoreSearch: true }));
    return;
  }

  if (CACHEABLE_DESTINATIONS.includes(request.destination)) {
    event.respondWith(cacheFirst(request, ASSET_CACHE));
  }
});
/* v8 ignore stop */
