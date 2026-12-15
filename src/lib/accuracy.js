/**
 * GPS accuracy presentation.
 *
 * The fix's accuracy is a 1σ radius in metres. The bar is capped so a very
 * coarse fix does not overflow the sheet; the words are the accessible
 * signal, and the colour is a second cue rather than the only one.
 */

export const ACCURACY_BAR_MAX_M = 50;

/**
 * @param {number|null|undefined} accuracy metres, 1σ
 * @returns {{ level: 'good'|'fair'|'poor'|'unknown', label: string, fraction: number }}
 */
export function describeAccuracy(accuracy) {
  if (!Number.isFinite(accuracy) || accuracy <= 0) {
    return { level: 'unknown', label: 'Accuracy unknown', fraction: 0 };
  }

  const fraction = Math.min(accuracy / ACCURACY_BAR_MAX_M, 1);
  if (accuracy <= 10) return { level: 'good', label: 'Good', fraction };
  if (accuracy <= 30) return { level: 'fair', label: 'Fair', fraction };
  return { level: 'poor', label: 'Poor', fraction };
}

/** @param {number|null|undefined} accuracy */
export function formatAccuracy(accuracy) {
  return Number.isFinite(accuracy) && accuracy > 0
    ? `±${Math.round(accuracy)} m`
    : 'Accuracy unknown';
}
