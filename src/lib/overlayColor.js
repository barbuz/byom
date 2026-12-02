// One colour per map for everything drawn on the map itself: reference-point
// flags, the graticule, the user marker and its accuracy rings. The default is
// the flag blue the app has always used; a map whose imagery makes that hard to
// read can override it without touching the rest of the chrome.

export const DEFAULT_OVERLAY_COLOR = '#1d4ed8';

export const OVERLAY_COLOR_PRESETS = [
  { name: 'Blue', color: '#1d4ed8' },
  { name: 'Red', color: '#c81e1e' },
  { name: 'Green', color: '#047857' },
  { name: 'Purple', color: '#7c3aed' },
  { name: 'Amber', color: '#b45309' },
  { name: 'Teal', color: '#0f766e' },
  { name: 'Black', color: '#111827' },
];

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/**
 * Accept only a plain hex colour (`#rgb` or `#rrggbb`); anything else falls
 * back to the default so a corrupt archive or a stale record cannot make the
 * canvas silently skip the overlay.
 * @param {unknown} value
 * @returns {string} lowercase hex colour
 */
export function normalizeOverlayColor(value) {
  if (typeof value !== 'string') return DEFAULT_OVERLAY_COLOR;
  const trimmed = value.trim();
  return HEX_COLOR.test(trimmed) ? trimmed.toLowerCase() : DEFAULT_OVERLAY_COLOR;
}

function parseHex(value) {
  const hex = normalizeOverlayColor(value).slice(1);
  const expanded = hex.length === 3
    ? hex.split('').map((digit) => digit + digit).join('')
    : hex;
  return {
    r: parseInt(expanded.slice(0, 2), 16),
    g: parseInt(expanded.slice(2, 4), 16),
    b: parseInt(expanded.slice(4, 6), 16),
  };
}

/**
 * The overlay colour at a given opacity, for the translucent accuracy rings and
 * graticule lines. Canvas accepts `rgba(...)` everywhere, unlike 8-digit hex.
 * @param {string} color
 * @param {number} alpha
 * @returns {string}
 */
export function overlayColorWithAlpha(color, alpha) {
  const { r, g, b } = parseHex(color);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * A lighter tint of the overlay colour, used for the hovered reference-point
 * flag so hover stays visible whatever colour the map uses.
 * @param {string} color
 * @param {number} [amount] fraction of white to mix in
 * @returns {string}
 */
export function lightenOverlayColor(color, amount = 0.2) {
  const { r, g, b } = parseHex(color);
  const mix = (channel) => Math.round(channel + (255 - channel) * amount);
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}
