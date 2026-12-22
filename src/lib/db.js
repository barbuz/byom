// IndexedDB wrapper for Muaps

import { normalizeOverlayColor } from './overlayColor.js';

// LEGACY(byom): kept as `byom-db`; renaming it would orphan every stored map
// until a migration copies the old database into the new name.
const DB_NAME = 'byom-db';
const DB_VERSION = 1;
const MAPS_STORE = 'maps';
const POINTS_STORE = 'referencePoints';

let dbInstance = null;
let backfillPromise = null;

/**
 * Initialize and open the IndexedDB database
 */
export async function initDB() {
  if (dbInstance) return dbInstance;

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      dbInstance = request.result;
      resolve(dbInstance);
    };

    request.onupgradeneeded = (event) => {
      const db = event.target.result;

      // Maps store: stores map images and metadata
      if (!db.objectStoreNames.contains(MAPS_STORE)) {
        const mapsStore = db.createObjectStore(MAPS_STORE, { 
          keyPath: 'id', 
          autoIncrement: true 
        });
        mapsStore.createIndex('timestamp', 'timestamp', { unique: false });
        mapsStore.createIndex('name', 'name', { unique: false });
      }

      // Reference points store: stores reference points linked to maps
      if (!db.objectStoreNames.contains(POINTS_STORE)) {
        const pointsStore = db.createObjectStore(POINTS_STORE, { 
          keyPath: 'id', 
          autoIncrement: true 
        });
        pointsStore.createIndex('mapId', 'mapId', { unique: false });
      }
    };
  });
}

/**
 * Add a new map to the database
 * @param {Object} mapData - { name, imageBlob, thumbnail, imageWidth, imageHeight, overlayColor }
 * @returns {Promise<number>} The ID of the newly created map
 */
export async function addMap(mapData) {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([MAPS_STORE], 'readwrite');
    const store = transaction.objectStore(MAPS_STORE);
    
    const map = {
      name: mapData.name,
      imageBlob: mapData.imageBlob,
      thumbnail: mapData.thumbnail,
      imageWidth: mapData.imageWidth ?? null,
      imageHeight: mapData.imageHeight ?? null,
      overlayColor: normalizeOverlayColor(mapData.overlayColor),
      timestamp: Date.now(),
    };

    const request = store.add(map);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Get all maps from the database
 * @returns {Promise<Array>} Array of map objects
 */
export async function getAllMaps() {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([MAPS_STORE], 'readonly');
    const store = transaction.objectStore(MAPS_STORE);
    const request = store.getAll();

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Get a single map by ID
 * @param {number} mapId 
 * @returns {Promise<Object>} Map object
 */
export async function getMap(mapId) {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([MAPS_STORE], 'readonly');
    const store = transaction.objectStore(MAPS_STORE);
    const request = store.get(mapId);

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Rename a map. The name is stored trimmed; an empty name is rejected so a map
 * can never become unlabelled.
 * @param {number} mapId
 * @param {string} name
 * @returns {Promise<Object>} The updated map
 */
export async function renameMap(mapId, name) {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (!trimmed) throw new Error('Map name is required');

  const db = await initDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([MAPS_STORE], 'readwrite');
    const store = transaction.objectStore(MAPS_STORE);

    const getRequest = store.get(mapId);
    getRequest.onsuccess = () => {
      const map = getRequest.result;
      if (!map) {
        reject(new Error('Map not found'));
        return;
      }

      const updatedMap = { ...map, name: trimmed };
      const putRequest = store.put(updatedMap);
      putRequest.onsuccess = () => resolve(updatedMap);
      putRequest.onerror = () => reject(putRequest.error);
    };
    getRequest.onerror = () => reject(getRequest.error);
  });
}

/**
 * Set the colour used for everything drawn on a map (flags, graticule, user
 * marker). The value is normalised, so an invalid colour falls back to the
 * default rather than being stored.
 * @param {number} mapId
 * @param {string} color
 * @returns {Promise<Object>} The updated map
 */
export async function setMapOverlayColor(mapId, color) {
  const overlayColor = normalizeOverlayColor(color);

  const db = await initDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([MAPS_STORE], 'readwrite');
    const store = transaction.objectStore(MAPS_STORE);

    const getRequest = store.get(mapId);
    getRequest.onsuccess = () => {
      const map = getRequest.result;
      if (!map) {
        reject(new Error('Map not found'));
        return;
      }

      const updatedMap = { ...map, overlayColor };
      const putRequest = store.put(updatedMap);
      putRequest.onsuccess = () => resolve(updatedMap);
      putRequest.onerror = () => reject(putRequest.error);
    };
    getRequest.onerror = () => reject(getRequest.error);
  });
}

