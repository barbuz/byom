// A library archive moves a whole collection in one file: a ZIP whose entries
// are complete `.muap` archives, one per map. Keeping each map in the
// single-map format means the existing reader validates it, and a zip tool that
// opens the container still finds ordinary map archives inside. `library.json`
// names the entries and is what tells the reader this is a library rather than
// a single map.
import { zipSync } from 'fflate';
import {
  ARCHIVE_MIME,
  MAX_ARCHIVE_BYTES,
  buildMapArchive,
  readMapArchive,
  suggestedArchiveName,
  unzip,
} from './mapArchive.js';

export const LIBRARY_ENTRY_NAME = 'library.json';
export const LIBRARY_FORMAT = 'muaps-library';
export const LIBRARY_FORMAT_VERSION = 1;

// A library holds one entry per map, so the single-map entry cap (which guards
// against a hostile file) does not apply. The byte cap still does.
export const MAX_LIBRARY_MAPS = 200;

function uniqueEntryName(taken, name) {
  if (!taken.has(name)) return name;
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : '';
  let index = 2;
  while (taken.has(`${base} (${index})${extension}`)) index += 1;
  return `${base} (${index})${extension}`;
}

/**
 * Pack several maps into one library blob.
 * @param {Array<{map: Object, referencePoints?: Array<Object>, imageBlob: Blob}>} maps
 * @param {{onProgress?: (done: number, total: number) => void}} [options]
 * @returns {Promise<Blob>}
 */
export async function buildLibraryArchive(maps, { onProgress } = {}) {
  if (!Array.isArray(maps) || maps.length === 0) {
    throw new Error('There are no maps to export');
  }
  if (maps.length > MAX_LIBRARY_MAPS) {
    throw new Error(`Cannot export more than ${MAX_LIBRARY_MAPS} maps in one file`);
  }

  const files = {};
  const taken = new Set();
  const index = [];
  let totalBytes = 0;

  for (const [position, entry] of maps.entries()) {
    onProgress?.(position, maps.length);

    const archive = await buildMapArchive({
      map: entry.map,
      referencePoints: entry.referencePoints ?? [],
      imageBlob: entry.imageBlob ?? entry.map?.imageBlob,
    });
    const bytes = new Uint8Array(await archive.arrayBuffer());

    totalBytes += bytes.byteLength;
    if (totalBytes > MAX_ARCHIVE_BYTES) {
      throw new Error('These maps are too large to export in one file; export them individually');
    }

    const name = uniqueEntryName(taken, suggestedArchiveName(entry.map?.name));
    taken.add(name);
    // Each map is already a compressed archive, so the outer layer stores it.
    files[name] = [bytes, { level: 0 }];
    index.push({ file: name, name: entry.map?.name ?? 'Untitled map' });
  }
  onProgress?.(maps.length, maps.length);

  const document = {
    format: LIBRARY_FORMAT,
    formatVersion: LIBRARY_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    maps: index,
  };
  files[LIBRARY_ENTRY_NAME] = [
    new TextEncoder().encode(JSON.stringify(document, null, 2)),
    { level: 6 },
  ];

  return new Blob([zipSync(files)], { type: ARCHIVE_MIME });
}

function parseLibraryDocument(bytes) {
  let document;
  try {
    document = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error('Invalid Muaps library: library.json is not valid JSON');
  }
  if (!document || typeof document !== 'object' || document.format !== LIBRARY_FORMAT) {
    throw new Error('Not a Muaps library: unexpected format');
  }

  const version = document.formatVersion;
  if (!Number.isInteger(version) || version < 1) {
    throw new Error('Invalid Muaps library: missing or invalid formatVersion');
  }
  const warnings = [];
  if (version > LIBRARY_FORMAT_VERSION) {
    warnings.push(
      `This library was saved by a newer version of Muaps (format ${version}); ` +
        'it was imported on a best-effort basis and some maps may be missing.',
    );
  }

  if (!Array.isArray(document.maps)) {
    throw new Error('Invalid Muaps library: missing map list');
  }
  if (document.maps.length > MAX_LIBRARY_MAPS) {
    throw new Error(`Invalid Muaps library: too many maps (${document.maps.length})`);
  }

  const entries = document.maps.map((item, position) => {
    const file = typeof item?.file === 'string' ? item.file : '';
    if (!file) {
      throw new Error(`Invalid Muaps library: map ${position + 1} has no file`);
    }
    return { file };
  });

  return { warnings, entries };
}

/**
 * Unpack a library blob. Returns `null` when the file is not a library (a
 * single-map `.muap`), so the caller can fall back to the single-map reader.
 * @param {Blob} blob
 * @returns {Promise<Object|null>} `{ maps }`, each map being the single-map
 *   reader's `{ map, referencePoints, imageBlob, warnings }`; `null` when the
 *   file is a single-map archive.
 */
export async function readLibraryArchive(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());

  let entries;
  try {
    entries = unzip(bytes, { maxEntries: MAX_LIBRARY_MAPS + 1 });
  } catch {
    // Not a readable ZIP at all: the single-map reader gives the better error.
    return null;
  }

  const manifest = entries.get(LIBRARY_ENTRY_NAME);
  if (!manifest) return null;

  const document = parseLibraryDocument(manifest);
  const maps = [];
  for (const item of document.entries) {
    const archive = entries.get(item.file);
    if (!archive) {
      throw new Error(`Invalid Muaps library: missing entry "${item.file}"`);
    }
    const parsed = await readMapArchive(new Blob([archive], { type: ARCHIVE_MIME }));
    maps.push({ ...parsed, warnings: [...document.warnings, ...parsed.warnings] });
  }

  return { maps };
}
