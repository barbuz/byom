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
const BUNDLE_ASSETS = ['/muaps/assets/index-abc123.js', '/muaps/assets/index-abc123.css'];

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
}

function createWorker({ bundleAssets = BUNDLE_ASSETS, failFor = [] } = {}) {
  const fetchCalls = [];
  const cacheStorage = new Map();

  const fakeFetch = async (request) => {
    const url = typeof request === 'string' ? request : request.url;
    fetchCalls.push(url);
    if (failFor.some((path) => url.endsWith(path))) throw new Error(`fetch failed: ${url}`);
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
    location: new URL(`${ORIGIN}/muaps/sw.js`),
    addEventListener: (type, handler) => {
      listeners[type] = handler;
    },
    skipWaiting: () => {},
    clients: { claim: () => {} },
  };

  const source = readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8')
    .replaceAll('__APP_VERSION__', '1.2.3')
    .replaceAll('__BUILD_ID__', 'abc1234')
    .replaceAll('__BUNDLE_ASSETS__', JSON.stringify(bundleAssets));

  new Function('self', 'caches', 'fetch', 'Response', 'Request', 'URL', 'File', source)(
    self,
    caches,
    fakeFetch,
    Response,
    Request,
    URL,
    File,
  );

  const dispatch = (type, request) => {
    let result;
    listeners[type]({
      request,
      respondWith: (promise) => {
        result = promise;
      },
      waitUntil: (promise) => {
        result = promise;
      },
    });
    return result;
  };

  return { caches, fetchCalls, cacheStorage, dispatch };
}

const request = (path, { mode = 'navigate', method = 'GET', destination = '' } = {}) => ({
  url: new URL(path, ORIGIN).href,
  mode,
  method,
  destination,
});

async function install(worker) {
  await worker.dispatch('install', request('/muaps/sw.js', { mode: 'same-origin' }));
  worker.fetchCalls.length = 0;
}

describe('service worker', () => {
  it('precaches the shell and the injected entry bundle at install', async () => {
    const worker = createWorker();
    await worker.dispatch('install', request('/muaps/sw.js', { mode: 'same-origin' }));

    const shell = await (await worker.caches.open(SHELL_CACHE)).match('/muaps/');
    expect(await shell.text()).toBe(`${ORIGIN}/muaps/`);

    const assets = await worker.caches.open(ASSET_CACHE);
    expect(await (await assets.match(BUNDLE_ASSETS[0])).text()).toBe(`${ORIGIN}${BUNDLE_ASSETS[0]}`);
    expect(worker.fetchCalls).toEqual(expect.arrayContaining(BUNDLE_ASSETS.map((url) => `${ORIGIN}${url}`)));
  });

  it('leaves a content-hashed bundle entry already in the asset cache alone', async () => {
    const worker = createWorker();
    await (await worker.caches.open(ASSET_CACHE)).put(BUNDLE_ASSETS[0], new Response('cached'));

    await worker.dispatch('install', request('/muaps/sw.js', { mode: 'same-origin' }));

    expect(worker.fetchCalls).not.toContain(`${ORIGIN}${BUNDLE_ASSETS[0]}`);
    expect(worker.fetchCalls).toContain(`${ORIGIN}${BUNDLE_ASSETS[1]}`);
  });

  it('answers a launch from the precached shell without touching the network', async () => {
    const worker = createWorker();
    await install(worker);

    const response = await worker.dispatch('fetch', request('/muaps/'));

    expect(await response.text()).toBe(`${ORIGIN}/muaps/`);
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

    const response = await worker.dispatch('fetch', request('/muaps/?share-target=1'));

    expect(await response.text()).toBe(`${ORIGIN}/muaps/`);
    expect(worker.fetchCalls).toEqual([]);
  });

  it('falls back to the shell for any other same-origin navigation', async () => {
    const worker = createWorker();
    await install(worker);

    const response = await worker.dispatch('fetch', request('/muaps/some/deep/path'));

    expect(await response.text()).toBe(`${ORIGIN}/muaps/index.html`);
    expect(worker.fetchCalls).toEqual([]);
  });

  it('precaches the intro page and serves it offline, not the app shell', async () => {
    const worker = createWorker();
    await worker.dispatch('install', request('/muaps/sw.js', { mode: 'same-origin' }));

    expect(worker.fetchCalls).toContain(`${ORIGIN}/muaps/intro/`);

    worker.fetchCalls.length = 0;
    const response = await worker.dispatch('fetch', request('/muaps/intro/'));

    expect(await response.text()).toBe(`${ORIGIN}/muaps/intro/`);
    expect(worker.fetchCalls).toEqual([]);
  });

  it('sends an uncached intro page to the network rather than the shell', async () => {
    const worker = createWorker();
    await install(worker);

    // The shortest form of the URL is not the precached key: it must redirect,
    // so handing it the shell would show the app instead of the page.
    const response = await worker.dispatch('fetch', request('/muaps/intro'));

    expect(await response.text()).toBe(`${ORIGIN}/muaps/intro`);
    expect(worker.fetchCalls).toEqual([`${ORIGIN}/muaps/intro`]);
  });

  it('still installs when the intro page cannot be fetched', async () => {
    const worker = createWorker({ failFor: ['/muaps/intro/'] });
    await worker.dispatch('install', request('/muaps/sw.js', { mode: 'same-origin' }));

    const shell = await (await worker.caches.open(SHELL_CACHE)).match('/muaps/');
    expect(await shell.text()).toBe(`${ORIGIN}/muaps/`);
  });

  it('serves release-versioned public files from the shell cache', async () => {
    const worker = createWorker();
    await install(worker);

    const response = await worker.dispatch(
      'fetch',
      request('/muaps/manifest.json?v=1.2.3', { mode: 'cors', destination: 'manifest' }),
    );

    expect(await response.text()).toBe(`${ORIGIN}/muaps/manifest.json`);
    expect(worker.fetchCalls).toEqual([]);
  });

  it('goes to the network when no shell has been precached', async () => {
    const worker = createWorker();

    const response = await worker.dispatch('fetch', request('/muaps/'));

    expect(await response.text()).toBe(`${ORIGIN}/muaps/`);
    expect(worker.fetchCalls).toEqual([`${ORIGIN}/muaps/`]);
  });

  it('leaves cross-origin and non-GET requests to the browser', async () => {
    const worker = createWorker();
    await install(worker);

    expect(worker.dispatch('fetch', request('https://fonts.test/font.css'))).toBeUndefined();
    expect(worker.dispatch('fetch', request('/muaps/', { method: 'POST' }))).toBeUndefined();
  });

  it('purges stale muaps caches and the former byom caches on activate', async () => {
    const worker = createWorker();
    await worker.caches.open('muaps-shell-0.0.1-old');
    await worker.caches.open(ASSET_CACHE);
    await worker.caches.open('muaps-share-target');
    await worker.caches.open('byom-shell-0.0.1-old');
    await worker.caches.open('byom-assets');
    await worker.caches.open('byom-share-target');

    await worker.dispatch('activate', request('/muaps/sw.js', { mode: 'same-origin' }));

    expect(worker.cacheStorage.has('muaps-shell-0.0.1-old')).toBe(false);
    expect(worker.cacheStorage.has(ASSET_CACHE)).toBe(true);
    expect(worker.cacheStorage.has('muaps-share-target')).toBe(true);
    expect(worker.cacheStorage.has('byom-shell-0.0.1-old')).toBe(false);
    expect(worker.cacheStorage.has('byom-assets')).toBe(false);
    expect(worker.cacheStorage.has('byom-share-target')).toBe(false);
  });
});
