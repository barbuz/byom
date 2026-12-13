import { localMetersToLonLat } from './transforms.js';

// The demo drawing is a fixed, generic map. Its scale is fixed too, so the
// drawing's printed scale bar is always truthful; the user's real position is
// centred on it, which is what makes the demo work anywhere.
export const DEMO_IMAGE_SIZE = 1200;
export const DEMO_EXTENT_M = 150;

// Two known points inside the initial view, on opposite sides of the centre.
// Their image fractions never change; only their ground coordinates move when
// the demo is re-anchored to the user's fix.
export const DEMO_REFERENCE_FRACTIONS = [
  { u: 0.4, v: 0.65 },
  { u: 0.6, v: 0.35 },
];

const MIN_VIEW_M = 50;
const MAX_VIEW_M = 80;

/**
 * Ground width the initial view should show. Zoomed in enough that a couple of
 * metres is visible, but wide enough to keep the two reference flags on screen.
 * @param {number} [extentMeters]
 * @returns {number}
 */
export function demoViewMeters(extentMeters = DEMO_EXTENT_M) {
  return Math.min(MAX_VIEW_M, Math.max(MIN_VIEW_M, extentMeters / 2));
}

/**
 * Build the demo's two reference points so that (lat, lon) lands at the centre
 * of the drawing. The drawing is north-up, so the fractions map to local
 * east/north metres and then to degrees.
 * @param {number} lat - Centre latitude
 * @param {number} lon - Centre longitude
 * @param {number} [extentMeters] - Ground width of the whole drawing
 * @returns {Array<Object>} Two reference points in stored shape
 */
export function createDemoReferencePoints(lat, lon, extentMeters = DEMO_EXTENT_M) {
  return DEMO_REFERENCE_FRACTIONS.map(({ u, v }, index) => {
    const east = (u - 0.5) * extentMeters;
    // Stored v grows downward, so north is (0.5 - v).
    const north = (0.5 - v) * extentMeters;
    const point = localMetersToLonLat(east, north, lon, lat);
    return {
      id: `demo-${index + 1}`,
      u,
      v,
      lon: point.lon,
      lat: point.lat,
      accuracy: null,
    };
  });
}

/**
 * Transform that centres the drawing and shows `viewMeters` across the
 * smaller screen dimension.
 * @param {Object} options
 * @returns {{scale: number, translateX: number, translateY: number, rotation: number}}
 */
export function demoTransformForView({
  extentMeters = DEMO_EXTENT_M,
  viewMeters = demoViewMeters(extentMeters),
  imageWidth,
  imageHeight,
  canvasWidth,
  canvasHeight,
} = {}) {
  if (!(imageWidth > 0) || !(imageHeight > 0) || !(canvasWidth > 0) || !(canvasHeight > 0)) {
    return { scale: 1, translateX: 0, translateY: 0, rotation: 0 };
  }
  const fit = Math.min(canvasWidth / imageWidth, canvasHeight / imageHeight);
  return {
    scale: fit * (extentMeters / viewMeters),
    translateX: canvasWidth / 2,
    translateY: canvasHeight / 2,
    rotation: 0,
  };
}

/**
 * Short, human distance for the demo's "you have moved" readout.
 * @param {number} meters
 * @returns {string}
 */
export function formatDemoDistance(meters) {
  if (!Number.isFinite(meters) || meters <= 0) return '0 m';
  return meters < 10 ? `${meters.toFixed(1)} m` : `${Math.round(meters)} m`;
}

/**
 * The generic demo drawing. Deliberately a drawing rather than a real map, so
 * it never claims to be a place the user is standing in. Its 20 m scale bar is
 * correct because the drawing always represents DEMO_EXTENT_M across.
 * @returns {string} SVG source
 */
