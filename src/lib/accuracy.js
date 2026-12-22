/**
 * GPS accuracy classification.
 *
 * The fix's accuracy is a 1σ radius in metres. The bar is capped so a very
 * coarse fix does not overflow the sheet; the words are the accessible
 * signal, and the colour is a second cue rather than the only one. The words
 * themselves live in the catalogue (`i18n.svelte.js`), keyed by `level`.
 */

export const ACCURACY_BAR_MAX_M = 50;

/**
 * @param {number|null|undefined} accuracy metres, 1σ
 * @returns {{ level: 'good'|'fair'|'poor'|'unknown', fraction: number }}
 */
export function describeAccuracy(accuracy) {
  if (!Number.isFinite(accuracy) || accuracy <= 0) {
    return { level: 'unknown', fraction: 0 };
  }

  const fraction = Math.min(accuracy / ACCURACY_BAR_MAX_M, 1);
  if (accuracy <= 10) return { level: 'good', fraction };
  if (accuracy <= 30) return { level: 'fair', fraction };
  return { level: 'poor', fraction };
}
