import { describe, it, expect } from 'vitest';
import {
  DEMO_EXTENT_M,
  DEMO_IMAGE_SIZE,
  DEMO_KNOWN_FRACTION,
  DEMO_RING_FRACTION,
  createDemoKnownPoint,
  createDemoMapUrl,
  createDemoUserPoint,
  demoMapSvg,
  isOnDemoRing,
} from './demo.js';
import { createGeoreference, uvToGeo } from './transforms.js';

describe('createDemoKnownPoint', () => {
  it('anchors the known point so the ring is the user\'s fix', () => {
    const lat = 45.123456;
    const lon = 7.654321;
    const points = [createDemoKnownPoint(lat, lon), createDemoUserPoint(lat, lon)];
    const geo = createGeoreference(points);
    const centre = uvToGeo(DEMO_RING_FRACTION.u, DEMO_RING_FRACTION.v, geo);

    expect(centre.lat).toBeCloseTo(lat, 6);
    expect(centre.lon).toBeCloseTo(lon, 6);
  });

  it('keeps the known point on its image fraction, north-east of the ring', () => {
    const point = createDemoKnownPoint(45, 7);
    expect(point).toMatchObject({
      id: 'demo-known',
      u: DEMO_KNOWN_FRACTION.u,
      v: DEMO_KNOWN_FRACTION.v,
      accuracy: null,
    });
    // The known point is north-east of the user's fix.
    expect(point.lat).toBeGreaterThan(45);
    expect(point.lon).toBeGreaterThan(7);
  });

  it('respects a custom ground extent', () => {
    const wide = createGeoreference([
      createDemoKnownPoint(0, 0, 300),
      createDemoUserPoint(0, 0),
    ]);
    const narrow = createGeoreference([
      createDemoKnownPoint(0, 0, 100),
      createDemoUserPoint(0, 0),
    ]);
    const wideEast = uvToGeo(1, 0.5, wide).lon - uvToGeo(0.5, 0.5, wide).lon;
    const narrowEast = uvToGeo(1, 0.5, narrow).lon - uvToGeo(0.5, 0.5, narrow).lon;
    expect(wideEast).toBeGreaterThan(narrowEast * 2.5);
  });
});

describe('createDemoUserPoint', () => {
  it('puts the user\'s fix on the ring', () => {
    const point = createDemoUserPoint(45, 7);
    expect(point).toMatchObject({
      id: 'demo-you',
      u: DEMO_RING_FRACTION.u,
      v: DEMO_RING_FRACTION.v,
      lon: 7,
      lat: 45,
      accuracy: null,
    });
  });

  it('carries the fix accuracy when one is supplied', () => {
    expect(createDemoUserPoint(45, 7, 8).accuracy).toBe(8);
  });
});

describe('isOnDemoRing', () => {
  it('accepts the ring and a generous tolerance around it', () => {
    expect(isOnDemoRing(0.5, 0.5)).toBe(true);
    expect(isOnDemoRing(0.54, 0.5)).toBe(true);
  });

  it('rejects taps elsewhere and non-finite input', () => {
    expect(isOnDemoRing(DEMO_KNOWN_FRACTION.u, DEMO_KNOWN_FRACTION.v)).toBe(false);
    expect(isOnDemoRing(0.8, 0.2)).toBe(false);
    expect(isOnDemoRing(Number.NaN, 0.5)).toBe(false);
    expect(isOnDemoRing(0.5, Infinity)).toBe(false);
  });
});

describe('demoMapSvg', () => {
  it('takes its printed text from the caller', () => {
    const svg = demoMapSvg({ title: 'DEMO-KARTE', subtitle: 'eine Zeichnung' });
    expect(svg).toContain('DEMO-KARTE');
    expect(svg).toContain('eine Zeichnung');
    expect(svg).not.toContain('DEMO MAP');
  });

  it('is a self-contained 1200-unit drawing with a truthful 20 m scale bar', () => {
    const svg = demoMapSvg();
    expect(svg).toContain('width="1200"');
    expect(svg).toContain('height="1200"');
    expect(svg).toContain('DEMO MAP');
    expect(svg).toContain('20 m');
    // 20 m of the 150 m drawing is 160 units across.
    expect(svg).toContain('M90 1112 H250');
    // No external assets: the drawing is self-contained.
    expect(svg).not.toContain('href=');
    expect(svg).not.toContain('<image');
  });

  it('matches the exported drawing extent', () => {
    const scaleBar = (20 / DEMO_EXTENT_M) * DEMO_IMAGE_SIZE;
    expect(scaleBar).toBe(160);
  });
});

describe('createDemoMapUrl', () => {
  it('returns a blob URL for the drawing', () => {
    expect(createDemoMapUrl()).toMatch(/^blob:/);
  });
});