/**
 * Delete a map and all its reference points
 * @param {number} mapId 
 */
export async function deleteMap(mapId) {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([MAPS_STORE, POINTS_STORE], 'readwrite');
    
    // Delete the map
    const mapsStore = transaction.objectStore(MAPS_STORE);
    mapsStore.delete(mapId);

    // Delete all reference points for this map
    const pointsStore = transaction.objectStore(POINTS_STORE);
    const index = pointsStore.index('mapId');
    const range = IDBKeyRange.only(mapId);
    const request = index.openCursor(range);

    request.onsuccess = (event) => {
      const cursor = event.target.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };

    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

/**
 * Add a reference point to a map
 * @param {Object} pointData - { mapId, u, v, lon, lat, accuracy }
 * @returns {Promise<number>} The ID of the newly created point
 */
export async function addReferencePoint(pointData) {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([POINTS_STORE], 'readwrite');
    const store = transaction.objectStore(POINTS_STORE);
    
    const point = {
      mapId: pointData.mapId,
      u: pointData.u,
      v: pointData.v,
      lon: pointData.lon,
      lat: pointData.lat,
      accuracy: pointData.accuracy || null,
      timestamp: Date.now(),
    };

    const request = store.add(point);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Get all reference points for a specific map
 * @param {number} mapId 
 * @returns {Promise<Array>} Array of reference point objects
 */
export async function getReferencePoints(mapId) {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([POINTS_STORE], 'readonly');
    const store = transaction.objectStore(POINTS_STORE);
    const index = store.index('mapId');
    const request = index.getAll(mapId);

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Get every reference point across all maps in a single query, for callers that
 * need the whole set (the landing page classifies every map at once).
 * @returns {Promise<Array>} Array of all reference point objects
 */
export async function getAllReferencePoints() {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([POINTS_STORE], 'readonly');
    const store = transaction.objectStore(POINTS_STORE);
    const request = store.getAll();

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Update a reference point
 * @param {number} pointId 
 * @param {Object} updates - Partial point data to update
 */
export async function updateReferencePoint(pointId, updates) {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([POINTS_STORE], 'readwrite');
    const store = transaction.objectStore(POINTS_STORE);
    
    const getRequest = store.get(pointId);
    getRequest.onsuccess = () => {
      const point = getRequest.result;
      if (!point) {
        reject(new Error('Point not found'));
        return;
      }

      const updatedPoint = { ...point, ...updates };
      const putRequest = store.put(updatedPoint);
      putRequest.onsuccess = () => resolve(updatedPoint);
      putRequest.onerror = () => reject(putRequest.error);
    };
    getRequest.onerror = () => reject(getRequest.error);
  });
}

/**
 * Delete a reference point
 * @param {number} pointId 
 */
export async function deleteReferencePoint(pointId) {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([POINTS_STORE], 'readwrite');
    const store = transaction.objectStore(POINTS_STORE);
    const request = store.delete(pointId);

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

/**
 * Put a deleted reference point back as it was, keeping its id so the point
 * numbers (which follow the store's key order) return unchanged. Backs the
 * delete toast's Undo.
 * @param {Object} point - A whole point record, as returned by getReferencePoints
 */
export async function restoreReferencePoint(point) {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([POINTS_STORE], 'readwrite');
    const store = transaction.objectStore(POINTS_STORE);
    const request = store.put(point);

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}


/**
 * Store an imported map and all its reference points in a single transaction,
 * so a failure cannot leave a half-populated map behind. Ids are assigned
 * fresh, so the same archive can be imported any number of times.
 * @param {Object} mapData - { name, imageBlob, thumbnail, imageWidth, imageHeight, overlayColor, timestamp }
 * @param {Array<Object>} referencePoints - [{ u, v, lon, lat, accuracy }]
 * @returns {Promise<number>} The ID of the imported map
 */
export async function importMap(mapData, referencePoints = []) {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([MAPS_STORE, POINTS_STORE], 'readwrite');
    const mapsStore = transaction.objectStore(MAPS_STORE);
    const pointsStore = transaction.objectStore(POINTS_STORE);

    const map = {
      name: mapData.name,
      imageBlob: mapData.imageBlob,
      thumbnail: mapData.thumbnail,
      imageWidth: mapData.imageWidth ?? null,
      imageHeight: mapData.imageHeight ?? null,
      overlayColor: normalizeOverlayColor(mapData.overlayColor),
      timestamp: Number.isFinite(mapData.timestamp) ? mapData.timestamp : Date.now(),
    };

    const mapRequest = mapsStore.add(map);
    let mapId = null;

    mapRequest.onsuccess = () => {
      mapId = mapRequest.result;
      for (const point of referencePoints) {
        pointsStore.add({
          mapId,
          u: point.u,
          v: point.v,
          lon: point.lon,
          lat: point.lat,
          accuracy: point.accuracy || null,
          timestamp: Number.isFinite(point.timestamp) ? point.timestamp : Date.now(),
        });
      }
    };
    mapRequest.onerror = () => reject(mapRequest.error);

    transaction.oncomplete = () => resolve(mapId);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new Error('Import aborted'));
  });
}

