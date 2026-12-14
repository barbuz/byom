/* v8 ignore start -- service worker runs in the browser, not in jsdom */

// Substituted at build time by vite.config.js. Neither value is edited by hand:
// APP_VERSION comes from package.json, BUILD_ID from the deployed commit.
const APP_VERSION = '__APP_VERSION__';
const BUILD_ID = '__BUILD_ID__';

// The app shell is versioned per deployment. Changing this name is what makes
// the browser install a new worker and drop the previous shell: without it,
// index.html would be served from the cache forever (see TROUBLESHOOTING.md).
const SHELL_CACHE = `byom-shell-${APP_VERSION}-${BUILD_ID}`;

// Deliberately NOT versioned. Vite gives bundled assets content-hashed names,
// so a cached copy can never be stale, and keeping them means a tab left open
// across a deployment can still resolve the hashes it was built against.
const ASSET_CACHE = 'byom-assets';

// Files handed over by another app through the Web Share Target (see
// `share_target` in public/manifest.json) wait here until the page consumes
// them. Kept out of the activate sweep so a handoff survives a deploy.
const SHARE_TARGET_CACHE = 'byom-share-target';

// Anything cached under a `byom-` prefix that is no longer current is cleared
// on activate -- including the legacy un-split `byom-v1` cache.
const CURRENT_CACHES = [SHELL_CACHE, ASSET_CACHE, SHARE_TARGET_CACHE];

// Must match the constants in src/lib/shareTarget.js (the worker is a plain
// script outside the bundle graph, so the key shape is duplicated).
const SHARE_TARGET_PATH = '/byom/share-target';
const SHARE_TARGET_PREFIX = '/byom/__share-target/';
const MAX_SHARED_FILES = 10;
const MAX_SHARED_FILE_BYTES = 50 * 1024 * 1024;
const MAX_SHARED_TOTAL_BYTES = 100 * 1024 * 1024;

const OFFLINE_URL = '/byom/index.html';
const SHELL_ASSETS = [
  '/byom/',
  OFFLINE_URL,
  '/byom/manifest.json',
  '/byom/favicon.svg',
  '/byom/icon-192.png',
  '/byom/icon-512.png',
];

// Public files keep fixed URLs, so they belong in the versioned shell cache: a
// cached icon in the unversioned ASSET_CACHE would outlive every deploy. The
// build stamps the release onto these URLs (see vite.config.js), but the
// pathname is what decides the cache, so a stale query never pins an old file.
const SHELL_PATHS = new Set([
  '/byom/',
  '/byom/index.html',
  '/byom/manifest.json',
  '/byom/favicon.svg',
  '/byom/icon-192.png',
  '/byom/icon-192.svg',
  '/byom/icon-512.png',
  '/byom/icon-512.svg',
]);

// PDF.js runs its parser in a worker, which the browser fetches with
// destination 'worker'; without it here, PDF import would fail offline.
const CACHEABLE_DESTINATIONS = ['script', 'style', 'image', 'font', 'worker'];

// Install event - cache essential assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => {
      return cache.addAll(SHELL_ASSETS);
    })
  );
  self.skipWaiting();
});

// Activate event - clean up old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name.startsWith('byom-') && !CURRENT_CACHES.includes(name))
          .map((name) => caches.delete(name))
      );
    })
  );
  self.clients.claim();
});

function isCacheable(response) {
  return !!response && response.status === 200 && response.type !== 'error';
}

// Cache-first: the app is offline-first, so a cached response always wins.
async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (isCacheable(response)) {
    // Caching is best-effort: a failed write must not fail the response.
    await cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}

async function serveShell(request) {
  try {
    return await cacheFirst(request, SHELL_CACHE);
  } catch (error) {
    // Offline navigation to a path that was never cached: fall back to the
    // precached shell so the client-side router can handle the route.
    const offline = await caches.match(OFFLINE_URL, { cacheName: SHELL_CACHE });
    if (offline) return offline;
    throw error;
  }
}

// A Web Share Target handoff arrives as a multipart POST from another app.
// Stash each file in a cache (the page cannot receive it directly) and redirect
// to the landing page with a marker so MapList can consume the stash.
async function handleShareTarget(request) {
  try {
    const form = await request.formData();
    const files = form
      .getAll('files')
      .filter((entry) => typeof File !== 'undefined' && entry instanceof File)
      .slice(0, MAX_SHARED_FILES);

    const cache = await caches.open(SHARE_TARGET_CACHE);
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let stored = 0;
    let storedBytes = 0;

    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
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

    const status = stored > 0 ? '1' : 'empty';
    return Response.redirect(
      new URL(`/byom/?share-target=${status}`, self.location.origin).href,
      303,
    );
  } catch {
    return Response.redirect(
      new URL('/byom/?share-target=error', self.location.origin).href,
      303,
    );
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
    return;
  }

  if (SHELL_PATHS.has(new URL(request.url).pathname)) {
    event.respondWith(cacheFirst(request, SHELL_CACHE));
    return;
  }

  if (CACHEABLE_DESTINATIONS.includes(request.destination)) {
    event.respondWith(cacheFirst(request, ASSET_CACHE));
  }
});
/* v8 ignore stop */
