import { describe, it, expect } from 'vitest';
import {
  DEFAULT_OVERLAY_COLOR,
  OVERLAY_COLOR_PRESETS,
  lightenOverlayColor,
  normalizeOverlayColor,
  overlayColorWithAlpha,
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

  it('defaults to the flag blue', () => {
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

describe('OVERLAY_COLOR_PRESETS', () => {
  it('offers named colours and includes the default first', () => {
    expect(OVERLAY_COLOR_PRESETS[0]).toEqual({ name: 'Blue', color: DEFAULT_OVERLAY_COLOR });
    for (const preset of OVERLAY_COLOR_PRESETS) {
      expect(preset.name).toBeTruthy();
      expect(normalizeOverlayColor(preset.color)).toBe(preset.color);
    }
  });
});
