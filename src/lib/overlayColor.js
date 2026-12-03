// One colour per map for everything drawn on the map itself: reference-point
// flags, the graticule, the user marker and its accuracy rings. The default is
// the flag blue the app has always used; a map whose imagery makes that hard to
// read can override it without touching the rest of the chrome.

export const DEFAULT_OVERLAY_COLOR = '#1d4ed8';

const DARK_TEXT = '#111827';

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

/** Parse the `rgb(...)` values `lightenOverlayColor` returns, or a hex colour. */
function parseColor(value) {
  if (typeof value === 'string') {
    const match = value.trim().match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i);
    if (match) {
      return {
        r: Math.min(255, Number(match[1])),
        g: Math.min(255, Number(match[2])),
        b: Math.min(255, Number(match[3])),
      };
    }
  }
  return parseHex(value);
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

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Convert a hex colour to the hue/saturation/lightness values the picker's
 * sliders use. Hue is degrees, saturation and lightness are percentages.
 * @param {string} color
 * @returns {{h: number, s: number, l: number}}
 */
export function hexToHsl(color) {
  const { r, g, b } = parseHex(color);
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;

  if (max === min) return { h: 0, s: 0, l: l * 100 };

  const delta = max - min;
  const s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let h;
  if (max === rn) h = ((gn - bn) / delta + (gn < bn ? 6 : 0)) * 60;
  else if (max === gn) h = ((bn - rn) / delta + 2) * 60;
  else h = ((rn - gn) / delta + 4) * 60;

  return { h, s: s * 100, l: l * 100 };
}

/**
 * Build a hex colour from hue (degrees), saturation and lightness
 * (percentages). Values outside their ranges are clamped, so a slider can feed
 * this directly.
 * @param {number} h
 * @param {number} s
 * @param {number} l
 * @returns {string}
 */
export function hslToHex(h, s, l) {
  const hue = ((Number.isFinite(Number(h)) ? Number(h) : 0) % 360 + 360) % 360;
  const sat = clamp(Number.isFinite(Number(s)) ? Number(s) : 0, 0, 100) / 100;
  const light = clamp(Number.isFinite(Number(l)) ? Number(l) : 0, 0, 100) / 100;
  const chroma = (1 - Math.abs(2 * light - 1)) * sat;
  const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - chroma / 2;

  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [chroma, x, 0];
  else if (hue < 120) [r, g, b] = [x, chroma, 0];
  else if (hue < 180) [r, g, b] = [0, chroma, x];
  else if (hue < 240) [r, g, b] = [0, x, chroma];
  else if (hue < 300) [r, g, b] = [x, 0, chroma];
  else [r, g, b] = [chroma, 0, x];

  const channel = (value) => Math.round((value + m) * 255).toString(16).padStart(2, '0');
  return `#${channel(r)}${channel(g)}${channel(b)}`;
}

function relativeLuminance({ r, g, b }) {
  const channel = (value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/**
 * White or near-black, whichever has more contrast against the overlay colour.
 * Used for the numbers inside the flags, so a very light map colour does not
 * leave white-on-white labels.
 * @param {string} color
 * @returns {string}
 */
export function overlayTextColor(color) {
  const luminance = relativeLuminance(parseColor(color));
  const whiteContrast = 1.05 / (luminance + 0.05);
  const darkContrast = (luminance + 0.05) / (relativeLuminance(parseHex(DARK_TEXT)) + 0.05);
  return whiteContrast >= darkContrast ? '#ffffff' : DARK_TEXT;
}
