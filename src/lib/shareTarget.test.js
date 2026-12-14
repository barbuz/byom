import { describe, it, expect, afterEach } from 'vitest';
import {
  SHARE_TARGET_CACHE,
  consumeSharedFiles,
  parseShareTargetKey,
  shareTargetKey,
  clearShareTargetParam,
} from './shareTarget.js';

function fakeCache() {
  const store = new Map();
  return {
    store,
    async put(key, value) {
      store.set(key.url ?? String(key), value);
    },
    async match(key) {
      return store.get(key.url ?? String(key));
    },
    async delete(key) {
      return store.delete(key.url ?? String(key));
    },
    async keys() {
      return [...store.keys()].map((url) => ({ url }));
    },
  };
}

function installCache(cache) {
  globalThis.caches = {
    open: async (name) => {
      expect(name).toBe(SHARE_TARGET_CACHE);
      return cache;
    },
  };
}

function stash(cache, id, index, name, type = 'application/x-byom') {
  const url = `https://example.test${shareTargetKey(id, index, name)}`;
  cache.store.set(url, { blob: async () => new Blob(['zip'], { type }) });
  return url;
}

afterEach(() => {
  delete globalThis.caches;
  window.history.replaceState({}, '', '/');
});

describe('parseShareTargetKey', () => {
  it('round-trips a key', () => {
    const key = shareTargetKey('123-abc', 2, 'my map.byom');
    expect(parseShareTargetKey(`https://example.test${key}`)).toEqual({
      id: '123-abc',
      index: 2,
      name: 'my map.byom',
    });
  });

  it('rejects unrelated keys', () => {
    expect(parseShareTargetKey('https://example.test/other')).toBeNull();
    expect(parseShareTargetKey('https://example.test/byom/__share-target/a/b')).toBeNull();
    expect(parseShareTargetKey('https://example.test/byom/__share-target/a/nope/c')).toBeNull();
  });
});

describe('consumeSharedFiles', () => {
  it('returns the stashed files in order and deletes them', async () => {
    const cache = fakeCache();
    installCache(cache);
    const id = `${Date.now()}-abc`;
    stash(cache, id, 1, 'second.byom');
    stash(cache, id, 0, 'first.byom');

    const { status, files } = await consumeSharedFiles({ search: '?share-target=1' });

    expect(status).toBe('1');
    expect(files.map((file) => file.name)).toEqual(['first.byom', 'second.byom']);
    expect(files[0].type).toBe('application/x-byom');
    expect(cache.store.size).toBe(0);
  });

  it('does nothing without a share marker', async () => {
    const cache = fakeCache();
    installCache(cache);
    stash(cache, `${Date.now()}-fresh`, 0, 'fresh.byom');

    const { status, files } = await consumeSharedFiles({ search: '' });

    expect(status).toBeNull();
    expect(files).toEqual([]);
    expect(cache.store.size).toBe(1);
  });

  it('sweeps stale leftovers on a normal page load', async () => {
    const cache = fakeCache();
    installCache(cache);
    stash(cache, `${Date.now()}-fresh`, 0, 'fresh.byom');
    stash(cache, `${Date.now() - 2 * 60 * 60 * 1000}-stale`, 0, 'stale.byom');

    await consumeSharedFiles({ search: '' });

    expect([...cache.store.keys()]).toHaveLength(1);
    expect([...cache.store.keys()][0]).toContain('fresh.byom');
  });

  it('returns no files when the Cache API is unavailable', async () => {
    delete globalThis.caches;
    const { status, files } = await consumeSharedFiles({ search: '?share-target=1' });
    expect(status).toBe('1');
    expect(files).toEqual([]);
  });

  it('skips an entry that cannot be read', async () => {
    const cache = fakeCache();
    installCache(cache);
    const id = `${Date.now()}-x`;
    stash(cache, id, 0, 'ok.byom');
    stash(cache, id, 1, 'bad.byom');
    const match = cache.match;
    cache.match = async (key) => {
      if (String(key.url ?? key).includes('bad.byom')) throw new Error('gone');
      return match(key);
    };

    const { files } = await consumeSharedFiles({ search: '?share-target=1' });

    expect(files.map((file) => file.name)).toEqual(['ok.byom']);
    expect(cache.store.size).toBe(0);
  });

  it('keeps the share status for empty and error handoffs', async () => {
    installCache(fakeCache());
    await expect(consumeSharedFiles({ search: '?share-target=empty' })).resolves.toEqual({
      status: 'empty',
      files: [],
    });
    await expect(consumeSharedFiles({ search: '?share-target=error' })).resolves.toEqual({
      status: 'error',
      files: [],
    });
  });
});

describe('clearShareTargetParam', () => {
  it('removes only the share marker', () => {
    window.history.replaceState({}, '', '/byom/?share-target=1&keep=2#demo');
    clearShareTargetParam();
    expect(window.location.pathname).toBe('/byom/');
    expect(window.location.search).toBe('?keep=2');
    expect(window.location.hash).toBe('#demo');
  });

  it('leaves an ordinary URL alone', () => {
    window.history.replaceState({}, '', '/byom/');
    clearShareTargetParam();
    expect(window.location.pathname).toBe('/byom/');
    expect(window.location.search).toBe('');
  });
});
