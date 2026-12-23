// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { defaultPointsMode } from './mapMode.js';

describe('defaultPointsMode', () => {
  it('opens a map without a georeference in points mode', () => {
    expect(defaultPointsMode(false)).toBe('points');
  });

  it('opens a calibrated map in view mode', () => {
    expect(defaultPointsMode(true)).toBe('view');
  });
});
