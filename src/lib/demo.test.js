import { describe, it, expect } from 'vitest';
import {
  DEMO_EXTENT_M,
  DEMO_IMAGE_SIZE,
  createDemoMapUrl,
  createDemoReferencePoints,
  demoMapSvg,
  demoTransformForView,
  demoViewMeters,
  formatDemoDistance,
} from './demo.js';
import { createGeoreference, uvToGeo } from './transforms.js';

describe('demoViewMeters', () => {
  it('shows half of the drawing, clamped to a readable range', () => {
    expect(demoViewMeters(150)).toBe(75);
    expect(demoViewMeters(90)).toBe(50);
    expect(demoViewMeters(300)).toBe(80);
  });
});

describe('createDemoReferencePoints', () => {
  it('places the user at the centre of the drawing', () => {
    const lat = 45.123456;
    const lon = 7.654321;
    const points = createDemoReferencePoints(lat, lon);
    const geo = createGeoreference(points);
    const centre = uvToGeo(0.5, 0.5, geo);

    expect(centre.lat).toBeCloseTo(lat, 6);
    expect(centre.lon).toBeCloseTo(lon, 6);
  });

  it('keeps the reference points on their image fractions and on opposite sides', () => {
    const points = createDemoReferencePoints(45, 7);
    expect(points).toHaveLength(2);
    expect(points.map(({ u, v }) => ({ u, v }))).toEqual([
      { u: 0.4, v: 0.65 },
      { u: 0.6, v: 0.35 },
    ]);
    // Point 1 is south-west of the centre, point 2 north-east.
    expect(points[0].lat).toBeLessThan(45);
    expect(points[0].lon).toBeLessThan(7);
    expect(points[1].lat).toBeGreaterThan(45);
    expect(points[1].lon).toBeGreaterThan(7);
    expect(points[0].accuracy).toBeNull();
  });

  it('respects a custom ground extent', () => {
    const wide = createDemoReferencePoints(0, 0, 300);
    const narrow = createDemoReferencePoints(0, 0, 100);
    const wideGeo = createGeoreference(wide);
    const narrowGeo = createGeoreference(narrow);
    const wideEast = uvToGeo(1, 0.5, wideGeo).lon - uvToGeo(0.5, 0.5, wideGeo).lon;
    const narrowEast = uvToGeo(1, 0.5, narrowGeo).lon - uvToGeo(0.5, 0.5, narrowGeo).lon;
    expect(wideEast).toBeGreaterThan(narrowEast * 2.5);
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
