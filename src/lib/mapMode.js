/**
 * Per-map "reference points" mode, remembered locally.
 *
 * This is a UI preference, not map data: it lives in localStorage so it is
 * never written into a `.muap` archive. A map with no valid georeference
 * defaults to points mode (there is nothing to view yet); a calibrated map
 * defaults to view mode, so opening it cannot add a point by accident.
 */

import { legacyStorageKey } from './legacy.js';

const KEY_PREFIX = 'muaps:points-mode:';

/** Resolve a storage object, tolerating browsers where localStorage throws. */
function resolveStorage(storage) {
  if (storage) return storage;
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function keyFor(mapId) {
  return `${KEY_PREFIX}${mapId}`;
}

/**
 * The mode a map should open in when the user has not chosen one yet.
 * @param {boolean} hasGeoreference
 * @returns {'points' | 'view'}
 */
export function defaultPointsMode(hasGeoreference) {
  return hasGeoreference ? 'view' : 'points';
}

/**
 * Read the stored mode for a map.
 * @param {number|string} mapId
 * @param {Storage} [storage]
 * @returns {'points' | 'view' | null}
 */
export function readPointsMode(mapId, storage) {
  const store = resolveStorage(storage);
  if (!store || mapId == null) return null;

  try {
    // LEGACY(byom): keep a per-map choice made before the rename.
    const value =
      store.getItem(keyFor(mapId)) ?? store.getItem(legacyStorageKey(`points-mode:${mapId}`));
    return value === 'points' || value === 'view' ? value : null;
  } catch {
    return null;
  }
}

/**
 * Persist the mode for a map.
 * @param {number|string} mapId
 * @param {'points' | 'view'} mode
 * @param {Storage} [storage]
 */
export function writePointsMode(mapId, mode, storage) {
  const store = resolveStorage(storage);
  if (!store || mapId == null) return;
  if (mode !== 'points' && mode !== 'view') return;

  try {
    store.setItem(keyFor(mapId), mode);
  } catch {
    // A blocked/full storage only costs the preference, not the map.
  }
}

/**
 * Forget a map's stored mode, e.g. when the map is deleted.
 * @param {number|string} mapId
 * @param {Storage} [storage]
 */
export function clearPointsMode(mapId, storage) {
  const store = resolveStorage(storage);
  if (!store || mapId == null) return;

  try {
    store.removeItem(keyFor(mapId));
    store.removeItem(legacyStorageKey(`points-mode:${mapId}`)); // LEGACY(byom)
  } catch {
    // Nothing to do; a stale preference is harmless.
  }
}
