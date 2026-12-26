// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// public/sw.js is a plain worker script (not bundled), so it is evaluated here
// in a fake ServiceWorkerGlobalScope with a fake Cache API. That is enough to
// pin the routing decisions: which requests are answered from the precached
// shell and which may touch the network.
const ORIGIN = 'https://muaps.test';
const SHELL_CACHE = 'muaps-shell-1.2.3-abc1234';
const ASSET_CACHE = 'muaps-assets';
const BUNDLE_ASSETS = ['/assets/index-abc123.js', '/assets/index-abc123.css'];
const PREWARM_ASSETS = ['/assets/pdf-def456.js', '/assets/pdf.worker.min-def456.mjs'];

class FakeCache {
  constructor(fetchImpl) {
    this.fetch = fetchImpl;
    this.entries = new Map();
  }

  static key(request, ignoreSearch = false) {
    const url = new URL(typeof request === 'string' ? request : request.url, ORIGIN);
    if (ignoreSearch) url.search = '';
    return url.href;
  }

  async match(request, options = {}) {
    const hit = this.entries.get(FakeCache.key(request, options.ignoreSearch));
    return hit ? hit.clone() : undefined;
  }

  async put(request, response) {
    this.entries.set(FakeCache.key(request), response);
  }

  async add(url) {
    const response = await this.fetch(new Request(new URL(url, ORIGIN)));
    if (!response.ok) throw new Error(`add failed: ${url}`);
    this.entries.set(FakeCache.key(url), response);
  }

  async addAll(urls) {
    for (const url of urls) await this.add(url);
  }

  async keys() {
    return [...this.entries.keys()].map((href) => new Request(href));
  }

  async delete(request) {
    return this.entries.delete(FakeCache.key(request));
  }
}

function createWorker({
  bundleAssets = BUNDLE_ASSETS,
  prewarmAssets = [],
  shouldFail = () => false,
} = {}) {
  const fetchCalls = [];
  const cacheStorage = new Map();

  const fakeFetch = async (request) => {
    const url = typeof request === 'string' ? request : request.url;
    fetchCalls.push(url);
    if (shouldFail(url)) return new Response('', { status: 503 });
    return new Response(url, { status: 200 });
  };

  const caches = {
    async open(name) {
      if (!cacheStorage.has(name)) cacheStorage.set(name, new FakeCache(fakeFetch));
      return cacheStorage.get(name);
    },
    async keys() {
      return [...cacheStorage.keys()];
    },
    async delete(name) {
      return cacheStorage.delete(name);
    },
    async match(request, options = {}) {
      if (options.cacheName) return caches.open(options.cacheName).then((c) => c.match(request, options));
      for (const cache of cacheStorage.values()) {
        const hit = await cache.match(request, options);
        if (hit) return hit;
      }
    },
  };

  const listeners = {};
  const self = {
    location: new URL(`${ORIGIN}/sw.js`),
    addEventListener: (type, handler) => {
      listeners[type] = handler;
    },
    skipWaiting: () => {},
    clients: { claim: () => {} },
  };

  const source = readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8')
    .replaceAll('__APP_VERSION__', '1.2.3')
    .replaceAll('__BUILD_ID__', 'abc1234')
    .replaceAll('__BUNDLE_ASSETS__', JSON.stringify(bundleAssets))
    .replaceAll('__PREWARM_ASSETS__', JSON.stringify(prewarmAssets));

  new Function('self', 'caches', 'fetch', 'Response', 'Request', 'URL', 'File', source)(
    self,
    caches,
    fakeFetch,
    Response,
    Request,
    URL,
    File,
  );

  // A fetch event carries two promises: the response the browser shows and the
  // waitUntil work that outlives it. dispatch() returns the former when there is
  // one and remembers the latter for the tests that assert on background work.
  let background;
  const dispatch = (type, request) => {
    let response;
    background = undefined;
    listeners[type]({
      request,
      respondWith: (promise) => {
        response = promise;
      },
      waitUntil: (promise) => {
        background = promise;
      },
    });
    return response ?? background;
  };

  return { caches, fetchCalls, cacheStorage, dispatch, background: () => background };
}

