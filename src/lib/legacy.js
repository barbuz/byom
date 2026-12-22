/**
 * Compatibility with the app's former name, BYOM.
 *
 * Everything here exists only so archives and preferences written before the
 * rename keep working. It is deliberately one module so the support can be
 * deleted in one pass; AGENTS.md lists every call site.
 */

export const LEGACY_ARCHIVE_FORMAT = 'byom-map';
export const LEGACY_ARCHIVE_EXTENSION = '.byom';
export const LEGACY_ARCHIVE_MIME = 'application/x-byom';

const LEGACY_STORAGE_PREFIX = 'byom:';

/** The old `localStorage` key for a preference, e.g. `legacyStorageKey('theme')`. */
export function legacyStorageKey(name) {
  return `${LEGACY_STORAGE_PREFIX}${name}`;
}