/**
 * Decode an image blob to its natural dimensions. `createImageBitmap` reads
 * width/height without an object URL or a DOM `<img>`, and must be closed to
 * release the decoded bitmap.
 * @param {Blob} blob
 * @returns {Promise<{width: number, height: number}>}
 */
async function decodeImageSize(blob) {
  const bitmap = await createImageBitmap(blob);
  try {
    return { width: bitmap.width, height: bitmap.height };
  } finally {
    if (typeof bitmap.close === 'function') bitmap.close();
  }
}

/**
 * Store the natural width/height on every map that is missing them, so the
 * landing page can do containment maths without decoding a blob per map.
 *
 * A boot-time sweep, run from the app entry point before any map is opened. It
 * is idempotent and crash-safe per map: a map that already carries both
 * dimensions is skipped, and a blob that fails to decode is left un-backfilled
 * so the next boot retries it. Nothing structural changes, so DB_VERSION stays
 * put.
 * @returns {Promise<void>}
 */
export async function backfillImageDimensions() {
  if (backfillPromise) return backfillPromise;

  backfillPromise = (async () => {
    const db = await initDB();
    const maps = await getAllMaps();

    for (const map of maps) {
      if (Number.isFinite(map.imageWidth) && Number.isFinite(map.imageHeight)) continue;

      let size;
      try {
        size = await decodeImageSize(map.imageBlob);
      } catch (error) {
        console.warn(`Skipping image dimensions for map ${map.id}: image failed to decode`, error);
        continue;
      }

      await new Promise((resolve, reject) => {
        const transaction = db.transaction([MAPS_STORE], 'readwrite');
        const store = transaction.objectStore(MAPS_STORE);
        store.put({ ...map, imageWidth: size.width, imageHeight: size.height });
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
    }
  })().catch((error) => {
    // A failed sweep must not poison the app: the next boot retries.
    console.error('Image dimension backfill failed:', error);
  });

  return backfillPromise;
}