const request = (path, { mode = 'navigate', method = 'GET', destination = '' } = {}) => ({
  url: new URL(path, ORIGIN).href,
  mode,
  method,
  destination,
});

async function install(worker) {
  await worker.dispatch('install', request('/sw.js', { mode: 'same-origin' }));
  worker.fetchCalls.length = 0;
}

describe('service worker', () => {
  it('precaches the shell and the injected entry bundle at install', async () => {
    const worker = createWorker();
    await worker.dispatch('install', request('/sw.js', { mode: 'same-origin' }));

    const shell = await (await worker.caches.open(SHELL_CACHE)).match('/');
    expect(await shell.text()).toBe(`${ORIGIN}/`);

    const assets = await worker.caches.open(ASSET_CACHE);
    expect(await (await assets.match(BUNDLE_ASSETS[0])).text()).toBe(`${ORIGIN}${BUNDLE_ASSETS[0]}`);
    expect(worker.fetchCalls).toEqual(expect.arrayContaining(BUNDLE_ASSETS.map((url) => `${ORIGIN}${url}`)));
  });

  it('leaves a content-hashed bundle entry already in the asset cache alone', async () => {
    const worker = createWorker();
    await (await worker.caches.open(ASSET_CACHE)).put(BUNDLE_ASSETS[0], new Response('cached'));

    await worker.dispatch('install', request('/sw.js', { mode: 'same-origin' }));

    expect(worker.fetchCalls).not.toContain(`${ORIGIN}${BUNDLE_ASSETS[0]}`);
    expect(worker.fetchCalls).toContain(`${ORIGIN}${BUNDLE_ASSETS[1]}`);
  });

  it('precaches the PDF reader so a first offline import can work', async () => {
    const worker = createWorker({ prewarmAssets: PREWARM_ASSETS });
    await worker.dispatch('install', request('/sw.js', { mode: 'same-origin' }));

    const assets = await worker.caches.open(ASSET_CACHE);
    for (const url of PREWARM_ASSETS) {
      expect(await (await assets.match(url)).text()).toBe(`${ORIGIN}${url}`);
    }
  });

  it('still installs when the prewarm cannot be fetched', async () => {
    const worker = createWorker({
      prewarmAssets: PREWARM_ASSETS,
      shouldFail: (url) => url.includes('/pdf'),
    });

    await expect(
      worker.dispatch('install', request('/sw.js', { mode: 'same-origin' })),
    ).resolves.toBeUndefined();

    const shell = await (await worker.caches.open(SHELL_CACHE)).match('/');
    expect(await shell.text()).toBe(`${ORIGIN}/`);
    expect(await (await worker.caches.open(ASSET_CACHE)).match(PREWARM_ASSETS[0])).toBeUndefined();
  });

  it('retries a failed prewarm on the next launch', async () => {
    let offline = true;
    const worker = createWorker({
      prewarmAssets: PREWARM_ASSETS,
      shouldFail: (url) => offline && url.includes('/pdf'),
    });
    await worker.dispatch('install', request('/sw.js', { mode: 'same-origin' }));
    expect(await (await worker.caches.open(ASSET_CACHE)).match(PREWARM_ASSETS[0])).toBeUndefined();

    offline = false;
    await worker.dispatch('fetch', request('/'));
    await worker.background();

    const assets = await worker.caches.open(ASSET_CACHE);
    for (const url of PREWARM_ASSETS) {
      expect(await assets.match(url)).toBeDefined();
    }
  });

  it('does not pay for the prewarm twice once the chunks are cached', async () => {
    const worker = createWorker({ prewarmAssets: PREWARM_ASSETS });
    await install(worker);

    await worker.dispatch('fetch', request('/'));
    await worker.background();

    expect(worker.fetchCalls).toEqual([]);
  });

  it('answers a launch from the precached shell without touching the network', async () => {
    const worker = createWorker();
    await install(worker);

    const response = await worker.dispatch('fetch', request('/'));

    expect(await response.text()).toBe(`${ORIGIN}/`);
    expect(worker.fetchCalls).toEqual([]);
  });

  it('serves the precached entry bundle without touching the network', async () => {
    const worker = createWorker();
    await install(worker);

    const response = await worker.dispatch(
      'fetch',
      request(BUNDLE_ASSETS[0], { mode: 'cors', destination: 'script' }),
    );

    expect(await response.text()).toBe(`${ORIGIN}${BUNDLE_ASSETS[0]}`);
    expect(worker.fetchCalls).toEqual([]);
  });

  it('ignores the query string so a share-target launch stays offline', async () => {
    const worker = createWorker();
    await install(worker);

    const response = await worker.dispatch('fetch', request('/?share-target=1'));

    expect(await response.text()).toBe(`${ORIGIN}/`);
    expect(worker.fetchCalls).toEqual([]);
  });

  it('falls back to the shell for any other same-origin navigation', async () => {
    const worker = createWorker();
    await install(worker);

    const response = await worker.dispatch('fetch', request('/some/deep/path'));

    expect(await response.text()).toBe(`${ORIGIN}/index.html`);
    expect(worker.fetchCalls).toEqual([]);
  });

  it('serves release-versioned public files from the shell cache', async () => {
    const worker = createWorker();
    await install(worker);

    const response = await worker.dispatch(
      'fetch',
      request('/manifest.json?v=1.2.3', { mode: 'cors', destination: 'manifest' }),
    );

    expect(await response.text()).toBe(`${ORIGIN}/manifest.json`);
    expect(worker.fetchCalls).toEqual([]);
  });

  it('goes to the network when no shell has been precached', async () => {
    const worker = createWorker();

    const response = await worker.dispatch('fetch', request('/'));

    expect(await response.text()).toBe(`${ORIGIN}/`);
    expect(worker.fetchCalls).toEqual([`${ORIGIN}/`]);
  });

  it('leaves cross-origin and non-GET requests to the browser', async () => {
    const worker = createWorker();
    await install(worker);

    expect(worker.dispatch('fetch', request('https://fonts.test/font.css'))).toBeUndefined();
    expect(worker.dispatch('fetch', request('/', { method: 'POST' }))).toBeUndefined();
  });

  it('purges stale muaps caches on activate and leaves other caches alone', async () => {
    const worker = createWorker();
    await worker.caches.open('muaps-shell-0.0.1-old');
    await worker.caches.open(ASSET_CACHE);
    await worker.caches.open('muaps-share-target');
    await worker.caches.open('other-app-assets');

    await worker.dispatch('activate', request('/sw.js', { mode: 'same-origin' }));

    expect(worker.cacheStorage.has('muaps-shell-0.0.1-old')).toBe(false);
    expect(worker.cacheStorage.has(ASSET_CACHE)).toBe(true);
    expect(worker.cacheStorage.has('muaps-share-target')).toBe(true);
    expect(worker.cacheStorage.has('other-app-assets')).toBe(true);
  });

  it('drops replaced build output on activate and keeps the stable assets', async () => {
    const worker = createWorker({ prewarmAssets: PREWARM_ASSETS });
    const assets = await worker.caches.open(ASSET_CACHE);
    const stale = [
      '/assets/index-old111.js',
      '/assets/index-old111.css',
      '/assets/pdf-old111.js',
      '/assets/pdf.worker.min-old111.mjs',
    ];
    const kept = [
      ...BUNDLE_ASSETS,
      ...PREWARM_ASSETS,
      '/assets/maplibre-gl-abc123.js',
      '/assets/fraunces-latin-CFFu7zhK.woff2',
      '/assets/brand-mark-CjSnmSeK.svg',
    ];
    for (const url of [...stale, ...kept]) await assets.put(url, new Response('cached'));

    await worker.dispatch('activate', request('/sw.js', { mode: 'same-origin' }));

    for (const url of stale) expect(await assets.match(url)).toBeUndefined();
    for (const url of kept) expect(await assets.match(url)).toBeDefined();
  });
});
