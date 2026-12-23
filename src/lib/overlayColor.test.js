// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  DEFAULT_OVERLAY_COLOR,
  hexToHsl,
  hslToHex,
  lightenOverlayColor,
  normalizeOverlayColor,
  overlayColorWithAlpha,
  spectrumOverlayColor,
  whiteContrast,
  WHITE_TEXT_CONTRAST,
} from './overlayColor.js';

describe('normalizeOverlayColor', () => {
  it('keeps a valid six-digit hex colour, lowercased and trimmed', () => {
    expect(normalizeOverlayColor('  #AABBCC ')).toBe('#aabbcc');
  });

  it('keeps a valid three-digit hex colour', () => {
    expect(normalizeOverlayColor('#F80')).toBe('#f80');
  });

  it('falls back to the default for anything that is not a hex colour', () => {
    expect(normalizeOverlayColor(undefined)).toBe(DEFAULT_OVERLAY_COLOR);
    expect(normalizeOverlayColor(null)).toBe(DEFAULT_OVERLAY_COLOR);
    expect(normalizeOverlayColor(42)).toBe(DEFAULT_OVERLAY_COLOR);
    expect(normalizeOverlayColor('blue')).toBe(DEFAULT_OVERLAY_COLOR);
    expect(normalizeOverlayColor('#12345')).toBe(DEFAULT_OVERLAY_COLOR);
    expect(normalizeOverlayColor('#gggggg')).toBe(DEFAULT_OVERLAY_COLOR);
  });

  it('defaults to blue', () => {
    expect(DEFAULT_OVERLAY_COLOR).toBe('#1d4ed8');
  });
});

describe('overlayColorWithAlpha', () => {
  it('renders a six-digit colour as rgba', () => {
    expect(overlayColorWithAlpha('#1d4ed8', 0.35)).toBe('rgba(29, 78, 216, 0.35)');
  });

  it('expands a three-digit colour', () => {
    expect(overlayColorWithAlpha('#fff', 0.5)).toBe('rgba(255, 255, 255, 0.5)');
  });

  it('falls back to the default colour for an invalid value', () => {
    expect(overlayColorWithAlpha('nonsense', 0.1)).toBe('rgba(29, 78, 216, 0.1)');
  });
});

describe('lightenOverlayColor', () => {
  it('mixes the colour toward white', () => {
    expect(lightenOverlayColor('#000000', 0.5)).toBe('rgb(128, 128, 128)');
    expect(lightenOverlayColor('#000000')).toBe('rgb(51, 51, 51)');
  });

  it('leaves white unchanged and falls back for invalid input', () => {
    expect(lightenOverlayColor('#ffffff', 0.5)).toBe('rgb(255, 255, 255)');
    expect(lightenOverlayColor('bogus', 0)).toBe('rgb(29, 78, 216)');
  });
});

describe('hexToHsl', () => {
  it('converts primaries and greys', () => {
    expect(hexToHsl('#ff0000')).toEqual({ h: 0, s: 100, l: 50 });
    expect(hexToHsl('#00ff00')).toEqual({ h: 120, s: 100, l: 50 });
    expect(hexToHsl('#0000ff')).toEqual({ h: 240, s: 100, l: 50 });
    const grey = hexToHsl('#808080');
    expect(grey.h).toBe(0);
    expect(grey.s).toBe(0);
    expect(grey.l).toBeCloseTo(50.2, 1);
    expect(hexToHsl('#ffffff')).toEqual({ h: 0, s: 0, l: 100 });
  });

  it('round-trips the app default and three-digit input', () => {
    expect(hslToHex(...Object.values(hexToHsl(DEFAULT_OVERLAY_COLOR)))).toBe(DEFAULT_OVERLAY_COLOR);
    expect(hexToHsl('#f00')).toEqual({ h: 0, s: 100, l: 50 });
  });
});

describe('hslToHex', () => {
  it('builds the primary and neutral colours', () => {
    expect(hslToHex(0, 100, 50)).toBe('#ff0000');
    expect(hslToHex(120, 100, 50)).toBe('#00ff00');
    expect(hslToHex(240, 100, 50)).toBe('#0000ff');
    expect(hslToHex(300, 100, 50)).toBe('#ff00ff');
    expect(hslToHex(0, 0, 100)).toBe('#ffffff');
    expect(hslToHex(0, 0, 0)).toBe('#000000');
  });

  it('wraps hue and clamps saturation and lightness', () => {
    expect(hslToHex(360, 100, 50)).toBe('#ff0000');
    expect(hslToHex(-120, 100, 50)).toBe('#0000ff');
    expect(hslToHex(0, 150, 50)).toBe('#ff0000');
    expect(hslToHex(0, 100, 150)).toBe('#ffffff');
  });

  it('falls back to a valid colour for non-numeric input', () => {
    expect(hslToHex('not-a-number', 'x', 'y')).toBe('#000000');
  });
});

describe('whiteContrast', () => {
  it('reports the white and black extremes', () => {
    expect(whiteContrast('#ffffff')).toBeCloseTo(1, 5);
    expect(whiteContrast('#000000')).toBeCloseTo(21, 5);
  });
});

describe('spectrumOverlayColor', () => {
  const BASE = hexToHsl(DEFAULT_OVERLAY_COLOR);

  it('keeps every hue readable with white text', () => {
    for (let hue = 0; hue < 360; hue += 1) {
      const color = spectrumOverlayColor(hue, BASE.s, BASE.l);
      expect(whiteContrast(color)).toBeGreaterThanOrEqual(WHITE_TEXT_CONTRAST - 1e-9);
    }
  });

  it('leaves hues that already pass at the base lightness unchanged', () => {
    expect(spectrumOverlayColor(BASE.h, BASE.s, BASE.l)).toBe(hslToHex(BASE.h, BASE.s, BASE.l));
    expect(spectrumOverlayColor(240, BASE.s, BASE.l)).toBe(hslToHex(240, BASE.s, BASE.l));
  });

  it('darkens light hues until they pass', () => {
    const tooLight = hslToHex(60, BASE.s, BASE.l);
    expect(whiteContrast(tooLight)).toBeLessThan(WHITE_TEXT_CONTRAST);

    const tuned = spectrumOverlayColor(60, BASE.s, BASE.l);
    expect(tuned).not.toBe(tooLight);
    expect(whiteContrast(tuned)).toBeGreaterThanOrEqual(WHITE_TEXT_CONTRAST - 1e-9);
  });

  it('falls back to black for non-numeric input', () => {
    expect(spectrumOverlayColor('not-a-number', 'x', 'y')).toBe('#000000');
  });
});
