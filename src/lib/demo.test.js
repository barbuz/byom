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
  demoTransformForView,
  demoViewMeters,
  formatDemoDistance,
  isOnDemoRing,
} from './demo.js';
import { createGeoreference, uvToGeo } from './transforms.js';

describe('demoViewMeters', () => {
  it('shows half of the drawing, clamped to a readable range', () => {
    expect(demoViewMeters(150)).toBe(75);
    expect(demoViewMeters(90)).toBe(50);
    expect(demoViewMeters(300)).toBe(80);
  });
});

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

  it('keeps the known point on its image fraction, south-west of the ring', () => {
    const point = createDemoKnownPoint(45, 7);
    expect(point).toMatchObject({
      id: 'demo-known',
      u: DEMO_KNOWN_FRACTION.u,
      v: DEMO_KNOWN_FRACTION.v,
      accuracy: null,
    });
    // The known point is south-west of the user's fix.
    expect(point.lat).toBeLessThan(45);
    expect(point.lon).toBeLessThan(7);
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
    expect(isOnDemoRing(0.4, 0.65)).toBe(false);
    expect(isOnDemoRing(0.8, 0.2)).toBe(false);
    expect(isOnDemoRing(Number.NaN, 0.5)).toBe(false);
    expect(isOnDemoRing(0.5, Infinity)).toBe(false);
  });
});

describe('demoTransformForView', () => {
  it('centres the drawing and fits the requested ground width to the smaller dimension', () => {
    const portrait = demoTransformForView({
      imageWidth: DEMO_IMAGE_SIZE,
      imageHeight: DEMO_IMAGE_SIZE,
      canvasWidth: 400,
      canvasHeight: 800,
    });
    expect(portrait.scale).toBeCloseTo(2 / 3, 10);
    expect(portrait.translateX).toBe(200);
    expect(portrait.translateY).toBe(400);
    expect(portrait.rotation).toBe(0);

    const landscape = demoTransformForView({
      imageWidth: DEMO_IMAGE_SIZE,
      imageHeight: DEMO_IMAGE_SIZE,
      canvasWidth: 1200,
      canvasHeight: 800,
    });
    expect(landscape.scale).toBeCloseTo(4 / 3, 10);
    expect(landscape.translateX).toBe(600);
    expect(landscape.translateY).toBe(400);
  });

  it('falls back to a neutral transform before the image or canvas is measured', () => {
    expect(demoTransformForView({ imageWidth: 0, imageHeight: 0, canvasWidth: 0, canvasHeight: 0 }))
      .toEqual({ scale: 1, translateX: 0, translateY: 0, rotation: 0 });
  });
});

describe('formatDemoDistance', () => {
  it('shows one decimal below ten metres and whole metres above', () => {
    expect(formatDemoDistance(0)).toBe('0 m');
    expect(formatDemoDistance(-1)).toBe('0 m');
    expect(formatDemoDistance(Number.NaN)).toBe('0 m');
    expect(formatDemoDistance(2.34)).toBe('2.3 m');
    expect(formatDemoDistance(42.6)).toBe('43 m');
  });
});

describe('demoMapSvg', () => {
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
