import { describe, expect, it, vi } from 'vitest';
import { zipSync } from 'fflate';
import { isMuapsFile, MAP_ENTRY_NAME, readMapArchive } from './mapArchive.js';
import { legacyStorageKey } from './legacy.js';
import { readPointsMode } from './mapMode.js';
import { isDismissed } from './install.js';

// Every test here covers the app's former name. Delete this file together with
// `legacy.js` and the `LEGACY(byom)` call sites (AGENTS.md has the checklist).

const encoder = new TextEncoder();

function zipStore(entries) {
  const files = {};
  for (const entry of entries) files[entry.name] = entry.data;
  return zipSync(files, { level: 0 });
}

function fakeStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  };
}

describe('legacy BYOM compatibility', () => {
  it('builds the former localStorage keys', () => {
    expect(legacyStorageKey('theme')).toBe('byom:theme');
    expect(legacyStorageKey('points-mode:7')).toBe('byom:points-mode:7');
  });

  it('accepts the former .byom extension', async () => {
    expect(await isMuapsFile({ name: 'map.byom', type: '' })).toBe(true);
  });

  it('accepts the former MIME type only when the magic bytes agree', async () => {
    const zip = zipStore([{ name: 'a', data: new Uint8Array([1]) }]);
    const file = new File([zip], 'map', { type: 'application/x-byom' });
    expect(await isMuapsFile(file)).toBe(true);

    const notZip = new File([new Uint8Array([1, 2, 3, 4])], 'map', {
      type: 'application/x-byom',
    });
    expect(await isMuapsFile(notZip)).toBe(false);
  });

  it.each(['byom-map', 'muap-map'])('imports an archive with the %s format marker', async (format) => {
    const doc = {
      format,
      formatVersion: 1,
      map: { name: 'Legacy map', imageFile: 'image.png', imageMime: 'image/png' },
      referencePoints: [],
    };
    const zip = zipStore([
      { name: MAP_ENTRY_NAME, data: encoder.encode(JSON.stringify(doc)) },
      { name: 'image.png', data: new Uint8Array([1]) },
    ]);
    const result = await readMapArchive(new Blob([zip]));
    expect(result.map.name).toBe('Legacy map');
  });

  it('reads a points-mode preference stored under the former key', () => {
    expect(readPointsMode(4, fakeStorage({ 'byom:points-mode:4': 'view' }))).toBe('view');
  });

  it('reads an install dismissal stored under the former key', () => {
    expect(isDismissed(fakeStorage({ 'byom:install-dismissed': '1' }))).toBe(true);
  });

  it('reads a theme stored under the former key', async () => {
    localStorage.clear();
    localStorage.setItem('byom:theme', 'dark');
    vi.resetModules();
    const { theme } = await import('./theme.js');
    theme.init();
    expect(document.documentElement.dataset.theme).toBe('dark');
    localStorage.clear();
  });
});
