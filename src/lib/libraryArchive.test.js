// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { zipSync } from 'fflate';
import { buildMapArchive, unzip } from './mapArchive.js';
import {
  LIBRARY_ENTRY_NAME,
  LIBRARY_FORMAT,
  MAX_LIBRARY_MAPS,
  buildLibraryArchive,
  readLibraryArchive,
} from './libraryArchive.js';

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

function pngBlob() {
  return new Blob([PNG], { type: 'image/png' });
}

function mapEntry(name, { points = [], overlayColor = '#1d4ed8' } = {}) {
  return {
    map: { name, imageWidth: 800, imageHeight: 600, overlayColor, timestamp: 1700000000000 },
    referencePoints: points,
    imageBlob: pngBlob(),
  };
}

/** A library container whose manifest is raw bytes, for the parse paths. */
function rawContainer(manifestText, files = {}) {
  return new Blob(
    [zipSync({ [LIBRARY_ENTRY_NAME]: new TextEncoder().encode(manifestText), ...files })],
    { type: 'application/x-muap' },
  );
}

/** A library container with an arbitrary manifest, for the error paths. */
function container(manifest, files = {}) {
  return new Blob(
    [
      zipSync({
        [LIBRARY_ENTRY_NAME]: new TextEncoder().encode(JSON.stringify(manifest)),
        ...files,
      }),
    ],
    { type: 'application/x-muap' },
  );
}

describe('buildLibraryArchive', () => {
  it('packs every map into one file and reads them back', async () => {
    const library = await buildLibraryArchive([
      mapEntry('Downtown', { points: [{ u: 0.1, v: 0.2, lon: 8, lat: 47, accuracy: 5 }] }),
      mapEntry('Harbor'),
    ]);

    const parsed = await readLibraryArchive(library);
    expect(parsed.maps).toHaveLength(2);
    expect(parsed.maps.map((entry) => entry.map.name)).toEqual(['Downtown', 'Harbor']);
    expect(parsed.maps[0].referencePoints).toHaveLength(1);
    expect(parsed.maps[0].referencePoints[0].lon).toBe(8);
    expect(parsed.maps[0].map.overlayColor).toBe('#1d4ed8');
    expect(new Uint8Array(await parsed.maps[1].imageBlob.arrayBuffer())).toEqual(PNG);
  });

  it('keeps same-named maps as separate entries', async () => {
    const library = await buildLibraryArchive([mapEntry('Map'), mapEntry('Map'), mapEntry('Map')]);
    const parsed = await readLibraryArchive(library);

    expect(parsed.maps.map((entry) => entry.map.name)).toEqual(['Map', 'Map', 'Map']);
    const names = [...(await readEntries(library)).keys()].filter((name) => name !== LIBRARY_ENTRY_NAME);
    expect(names).toEqual(['Map.muap', 'Map (2).muap', 'Map (3).muap']);
  });

  it('reports progress for each map and once more at the end', async () => {
    const onProgress = vi.fn();
    await buildLibraryArchive([mapEntry('One'), mapEntry('Two')], { onProgress });
    expect(onProgress.mock.calls).toEqual([
      [0, 2],
      [1, 2],
      [2, 2],
    ]);
  });

  it('refuses an empty library', async () => {
    await expect(buildLibraryArchive([])).rejects.toThrow(/no maps/i);
  });

  it('refuses more maps than a library may hold', async () => {
    const tooMany = Array.from({ length: MAX_LIBRARY_MAPS + 1 }, (_, index) => mapEntry(`Map ${index}`));
    await expect(buildLibraryArchive(tooMany)).rejects.toThrow(/more than/);
  });
});

async function readEntries(blob) {
  return unzip(new Uint8Array(await blob.arrayBuffer()), { maxEntries: MAX_LIBRARY_MAPS + 1 });
}

describe('readLibraryArchive', () => {
  it('returns null for a single-map archive, so the map reader takes it', async () => {
    const single = await buildMapArchive({
      map: { name: 'Solo', imageWidth: 800, imageHeight: 600 },
      referencePoints: [],
      imageBlob: pngBlob(),
    });
    expect(await readLibraryArchive(single)).toBeNull();
  });

  it('returns null for a file that is not a ZIP', async () => {
    expect(await readLibraryArchive(new Blob([new Uint8Array([1, 2, 3, 4])]))).toBeNull();
  });

  it('warns on every map when the library is from a newer version', async () => {
    const inner = await buildMapArchive({
      map: { name: 'Solo', imageWidth: 800, imageHeight: 600 },
      referencePoints: [],
      imageBlob: pngBlob(),
    });
    const bytes = new Uint8Array(await inner.arrayBuffer());
    const library = container(
      {
        format: LIBRARY_FORMAT,
        formatVersion: 99,
        maps: [{ file: 'Solo.muap', name: 'Solo' }],
      },
      { 'Solo.muap': bytes },
    );

    const parsed = await readLibraryArchive(library);
    expect(parsed.maps[0].warnings.join(' ')).toMatch(/newer version of Muaps/);
  });

  it('rejects a manifest that names a missing entry', async () => {
    const library = container({
      format: LIBRARY_FORMAT,
      formatVersion: 1,
      maps: [{ file: 'Gone.muap' }],
    });
    await expect(readLibraryArchive(library)).rejects.toThrow(/missing entry/);
  });

  it('rejects a manifest that is not valid JSON', async () => {
    await expect(readLibraryArchive(rawContainer('{ not json'))).rejects.toThrow(/not valid JSON/);
  });

  it('rejects a manifest without a valid formatVersion', async () => {
    const library = container({ format: LIBRARY_FORMAT, maps: [] });
    await expect(readLibraryArchive(library)).rejects.toThrow(/invalid formatVersion/);
  });

  it('rejects a manifest with an unexpected format', async () => {
    const library = container({ format: 'something-else', formatVersion: 1, maps: [] });
    await expect(readLibraryArchive(library)).rejects.toThrow(/unexpected format/);
  });

  it('rejects a manifest without a map list', async () => {
    const library = container({ format: LIBRARY_FORMAT, formatVersion: 1 });
    await expect(readLibraryArchive(library)).rejects.toThrow(/missing map list/);
  });

  it('rejects a manifest with more maps than a library may hold', async () => {
    const maps = Array.from({ length: MAX_LIBRARY_MAPS + 1 }, (_, index) => ({ file: `${index}.muap` }));
    const library = container({ format: LIBRARY_FORMAT, formatVersion: 1, maps });
    await expect(readLibraryArchive(library)).rejects.toThrow(/too many maps/);
  });

  it('rejects a manifest entry without a file', async () => {
    const library = container({ format: LIBRARY_FORMAT, formatVersion: 1, maps: [{}] });
    await expect(readLibraryArchive(library)).rejects.toThrow(/map 1 has no file/);
  });
});
