import { describe, it, expect, vi } from 'vitest';
import {
  clearPointsMode,
  defaultPointsMode,
  readPointsMode,
  writePointsMode,
} from './mapMode.js';

function fakeStorage() {
  const values = new Map();
  return {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    values,
  };
}

describe('defaultPointsMode', () => {
  it('opens a map without a georeference in points mode', () => {
    expect(defaultPointsMode(false)).toBe('points');
  });

  it('opens a calibrated map in view mode', () => {
    expect(defaultPointsMode(true)).toBe('view');
  });
});

describe('readPointsMode', () => {
  it('returns null until a mode is stored', () => {
    expect(readPointsMode(1, fakeStorage())).toBeNull();
  });

  it('round-trips both modes', () => {
    const storage = fakeStorage();
    writePointsMode(7, 'points', storage);
    expect(readPointsMode(7, storage)).toBe('points');

    writePointsMode(7, 'view', storage);
    expect(readPointsMode(7, storage)).toBe('view');
  });

  it('keeps modes separate per map', () => {
    const storage = fakeStorage();
    writePointsMode(1, 'points', storage);
    writePointsMode(2, 'view', storage);

    expect(readPointsMode(1, storage)).toBe('points');
    expect(readPointsMode(2, storage)).toBe('view');
  });

  it('ignores an unknown stored value', () => {
    const storage = fakeStorage();
    storage.setItem('muaps:points-mode:1', 'sideways');
    expect(readPointsMode(1, storage)).toBeNull();
  });

  it('returns null for a missing map id', () => {
    expect(readPointsMode(null, fakeStorage())).toBeNull();
  });
});

describe('writePointsMode', () => {
  it('ignores an unknown mode', () => {
    const storage = fakeStorage();
    writePointsMode(1, 'sideways', storage);
    expect(storage.values.size).toBe(0);
  });

  it('survives a storage that throws', () => {
    const storage = {
      setItem: vi.fn(() => {
        throw new Error('blocked');
      }),
    };
    expect(() => writePointsMode(1, 'view', storage)).not.toThrow();
  });
});

describe('clearPointsMode', () => {
  it('removes the stored mode for one map only', () => {
    const storage = fakeStorage();
    writePointsMode(1, 'points', storage);
    writePointsMode(2, 'view', storage);

    clearPointsMode(1, storage);

    expect(readPointsMode(1, storage)).toBeNull();
    expect(readPointsMode(2, storage)).toBe('view');
  });

  it('survives a storage that throws', () => {
    const storage = {
      removeItem: vi.fn(() => {
        throw new Error('blocked');
      }),
    };
    expect(() => clearPointsMode(1, storage)).not.toThrow();
  });
});
