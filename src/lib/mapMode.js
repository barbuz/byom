/**
 * Per-map "reference points" mode.
 *
 * This is a UI preference, not map data, and it is deliberately not
 * persisted: every open starts fresh. A map with no valid georeference
 * defaults to points mode (there is nothing to view yet); a calibrated map
 * defaults to view mode, so opening it cannot add a point by accident.
 */

/**
 * The mode a map should open in.
 * @param {boolean} hasGeoreference
 * @returns {'points' | 'view'}
 */
export function defaultPointsMode(hasGeoreference) {
  return hasGeoreference ? 'view' : 'points';
}