export function demoMapSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200">
  <defs>
    <pattern id="grid" width="100" height="100" patternUnits="userSpaceOnUse">
      <path d="M100 0H0V100" fill="none" stroke="#e7dcc6" stroke-width="1"/>
    </pattern>
  </defs>

  <rect width="1200" height="1200" fill="#f3ebd9"/>
  <rect width="1200" height="1200" fill="url(#grid)"/>
  <rect x="26" y="26" width="1148" height="1148" rx="10" fill="none" stroke="#b8a585" stroke-width="4"/>

  <g fill="none" stroke="#ddcfb2" stroke-width="3" stroke-linecap="round">
    <path d="M90 780 C 220 700, 300 760, 430 700 S 700 640, 860 560 S 1060 470, 1140 430"/>
    <path d="M70 850 C 210 780, 320 840, 460 780 S 730 720, 900 640 S 1080 550, 1150 510"/>
    <path d="M130 640 C 260 580, 360 620, 500 560 S 760 500, 940 420"/>
  </g>

  <path d="M100 1090 C 250 960, 310 900, 430 830 S 640 770, 730 620 S 890 450, 1110 350"
        fill="none" stroke="#c98a5a" stroke-width="14" stroke-linecap="round"/>
  <path d="M100 1090 C 250 960, 310 900, 430 830 S 640 770, 730 620 S 890 450, 1110 350"
        fill="none" stroke="#e6b98f" stroke-width="5" stroke-linecap="round"/>

  <g fill="#a9d3dd" stroke="#6fa3b3" stroke-width="5">
    <ellipse cx="760" cy="760" rx="120" ry="74"/>
  </g>
  <g fill="none" stroke="#7fb6c4" stroke-width="3" stroke-linecap="round">
    <path d="M690 748 q 22 -12 44 0 t 44 0 t 44 0"/>
    <path d="M700 778 q 22 -10 44 0 t 44 0"/>
  </g>

  <g>
    <rect x="392" y="470" width="82" height="62" fill="#d9b78d" stroke="#8f5e42" stroke-width="4"/>
    <path d="M378 472 L433 416 L488 472 Z" fill="#a86b4c" stroke="#7d4b33" stroke-width="4" stroke-linejoin="round"/>
    <rect x="424" y="500" width="20" height="32" fill="#7d4b33"/>
    <circle cx="439" cy="517" r="2.5" fill="#f3ebd9"/>
  </g>

  <g stroke="#5f7a4d" stroke-width="5" stroke-linecap="round">
    <g fill="#7f9b6a">
      <path d="M300 520 l 26 54 h -52 Z"/>
      <path d="M300 560 l 32 66 h -64 Z"/>
      <path d="M980 720 l 24 50 h -48 Z"/>
      <path d="M980 756 l 30 62 h -60 Z"/>
      <path d="M560 940 l 24 50 h -48 Z"/>
      <path d="M560 976 l 30 62 h -60 Z"/>
    </g>
    <g fill="#8fae77">
      <circle cx="240" cy="700" r="30"/>
      <circle cx="210" cy="730" r="22"/>
      <circle cx="1010" cy="300" r="26"/>
      <circle cx="1040" cy="330" r="20"/>
      <circle cx="880" cy="930" r="30"/>
      <circle cx="850" cy="955" r="22"/>
    </g>
  </g>

  <g font-family="Georgia, 'Times New Roman', serif" fill="#5b4a33">
    <text x="86" y="96" font-size="44" letter-spacing="4">DEMO MAP</text>
    <text x="88" y="136" font-size="24" fill="#8a7657">a drawing, not a real place</text>
    <text x="600" y="660" font-size="22" text-anchor="middle" fill="#8a7657">start</text>
  </g>

  <g fill="none" stroke="#1d4ed8" stroke-width="4" stroke-dasharray="7 7">
    <circle cx="600" cy="600" r="30"/>
  </g>

  <g>
    <circle cx="1040" cy="150" r="48" fill="none" stroke="#7d6a4f" stroke-width="3"/>
    <path d="M1040 104 L1054 162 L1040 150 L1026 162 Z" fill="#7d6a4f"/>
    <text x="1040" y="88" font-family="Georgia, serif" font-size="26" text-anchor="middle" fill="#7d6a4f">N</text>
  </g>

  <g stroke="#5b4a33" stroke-width="4" fill="none">
    <path d="M90 1112 H250"/>
    <path d="M90 1102 V1122 M250 1102 V1122"/>
  </g>
  <text x="90" y="1150" font-family="Georgia, serif" font-size="24" fill="#5b4a33">20 m</text>
</svg>`;
}

/**
 * Blob URL for the demo drawing. Callers revoke it when the demo unmounts.
 * @returns {string}
 */
export function createDemoMapUrl() {
  return URL.createObjectURL(new Blob([demoMapSvg()], { type: 'image/svg+xml' }));
}
