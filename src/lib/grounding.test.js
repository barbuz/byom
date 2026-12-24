// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createGeoreference } from './transforms.js';
import {
  GROUNDING_STACK_BREAKPOINT,
  STACKED_PANEL_SHARE,
  draftCandidatePoints,
  groundingInitialView,
  groundingLayout,
  groundingViewport,
  predictedGround,
  predictedImage,
} from './grounding.js';

const W = 800;
const H = 600;
const POINTS = [
  { id: 1, u: 0, v: 0, lon: 8.0, lat: 47.0 },
  { id: 2, u: 1, v: 0, lon: 8.01, lat: 47.0 },
  { id: 3, u: 0, v: 0.75, lon: 8.0, lat: 46.99 },
];
const georeference = createGeoreference(POINTS);

describe('grounding predictions', () => {
  it('predicts where an image point lands', () => {
    const predicted = predictedGround(georeference, 0, 0);
    expect(predicted.lat).toBeCloseTo(47.0, 9);
    expect(predicted.lon).toBeCloseTo(8.0, 9);
  });

  it('returns null without a fit or finite image coordinates', () => {
    expect(predictedGround(null, 0, 0)).toBeNull();
    expect(predictedGround(georeference, NaN, 0)).toBeNull();
    expect(predictedGround(georeference, 0, Infinity)).toBeNull();
  });

  it('returns null when the fit cannot evaluate the point', () => {
    const broken = {
      geoToUV: () => ({ u: 0, v: 0 }),
      uvToGeo: () => { throw new Error('singular'); },
    };
    expect(predictedGround(broken, 0, 0)).toBeNull();
  });

  it('projects a ground position back onto the photo', () => {
    const predicted = predictedImage(georeference, 47.0, 8.0);
    expect(predicted.u).toBeCloseTo(0, 9);
    expect(predicted.v).toBeCloseTo(0, 9);
  });

  it('returns null without a fit or finite ground coordinates', () => {
    expect(predictedImage(null, 47, 8)).toBeNull();
    expect(predictedImage(georeference, NaN, 8)).toBeNull();
    expect(predictedImage(georeference, 47, Infinity)).toBeNull();
  });

  it('returns null when the inverse fit cannot evaluate the point', () => {
    const broken = {
      geoToUV: () => { throw new Error('singular'); },
      uvToGeo: () => ({ lat: 0, lon: 0 }),
    };
    expect(predictedImage(broken, 47, 8)).toBeNull();
  });
});

describe('grounding initial view', () => {
  it('starts an edit at the point being fixed', () => {
    expect(groundingInitialView({
      activePoint: { mode: 'edit', lat: 40, lon: -74 },
    })).toEqual({ center: [-74, 40], zoom: 16 });
  });

  it('ignores an edit point without a finite ground position', () => {
    expect(groundingInitialView({
      activePoint: { mode: 'edit', lat: null, lon: null },
      userPosition: { latitude: 41, longitude: -73 },
    })).toEqual({ center: [-73, 41], zoom: 15 });
  });

  it('opens a fitted map on its footprint', () => {
    const view = groundingInitialView({
      geoTransform: georeference,
      imageWidth: W,
      imageHeight: H,
    });
    expect(view.bounds[0][0]).toBeCloseTo(8.0, 9);
    expect(view.bounds[0][1]).toBeCloseTo(46.99, 9);
    expect(view.bounds[1][0]).toBeCloseTo(8.01, 9);
    expect(view.bounds[1][1]).toBeCloseTo(47.0, 9);
  });

  it('falls back to the known points when there is no fit', () => {
    expect(groundingInitialView({
      referencePoints: [
        { lat: 40, lon: -74 },
        { lat: 41, lon: -73 },
      ],
    })).toEqual({ bounds: [[-74, 40], [-73, 41]] });
  });

  it('centres on a single known point', () => {
    expect(groundingInitialView({
      referencePoints: [{ lat: 40, lon: -74 }],
    })).toEqual({ center: [-74, 40], zoom: 15 });
  });

  it('centres on the live fix when nothing else is known', () => {
    expect(groundingInitialView({
      userPosition: { latitude: 41, longitude: -73 },
    })).toEqual({ center: [-73, 41], zoom: 15 });
  });

  it('starts at the world when there is nothing to go on', () => {
    expect(groundingInitialView()).toEqual({ center: [0, 0], zoom: 2 });
  });
});

