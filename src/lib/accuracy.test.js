// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { ACCURACY_BAR_MAX_M, describeAccuracy, formatAccuracy } from './accuracy.js';

describe('describeAccuracy', () => {
  it('treats a missing, zero or non-finite accuracy as unknown', () => {
    for (const value of [null, undefined, 0, -1, NaN, Infinity]) {
      expect(describeAccuracy(value)).toEqual({
        level: 'unknown',
        label: 'Accuracy unknown',
        fraction: 0,
      });
    }
  });

  it('labels a tight fix as good', () => {
    expect(describeAccuracy(3)).toEqual({ level: 'good', label: 'Good', fraction: 3 / 50 });
    expect(describeAccuracy(10)).toEqual({ level: 'good', label: 'Good', fraction: 10 / 50 });
  });

  it('labels a middling fix as fair', () => {
    expect(describeAccuracy(10.1)).toEqual({ level: 'fair', label: 'Fair', fraction: 10.1 / 50 });
    expect(describeAccuracy(30)).toEqual({ level: 'fair', label: 'Fair', fraction: 30 / 50 });
  });

  it('labels a coarse fix as poor', () => {
    expect(describeAccuracy(30.1)).toEqual({ level: 'poor', label: 'Poor', fraction: 30.1 / 50 });
    expect(describeAccuracy(49)).toEqual({ level: 'poor', label: 'Poor', fraction: 49 / 50 });
  });

  it('caps the bar at its maximum', () => {
    expect(describeAccuracy(ACCURACY_BAR_MAX_M).fraction).toBe(1);
    expect(describeAccuracy(500).fraction).toBe(1);
  });
});

describe('formatAccuracy', () => {
  it('rounds a usable accuracy', () => {
    expect(formatAccuracy(8.4)).toBe('±8 m');
    expect(formatAccuracy(30.6)).toBe('±31 m');
  });

  it('says unknown when there is no usable accuracy', () => {
    expect(formatAccuracy(null)).toBe('Accuracy unknown');
    expect(formatAccuracy(0)).toBe('Accuracy unknown');
    expect(formatAccuracy(NaN)).toBe('Accuracy unknown');
  });
});