describe('grounding draft candidates', () => {
  const draft = { u: 0.5, v: 0.5, lat: 47.005, lon: 8.005 };

  it('returns the stored set unchanged without a draft', () => {
    expect(draftCandidatePoints(POINTS, null, null)).toBe(POINTS);
  });

  it('appends an add', () => {
    const candidate = draftCandidatePoints(POINTS, { mode: 'add' }, draft);
    expect(candidate).toHaveLength(POINTS.length + 1);
    expect(candidate[candidate.length - 1]).toEqual({
      u: 0.5,
      v: 0.5,
      lat: 47.005,
      lon: 8.005,
      accuracy: null,
    });
  });

  it('replaces both halves of an edit', () => {
    const candidate = draftCandidatePoints(
      POINTS,
      { mode: 'edit', id: 2 },
      draft,
    );
    expect(candidate).toHaveLength(POINTS.length);
    expect(candidate[1]).toMatchObject({
      id: 2,
      u: 0.5,
      v: 0.5,
      lat: 47.005,
      lon: 8.005,
      accuracy: null,
    });
    // The other points are untouched.
    expect(candidate[0]).toBe(POINTS[0]);
  });

  it('appends when the point has no stored id', () => {
    const candidate = draftCandidatePoints(POINTS, { mode: 'edit', id: null }, draft);
    expect(candidate).toHaveLength(POINTS.length + 1);
  });
});

describe('grounding viewport', () => {
  it('gives the photo the left 52% in the side-by-side layout', () => {
    expect(groundingViewport({ canvasWidth: 1000, canvasHeight: 800, layout: 'side' }))
      .toEqual({ x: 0, y: 0, width: 520, height: 800 });
  });

  it('gives the photo everything above the stacked panel', () => {
    expect(groundingViewport({ canvasWidth: 1000, canvasHeight: 800, layout: 'stacked' }))
      .toEqual({ x: 0, y: 0, width: 1000, height: 800 * (1 - STACKED_PANEL_SHARE) });
  });

  it('is the only place the stacked share is written down', () => {
    expect(STACKED_PANEL_SHARE).toBe(0.58);
  });

  it('keeps the stacked map and photo within a few percent of each other', () => {
    // The footer is a fixed cost inside the panel, so the share is not the
    // pane ratio: at 58% of an 812 px viewport the map is 471 - 108 = 363 px
    // against the photo's 341 px.
    const canvasHeight = 812;
    const panel = canvasHeight * STACKED_PANEL_SHARE;
    const map = panel - 108;
    const photo = canvasHeight - panel;

    expect(Math.abs(map - photo)).toBeLessThan(0.1 * photo);
  });

  it('never returns a zero dimension', () => {
    expect(groundingViewport({ canvasWidth: 0, canvasHeight: 0 }))
      .toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });

  it('exposes the stacking breakpoint used by the panel CSS', () => {
    expect(GROUNDING_STACK_BREAKPOINT).toBe(760);
  });
});

describe('grounding layout', () => {
  it('stacks a narrow portrait viewport', () => {
    expect(groundingLayout({ canvasWidth: 375, canvasHeight: 812 })).toBe('stacked');
    expect(groundingLayout({ canvasWidth: 320, canvasHeight: 480 })).toBe('stacked');
  });

  it('keeps the side-by-side split on a wide viewport', () => {
    expect(groundingLayout({ canvasWidth: 1000, canvasHeight: 800 })).toBe('side');
    expect(groundingLayout({ canvasWidth: 768, canvasHeight: 1024 })).toBe('side');
  });

  it('keeps the side-by-side split on a landscape phone', () => {
    // 667x375 is an iPhone SE in landscape: a stacked panel would leave the map
    // a strip, and there is width enough for two columns.
    expect(groundingLayout({ canvasWidth: 667, canvasHeight: 375 })).toBe('side');
    expect(groundingLayout({ canvasWidth: 812, canvasHeight: 375 })).toBe('side');
  });

  it('falls back to side before the canvas is measured', () => {
    expect(groundingLayout()).toBe('side');
    expect(groundingLayout({ canvasWidth: 0, canvasHeight: 0 })).toBe('side');
  });
});
