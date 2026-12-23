// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  computeSimilarityTransform,
  computeAffineTransform,
  uvToGeo,
  geoToUV,
  calculateTransform,
  createGeoreference,
  computeMLSWarp,
  computeLeastSquaresSimilarityTransform,
  computeLeastSquaresAffineTransform,
  computeFoldState,
  computeReferenceLayout,
  geoDistanceToUV,
  imageDivisor,
  metersPerDegreeLon,
  lonLatToLocalMeters,
  localMetersToLonLat,
  wrapLongitude,
  planeOrigin,
  imageFramePoint,
  transformIsMirrored,
} from '../lib/transforms.js';

const METERS_PER_DEG_LAT = 111320;

// Every model exposes the same shape: a row-major 3x3 matrix plus the metric
// plane's origin and a type label. The image plane is fractional (u, v), so
// `m` maps [0,1] fractions to metres.
function expectMatrixShape(transform) {
  expect(transform.m).toHaveLength(9);
  expect(transform.m.every(Number.isFinite)).toBe(true);
  expect(transform.m[8]).toBeCloseTo(1, 12);
  expect(typeof transform.lon0).toBe('number');
  expect(typeof transform.lat0).toBe('number');
}

describe('imageDivisor', () => {
  it('is a single divisor, max(width, height), for both axes', () => {
    expect(imageDivisor(800, 600)).toBe(800);
    expect(imageDivisor(600, 800)).toBe(800);
    expect(imageDivisor(1000, 1000)).toBe(1000);
  });

  it('keeps both coordinates within [0,1] for any aspect ratio', () => {
    // A portrait image: its height exceeds its width, so dividing the
    // vertical coordinate by the width would push v above 1.
    const D = imageDivisor(400, 900);
    expect(400 / D).toBeLessThanOrEqual(1);
    expect(900 / D).toBeLessThanOrEqual(1);
    expect(900 / D).toBeCloseTo(1, 12);
  });
});

describe('imageFramePoint', () => {
  it('negates v so the canonical frame grows upward like metric north', () => {
    expect(imageFramePoint(0.25, 0.75)).toEqual({ x: 0.25, y: -0.75 });
    // v = 0 negates to -0, which toEqual does not treat as 0.
    const origin = imageFramePoint(0, 0);
    expect(origin.x).toBe(0);
    expect(origin.y).toBeCloseTo(0, 12);
  });
});

describe('computeSimilarityTransform', () => {
  it('fits scale, rotation and translation in a local metric plane', () => {
    // A 100x100 image, so D = 100 and the fractions are the pixels / 100. The
    // two points run due east along the image's top edge (constant v).
    const refs = [
      { u: 0, v: 0, lon: 10, lat: 20 },
      { u: 1, v: 0, lon: 12, lat: 20 },
    ];
    const t = computeSimilarityTransform(refs);

    expect(t.type).toBe('similarity');
    expectMatrixShape(t);
    // Origin is the midpoint of the reference points.
    expect(t.lon0).toBeCloseTo(11, 10);
    expect(t.lat0).toBeCloseTo(20, 10);

    // No projective terms in a similarity.
    expect(t.m[6]).toBe(0);
    expect(t.m[7]).toBe(0);

    // Uniform scale is metres per fraction unit. In the canonical y-up frame
    // the linear block is an orientation-preserving similarity (a rotation with
    // no reflection), so u maps to +east and v maps to -north, and the
    // determinant is positive. A correctly georeferenced map must not mirror.
    const scale = 2 * metersPerDegreeLon(20) / 1;
    expect(t.m[0]).toBeCloseTo(scale, 6);
    expect(t.m[1]).toBeCloseTo(0, 6);
    expect(t.m[3]).toBeCloseTo(0, 6);
    expect(t.m[4]).toBeCloseTo(scale, 6);
    expect(t.m[0] * t.m[4] - t.m[1] * t.m[3]).toBeGreaterThan(0);

    // Reference points map exactly onto their fractional image coordinates.
    const a = geoToUV(refs[0].lon, refs[0].lat, t);
    const b = geoToUV(refs[1].lon, refs[1].lat, t);
    expect(a.u).toBeCloseTo(0, 6);
    expect(a.v).toBeCloseTo(0, 6);
    expect(b.u).toBeCloseTo(1, 6);
    expect(b.v).toBeCloseTo(0, 6);
  });

  it('is exact for a correctly projected planar map at 45° latitude with rotation', () => {
    // Map projection: fraction -> ground metres -> degrees, about a fixed
    // origin. The ground truth is a rotated map seen with the image's y axis
    // pointing down, so it is s·R(θ)·diag(1, -1): a similarity composed with
    // the y-down reflection. Latitude 45° makes lon/lat anisotropy 1.41x,
    // which degree space cannot represent but a metric-plane fit can.
    const originLon = 8;
    const originLat = 45;
    const mPerDegLon = metersPerDegreeLon(originLat);
    const metersPerPixel = 8;
    const divisor = 1000;
    const metersPerFraction = metersPerPixel * divisor;
    const mapRotation = 25 * Math.PI / 180;
    const cos = Math.cos(mapRotation);
    const sin = Math.sin(mapRotation);

    const fracToLonLat = (u, v) => ({
      lon: originLon + metersPerFraction * (cos * u + sin * v) / mPerDegLon,
      lat: originLat + metersPerFraction * (sin * u - cos * v) / METERS_PER_DEG_LAT,
    });

    // Reference points symmetric about the map origin, so the centroid the
    // transform uses as its projection origin coincides with it.
    const refs = [
      { u: -300 / divisor, v: -200 / divisor, ...fracToLonLat(-300 / divisor, -200 / divisor) },
      { u: 300 / divisor, v: 200 / divisor, ...fracToLonLat(300 / divisor, 200 / divisor) },
    ];
    const t = computeSimilarityTransform(refs);

    // The linear block is metres-per-fraction-unit times the map rotation.
    // The fit is orientation-preserving in the canonical y-up frame, so this
    // is a plain rotation: m[0] = m[4] = s·cosθ, m[1] = -m[3] = -s·sinθ.
    expect(t.m[0]).toBeCloseTo(metersPerFraction * cos, 6);
    expect(t.m[1]).toBeCloseTo(-metersPerFraction * sin, 6);
    expect(t.m[3]).toBeCloseTo(metersPerFraction * sin, 6);
    expect(t.m[4]).toBeCloseTo(metersPerFraction * cos, 6);

    for (const [x, y] of [[0, 0], [500, -400], [-900, 700], [123, -456]]) {
      const geo = fracToLonLat(x / divisor, y / divisor);
      const img = geoToUV(geo.lon, geo.lat, t);
      expect(img.u).toBeCloseTo(x / divisor, 6);
      expect(img.v).toBeCloseTo(y / divisor, 6);
    }
  });

  it('does not mirror ground positions about the reference line', () => {
    // The regression: a north-up map with two reference points on its top
    // edge. The image y axis points down (south), so a point below the
    // reference line is south of it. An orientation-preserving fit in (u, v)
    // instead puts it the same distance NORTH, mirroring the whole map.
    const originLon = 8;
    const originLat = 45;
    const mPerDegLon = metersPerDegreeLon(originLat);
    const divisor = 1000;
    // A 1 fraction unit per 8 m map, upright (no rotation).
    const metersPerFraction = 8 * divisor;
    const fracToLonLat = (u, v) => ({
      lon: originLon + metersPerFraction * u / mPerDegLon,
      lat: originLat - metersPerFraction * v / METERS_PER_DEG_LAT,
    });

    const refs = [
      { u: 0, v: 0, ...fracToLonLat(0, 0) },
      { u: 1, v: 0, ...fracToLonLat(1, 0) },
    ];
    const t = computeSimilarityTransform(refs);

    // Below the reference line (v > 0) must be south of it.
    const below = uvToGeo(0.5, 1, t);
    expect(below.lat).toBeLessThan(refs[0].lat);
    expect(below.lat).toBeCloseTo(fracToLonLat(0.5, 1).lat, 9);

    // And the fit is exact across the whole map, not just on the line.
    for (const [u, v] of [[0.25, 0.75], [1, 1], [0, 1], [0.9, 0.1]]) {
      const geo = uvToGeo(u, v, t);
      expect(geo.lon).toBeCloseTo(fracToLonLat(u, v).lon, 9);
      expect(geo.lat).toBeCloseTo(fracToLonLat(u, v).lat, 9);
    }
  });

  it('round-trips image-to-geo then geo-to-image for arbitrary points', () => {
    const refs = [
      { u: -0.12, v: 0.08, lon: 139.69, lat: 35.68 },
      { u: 0.64, v: 0.41, lon: 139.78, lat: 35.75 },
    ];
    const t = computeSimilarityTransform(refs);
    for (const [u, v] of [[0.25, 0.125], [-0.05, 0.9], [1.0, -0.3]]) {
      const geo = uvToGeo(u, v, t);
      const img = geoToUV(geo.lon, geo.lat, t);
      expect(img.u).toBeCloseTo(u, 6);
      expect(img.v).toBeCloseTo(v, 6);
    }
  });

  it('maps the two reference points exactly', () => {
    const refs = [
      { u: 0.01, v: 0.02, lon: -73.99, lat: 40.71 },
      { u: 0.53, v: -0.09, lon: -73.95, lat: 40.75 },
    ];
    const t = computeSimilarityTransform(refs);
    for (const p of refs) {
      const img = geoToUV(p.lon, p.lat, t);
      expect(img.u).toBeCloseTo(p.u, 6);
      expect(img.v).toBeCloseTo(p.v, 6);
      const geo = uvToGeo(p.u, p.v, t);
      expect(geo.lon).toBeCloseTo(p.lon, 9);
      expect(geo.lat).toBeCloseTo(p.lat, 9);
    }
  });

  it('is invariant under a proportional rescale of the image frame', () => {
    // The motivating scenario: the same physical map photograph saved at two
    // resolutions must georeference identically. A copy at half the resolution
    // halves every pixel and the divisor D = max(width, height), so the
    // fractions — what is actually stored — are unchanged.
    const pixels = [
      { x: 120, y: 240, lon: 10, lat: 20 },
      { x: 800, y: 640, lon: 12, lat: 21 },
    ];
    const toFrac = (p, d) => ({ u: p.x / d, v: p.y / d, lon: p.lon, lat: p.lat });
    const fullRes = pixels.map((p) => toFrac(p, 1000));
    const downscaled = pixels.map((p) => toFrac({ ...p, x: p.x / 2, y: p.y / 2 }, 500));

    for (let i = 0; i < pixels.length; i++) {
      expect(downscaled[i].u).toBeCloseTo(fullRes[i].u, 12);
      expect(downscaled[i].v).toBeCloseTo(fullRes[i].v, 12);
    }

    const atFull = uvToGeo(0.5, 0.45, computeSimilarityTransform(fullRes));
    const atDown = uvToGeo(0.5, 0.45, computeSimilarityTransform(downscaled));
    expect(atDown.lon).toBeCloseTo(atFull.lon, 12);
    expect(atDown.lat).toBeCloseTo(atFull.lat, 12);
  });

  it('throws when fewer than 2 reference points', () => {
    const one = [
      { u: 0, v: 0, lon: 1, lat: 2 },
    ];
    expect(() => computeSimilarityTransform(one)).toThrow('Need at least 2 reference points');
  });

  it('throws when the two reference points coincide', () => {
    const refs = [
      { u: 0.5, v: 0.5, lon: 1, lat: 2 },
      { u: 0.5, v: 0.5, lon: 1, lat: 2 },
    ];
    expect(() => computeSimilarityTransform(refs)).toThrow('Reference points must be distinct');
  });
});

describe('metric helpers', () => {
  it('metersPerDegreeLon shrinks with latitude', () => {
    expect(metersPerDegreeLon(0)).toBeCloseTo(METERS_PER_DEG_LAT, 6);
    expect(metersPerDegreeLon(60)).toBeCloseTo(METERS_PER_DEG_LAT / 2, 3);
    expect(metersPerDegreeLon(-60)).toBeCloseTo(METERS_PER_DEG_LAT / 2, 3);
  });

  it('wrapLongitude folds any longitude into [-180, 180)', () => {
    // In-range values must come back bit-identical: the fits depend on it.
    expect(wrapLongitude(0)).toBe(0);
    expect(wrapLongitude(12.3456789)).toBe(12.3456789);
    expect(wrapLongitude(-179.9)).toBe(-179.9);
    expect(wrapLongitude(179.9)).toBe(179.9);

    expect(wrapLongitude(180)).toBe(-180);
    expect(wrapLongitude(-180)).toBe(-180);
    expect(wrapLongitude(181)).toBeCloseTo(-179, 9);
    expect(wrapLongitude(-181)).toBeCloseTo(179, 9);
    expect(wrapLongitude(360)).toBe(0);
    expect(wrapLongitude(-360)).toBe(0);
    expect(wrapLongitude(200.5)).toBeCloseTo(-159.5, 9);
    expect(wrapLongitude(540)).toBe(-180);
  });

  it('planeOrigin averages plain midpoints away from the antimeridian', () => {
    expect(planeOrigin([{ lon: 10, lat: 20 }])).toEqual({ lon0: 10, lat0: 20 });
    const origin = planeOrigin([
      { lon: 10, lat: 20 },
      { lon: 12, lat: 30 },
      { lon: 14, lat: 40 },
    ]);
    expect(origin.lon0).toBeCloseTo(12, 12);
    expect(origin.lat0).toBeCloseTo(30, 12);
    // In-range longitudes are untouched, so no rounding is introduced.
    expect(origin.lon0).toBe(12);
  });

  it('planeOrigin keeps an antimeridian-crossing map on one side of the globe', () => {
    // The naive mean of these two longitudes is 0.025, forcing a ~20,000 km
    // linearisation for points ~40 km apart.
    const origin = planeOrigin([
      { lon: 179.9, lat: 60 },
      { lon: -179.9, lat: 60 },
    ]);
    expect(Math.abs(origin.lon0)).toBe(180);
    expect(origin.lat0).toBeCloseTo(60, 12);
  });

  it('planeOrigin throws for empty input rather than returning NaN', () => {
    expect(() => planeOrigin([])).toThrow('Cannot compute a plane origin from no points');
  });

  it('projects degrees to local east/north metres about an origin', () => {
    const local = lonLatToLocalMeters(1, 1, 0, 0);
    expect(local.east).toBeCloseTo(METERS_PER_DEG_LAT, 6);
    expect(local.north).toBeCloseTo(METERS_PER_DEG_LAT, 6);

    const at60 = lonLatToLocalMeters(1, 0, 0, 60);
    expect(at60.east).toBeCloseTo(METERS_PER_DEG_LAT * Math.cos(60 * Math.PI / 180), 6);
  });

  it('localMetersToLonLat is the inverse of lonLatToLocalMeters', () => {
    const { east, north } = lonLatToLocalMeters(12.34, -56.78, 12.0, -57.0);
    const back = localMetersToLonLat(east, north, 12.0, -57.0);
    expect(back.lon).toBeCloseTo(12.34, 12);
    expect(back.lat).toBeCloseTo(-56.78, 12);
  });

  it('projects short offsets across the antimeridian without leaving the plane', () => {
    // 179.9 and -179.9 are 0.2 degrees apart, not 359.8.
    const a = lonLatToLocalMeters(179.9, 60, -180, 60);
    const b = lonLatToLocalMeters(-179.9, 60, -180, 60);
    const span = Math.hypot(a.east - b.east, a.north - b.north);
    const expected = 0.2 * metersPerDegreeLon(60);
    expect(span).toBeCloseTo(expected, 6);
    expect(span).toBeLessThan(20000);

    // And the inverse still lands on a valid longitude.
    const back = localMetersToLonLat(a.east, a.north, -180, 60);
    expect(wrapLongitude(back.lon)).toBeCloseTo(179.9, 9);
  });
});

describe('computeAffineTransform + uvToGeo', () => {
  it('maps three non-collinear points exactly', () => {
    const refs = [
      { u: 0, v: 0, lon: 1, lat: 2 },
      { u: 0.5, v: 0, lon: 3, lat: 2 },
      { u: 0, v: 0.5, lon: 1, lat: 4 },
    ];
    const t = computeAffineTransform(refs);
    expect(t.type).toBe('affine');
    expectMatrixShape(t);
    // An affine has no projective terms.
    expect(t.m[6]).toBe(0);
    expect(t.m[7]).toBe(0);
    for (const p of refs) {
      const geo = uvToGeo(p.u, p.v, t);
      expect(geo.lon).toBeCloseTo(p.lon, 6);
      expect(geo.lat).toBeCloseTo(p.lat, 6);
    }
  });

  it('is fitted in a metric plane, so it stays exact at high latitude', () => {
    // A north-up planar map at 60° latitude: the east and north metres-per-pixel
    // differ in degree space by cos(60°), which an affine fitted in degrees
    // could not represent. Coordinates are the pixels over a divisor of 1000.
    const lon0 = 8;
    const lat0 = 60;
    const divisor = 1000;
    const refs = [
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
      { x: 0, y: 1000 },
    ].map((p) => ({
      u: p.x / divisor,
      v: p.y / divisor,
      lon: lon0 + (p.x * 1) / metersPerDegreeLon(lat0),
      lat: lat0 + (p.y * 1) / METERS_PER_DEG_LAT,
    }));
    const t = computeAffineTransform(refs);
    for (const p of refs) {
      const img = geoToUV(p.lon, p.lat, t);
      expect(img.u).toBeCloseTo(p.u, 6);
      expect(img.v).toBeCloseTo(p.v, 6);
    }
  });
});

describe('antimeridian-crossing maps', () => {
  // A map spanning 0.4 degrees of longitude at 60N, centred on the date line,
  // so its corners sit at 179.8 and -179.8 and its middle is on it. Stored
  // coordinates are the pixels over a divisor of 1000.
  const lat0 = 60;
  const centreLon = 179.8;
  const pxPerDegree = 1000 / 0.4;
  const divisor = 1000;
  const toLonLat = (x, y) => ({
    lon: wrapLongitude(centreLon + x / pxPerDegree),
    lat: lat0 + y / pxPerDegree,
  });
  const corners = [[0, 0], [1000, 0], [1000, 800], [0, 800]].map(([x, y]) => ({
    u: x / divisor,
    v: y / divisor,
    ...toLonLat(x, y),
  }));

  it('spans the true 0.4 degrees rather than the long way round', () => {
    expect(corners[0].lon).toBeCloseTo(179.8, 9);
    expect(corners[1].lon).toBeCloseTo(-179.8, 9);
    expect(corners[2].lon).toBeCloseTo(-179.8, 9);
    expect(corners[3].lon).toBeCloseTo(179.8, 9);
    // Every corner is within 0.4 degrees of every other, not 359.6.
    for (const a of corners) {
      for (const b of corners) {
        expect(Math.abs(wrapLongitude(a.lon - b.lon))).toBeLessThanOrEqual(0.4 + 1e-9);
      }
    }
  });

  it('similarity spans the real ~20 km between points either side of the line', () => {
    const refs = [
      { u: 0, v: 0, lon: 179.9, lat: 60 },
      { u: 1, v: 0, lon: -179.9, lat: 60 },
    ];
    const t = computeSimilarityTransform(refs);
    expect(t.lon0).toBe(-180);
    expectMatrixShape(t);

    // Metres per fraction unit is 0.2 deg of longitude at 60N over 1 unit.
    const scale = 0.2 * metersPerDegreeLon(60) / 1;
    expect(t.m[0]).toBeCloseTo(scale, 6);

    // No 10,000 km blow-up: the fit is exact at both reference points.
    for (const p of refs) {
      const img = geoToUV(p.lon, p.lat, t);
      expect(img.u).toBeCloseTo(p.u, 6);
      expect(img.v).toBeCloseTo(p.v, 6);
    }
    const mid = uvToGeo(0.5, 0, t);
    expect(Math.abs(mid.lon)).toBe(180);
    expect(mid.lat).toBeCloseTo(60, 9);
  });

  it('affine maps the crossing corners exactly', () => {
    const t = computeAffineTransform(corners);
    expectMatrixShape(t);
    // The origin sits inside the map's 0.2-degree span, not on the far side
    // of the planet as a naive mean would put it.
    expect(Math.abs(t.lon0)).toBeGreaterThan(179.8);
    expect(Math.abs(t.lon0)).toBeLessThanOrEqual(180);
    for (const p of corners) {
      const geo = uvToGeo(p.u, p.v, t);
      expect(geo.lon).toBeCloseTo(p.lon, 9);
      expect(geo.lat).toBeCloseTo(p.lat, 9);
    }
    // Interior points land where the underlying pixel-to-degree map says,
    // with 180 wrapped back to -180.
    const interior = uvToGeo(0.5, 0.4, t);
    expect(interior.lon).toBeCloseTo(-180, 9);
    expect(interior.lat).toBeCloseTo(60.16, 9);
  });

  it('geoDistanceToUV stays finite for a point on the line', () => {
    const t = computeSimilarityTransform(corners.slice(0, 2));
    const d = geoDistanceToUV(-179.95, 60, 500, t);
    expect(Number.isFinite(d)).toBe(true);
    expect(d).toBeGreaterThan(0);
  });
});

describe('reference point validation', () => {
  const valid = [
    { u: 0, v: 0, lon: 1, lat: 2 },
    { u: 0.5, v: 0, lon: 3, lat: 2 },
    { u: 0, v: 0.5, lon: 1, lat: 4 },
    { u: 0.5, v: 0.5, lon: 3, lat: 4 },
  ];

  const fitters = [
    ['similarity', (refs) => computeSimilarityTransform(refs.slice(0, 2))],
    ['affine', (refs) => computeAffineTransform(refs.slice(0, 3))],
  ];

  it.each(fitters)('%s rejects a null coordinate', (_name, fit) => {
    // A null coordinate coerces (`null - lon0` is a number), so without a
    // guard the fit succeeds with a plausible but wrong transform.
    for (const field of ['lon', 'lat', 'u', 'v']) {
      const refs = valid.map(p => ({ ...p }));
      refs[0][field] = null;
      expect(() => fit(refs)).toThrow('Reference points must have finite coordinates');
    }
  });

  it.each(fitters)('%s rejects an undefined coordinate', (_name, fit) => {
    const refs = valid.map(p => ({ ...p }));
    delete refs[1].lon;
    expect(() => fit(refs)).toThrow('Reference points must have finite coordinates');
  });

  it.each(fitters)('%s rejects a non-numeric coordinate', (_name, fit) => {
    for (const bad of [NaN, Infinity, -Infinity, '12']) {
      const refs = valid.map(p => ({ ...p }));
      refs[1].lat = bad;
      expect(() => fit(refs)).toThrow('Reference points must have finite coordinates');
    }
  });
});

describe('geoDistanceToUV', () => {
  it('returns a positive scale-dependent distance', () => {
    const refs = [
      { u: 0, v: 0, lon: 0, lat: 0 },
      { u: 1, v: 0, lon: 0.01, lat: 0 },
    ];
    const t = computeSimilarityTransform(refs);
    const d = geoDistanceToUV(0, 0, 100, t);
    expect(d).toBeGreaterThan(0);
  });

  it('converts metres to fractional units via the transform scale', () => {
    // North-up map at the equator, 1 fraction unit per 0.01° of longitude
    // (~1113 m).
    const refs = [
      { u: 0, v: 0, lon: 0, lat: 0 },
      { u: 1, v: 0, lon: 0.01, lat: 0 },
    ];
    const t = computeSimilarityTransform(refs);
    const metersPerUnit = Math.hypot(t.m[0], t.m[3]);
    const d = geoDistanceToUV(0.004, 0.003, 500, t);
    expect(d).toBeCloseTo(500 / metersPerUnit, 6);
  });

  it('accounts for both axes so the ring is circular under map rotation', () => {
    // Same planar map as the similarity test: 45° latitude, 25° map rotation.
    // A latitude-only offset would be squashed by the lon/lat anisotropy.
    const originLon = 8;
    const originLat = 45;
    const mPerDegLon = metersPerDegreeLon(originLat);
    const metersPerPixel = 8;
    const divisor = 1000;
    const mapRotation = 25 * Math.PI / 180;
    const refs = [
      { x: -300, y: -200 },
      { x: 300, y: 200 },
    ].map(p => ({
      u: p.x / divisor,
      v: p.y / divisor,
      lon: originLon + metersPerPixel * (Math.cos(mapRotation) * p.x - Math.sin(mapRotation) * p.y) / mPerDegLon,
      lat: originLat + metersPerPixel * (Math.sin(mapRotation) * p.x + Math.cos(mapRotation) * p.y) / METERS_PER_DEG_LAT,
    }));
    const t = computeSimilarityTransform(refs);

    const expectedUnits = 500 / metersPerPixel / divisor;
    for (const [lon, lat] of [[originLon, originLat], [originLon + 0.01, originLat - 0.008], [originLon - 0.02, originLat + 0.005]]) {
      expect(geoDistanceToUV(lon, lat, 500, t)).toBeCloseTo(expectedUnits, 6);
    }

    // The metric-plane offset stays isotropic: a north-only offset measures
    // the same fractional distance as an east-only offset of the same length.
    const north = geoDistanceToUV(originLon, originLat, 500, t);
    expect(north).toBeCloseTo(expectedUnits, 6);
  });

  it('handles the affine path with both axes', () => {
    const refs = [
      { u: 0, v: 0, lon: 8, lat: 45 },
      { u: 1, v: 0, lon: 8.01, lat: 45 },
      { u: 0, v: 1, lon: 8, lat: 45.01 },
    ];
    const t = computeAffineTransform(refs);
    const d = geoDistanceToUV(8, 45, 0, t);
    expect(d).toBeCloseTo(0, 9);
    expect(geoDistanceToUV(8.005, 45.005, 500, t)).toBeGreaterThan(0);
  });

  it('works for an affine moving-least-squares warp', () => {
    const refs = [
      { u: 0, v: 0, lon: 8.00, lat: 45.00 },
      { u: 1, v: 0, lon: 8.02, lat: 45.00 },
      { u: 1, v: 0.8, lon: 8.03, lat: 45.01 },
      { u: 0, v: 1, lon: 8.00, lat: 45.02 },
    ];
    const warp = computeMLSWarp(refs);
    const d = geoDistanceToUV(8.01, 45.005, 500, warp);
    expect(d).toBeGreaterThan(0);
    expect(Number.isFinite(d)).toBe(true);
  });
});

describe('calculateTransform', () => {
  it('returns null with too few points', () => {
    expect(calculateTransform([])).toBeNull();
    expect(calculateTransform(null)).toBeNull();
    const one = [{ u: 0, v: 0, lon: 1, lat: 2 }];
    expect(calculateTransform(one)).toBeNull();
  });

  it('chooses similarity for two points and affine for three or more', () => {
    const two = [
      { u: 0, v: 0, lon: 1, lat: 2 },
      { u: 0.5, v: 0, lon: 3, lat: 2 },
    ];
    const three = [
      ...two,
      { u: 0, v: 0.5, lon: 1, lat: 4 },
    ];
    const four = [
      ...three,
      { u: 0.5, v: 0.5, lon: 3, lat: 4 },
    ];

    expect(calculateTransform(two).type).toBe('similarity');
    expect(calculateTransform(three).type).toBe('affine');
    expect(calculateTransform(four).type).toBe('affine');
  });

  it('returns a transform object directly, with no wrapper', () => {
    const two = [
      { u: 0, v: 0, lon: 1, lat: 2 },
      { u: 0.5, v: 0, lon: 3, lat: 2 },
    ];
    const result = calculateTransform(two);
    expect(result.m).toHaveLength(9);
    expect(result).not.toHaveProperty('transform');
  });
});

describe('transformIsMirrored', () => {
  // A north-up map: east grows with u, north shrinks with v. The ground truth
  // is orientation-preserving in the canonical y-up frame.
  const lon0 = 8;
  const lat0 = 45;
  const mPerDegLon = metersPerDegreeLon(lat0);
  const northUp = (u, v) => ({
    lon: lon0 + (1000 * u) / mPerDegLon,
    lat: lat0 + (-1000 * v) / METERS_PER_DEG_LAT,
  });
  // A reflected correspondence: the ground plane is mirrored about the
  // horizontal axis, which is what a swapped/misplaced reference point yields.
  const mirror = (u, v) => ({
    lon: lon0 + (1000 * u) / mPerDegLon,
    lat: lat0 + (1000 * v) / METERS_PER_DEG_LAT,
  });
  const refs = (fn, n) => Array.from({ length: n }, (_, i) => {
    const uv = [[0, 0], [1, 0], [1, 1], [0, 1]][i];
    return { u: uv[0], v: uv[1], ...fn(...uv) };
  });

  it('reports a correctly georeferenced map as not mirrored, for every model', () => {
    expect(transformIsMirrored(computeSimilarityTransform(refs(northUp, 2)))).toBe(false);
    expect(transformIsMirrored(computeAffineTransform(refs(northUp, 3)))).toBe(false);
  });

  it('detects a mirrored correspondence for the affine fit', () => {
    expect(transformIsMirrored(computeAffineTransform(refs(mirror, 3)))).toBe(true);
  });

  it('treats two points as ambiguous: a similarity cannot distinguish a reflection', () => {
    // With two points and four degrees of freedom, a reflection and a rotation
    // both fit exactly, so a mirrored 2-point set is not reported. This is why
    // the warning is only meaningful once a third point is added.
    expect(transformIsMirrored(computeSimilarityTransform(refs(mirror, 2)))).toBe(false);
  });

  it('is false for a missing transform and for a non-finite determinant', () => {
    expect(transformIsMirrored(null)).toBe(false);
    expect(transformIsMirrored(undefined)).toBe(false);
    expect(transformIsMirrored({})).toBe(false);
    // A row of zeros has determinant 0, which is not a reflection.
    expect(transformIsMirrored({ m: [0, 0, 0, 0, 0, 0, 0, 0, 1] })).toBe(false);
  });
});

describe('computeAffineTransform collinearity', () => {
  it('throws for collinear image points', () => {
    const collinear = [
      { u: 0, v: 0, lon: 1, lat: 2 },
      { u: 0.1, v: 0.1, lon: 3, lat: 4 },
      { u: 0.2, v: 0.2, lon: 5, lat: 6 },
    ];
    expect(() => computeAffineTransform(collinear)).toThrow('Points are collinear, cannot compute affine transform');
  });

  it('throws for collinear geo points', () => {
    const collinearGeo = [
      { u: 0, v: 0, lon: 1, lat: 2 },
      { u: 0.5, v: 0, lon: 3, lat: 4 },
      { u: 1, v: 0, lon: 5, lat: 6 },
    ];
    expect(() => computeAffineTransform(collinearGeo)).toThrow('Points are collinear, cannot compute affine transform');
  });

  it('throws when fewer than 3 reference points', () => {
    const two = [
      { u: 0, v: 0, lon: 1, lat: 2 },
      { u: 0.5, v: 0, lon: 3, lat: 2 },
    ];
    expect(() => computeAffineTransform(two)).toThrow('Need at least 3 reference points for affine transform');
  });
});

describe('computeAffineTransform round-trip', () => {
  it('uvToGeo then geoToUV returns the original point', () => {
    const refs = [
      { u: 0, v: 0, lon: 1, lat: 2 },
      { u: 0.5, v: 0.25, lon: 3, lat: 4 },
      { u: -0.15, v: 0.4, lon: -2, lat: 9 },
    ];
    const t = computeAffineTransform(refs);
    for (const p of refs) {
      const geo = uvToGeo(p.u, p.v, t);
      const back = geoToUV(geo.lon, geo.lat, t);
      expect(back.u).toBeCloseTo(p.u, 6);
      expect(back.v).toBeCloseTo(p.v, 6);
    }
  });
});

describe('uvToGeo and geoToUV error cases', () => {
  it('throws when inverting a singular transform', () => {
    // Rows 1 and 2 are identical, so the matrix has zero determinant.
    const singular = { m: [1, 2, 3, 1, 2, 3, 0, 0, 1], type: 'affine', lon0: 0, lat0: 0 };
    expect(() => geoToUV(0, 0, singular)).toThrow('Transform is singular');
  });

  it('throws when a point maps to infinity', () => {
    // The canonical-frame line 2x + y = 0 is where the homogeneous divisor
    // w = 0, so a matrix with that projective row maps it to infinity. With
    // y = -v that is the image-space line 2u - v = 0, so (u, v) = (1, 2).
    const projective = {
      m: [1, 0, 0, 0, 1, 0, 2, 1, 0],
      lon0: 0,
      lat0: 0,
    };
    expect(() => uvToGeo(1, 2, projective)).toThrow('Transform is singular');
    // Its inverse is singular too, since this matrix is not invertible.
    expect(() => geoToUV(-2, 1, projective)).toThrow('Transform is singular');
  });

  it('throws when the inverse maps a point to infinity', () => {
    // An invertible matrix whose projective row is (1, 1, 1): every image
    // point maps to a finite position, but the metric-space horizon east +
    // north = -1 has no finite image.
    const projective = {
      m: [1, 0, 0, 0, 1, 0, 1, 1, 1],
      lon0: 0,
      lat0: 0,
    };
    const finite = uvToGeo(0, 0, projective);
    expect(Number.isFinite(finite.lon)).toBe(true);
    expect(Number.isFinite(finite.lat)).toBe(true);

    const onHorizon = localMetersToLonLat(1, 0, projective.lon0, projective.lat0);
    expect(() => geoToUV(onHorizon.lon, onHorizon.lat, projective))
      .toThrow('Transform is singular');

    // A neighbouring point still resolves, confirming only the horizon fails.
    const nearHorizon = localMetersToLonLat(1, 0.001, projective.lon0, projective.lat0);
    const img = geoToUV(nearHorizon.lon, nearHorizon.lat, projective);
    expect(Number.isFinite(img.u)).toBe(true);
    expect(Number.isFinite(img.v)).toBe(true);
  });
});

// A ground plane at 45N and a north-up image frame, used by the MLS tests.
// Ground metres (E, N) map to image fractions via `frac`, and the ground
// coordinate is built with `toLonLat`. A 5x5 control grid spans +/- 4 km.
const MLS_LON0 = 8;
const MLS_LAT0 = 45;
const mlsToLonLat = (east, north) => localMetersToLonLat(east, north, MLS_LON0, MLS_LAT0);
const mlsFrac = (east, north) => ({ u: 0.5 + east / 10000, v: 0.5 - north / 10000 });
function mlsPoint(east, north, accuracy = null) {
  const { u, v } = mlsFrac(east, north);
  const { lon, lat } = mlsToLonLat(east, north);
  return { u, v, lon, lat, accuracy };
}
function mlsGrid() {
  const points = [];
  for (let i = -2; i <= 2; i++) {
    for (let j = -2; j <= 2; j++) {
      points.push(mlsPoint(i * 2000, j * 2000));
    }
  }
  return points;
}

// A deliberately non-projective map: a uniform ground grid whose image is
// warped by a quadratic radial term, so no single affine (let alone
// similarity) fits it. This is the metro/ski case the MLS warp exists for.
function warpedPoint(east, north) {
  const { lon, lat } = mlsToLonLat(east, north);
  const bx = east / 10000;
  const by = -north / 10000;
  const r2 = bx * bx + by * by;
  const u = 0.5 + bx + 0.15 * (bx * bx - by * by) + 0.05 * r2 * bx;
  const v = 0.5 + by + 0.15 * (2 * bx * by);
  return { u, v, lon, lat, accuracy: null };
}
function warpedGrid() {
  const points = [];
  for (let i = -2; i <= 2; i++) {
    for (let j = -2; j <= 2; j++) {
      points.push(warpedPoint(i * 2000, j * 2000));
    }
  }
  return points;
}

// A rotated affine map: the ground-to-image linear part is a rotation, so it
// is NOT symmetric. The other fixtures are axis-aligned (a diagonal/symmetric
// linear part), which cannot distinguish M = A B⁻¹ from the transposed
// M = Aᵀ B⁻¹ — this fixture can. The same rotation is what pins the sign of a
// fitted similarity: an upright map has a real `s` (b = 0), so a fit that
// returns conj(s) — a reflection — is indistinguishable from the correct one.
const ROTATED_THETA = (30 * Math.PI) / 180;
const ROTATED_SCALE = 1e-4;
function rotatedPoint(east, north, angle = ROTATED_THETA) {
  const { lon, lat } = mlsToLonLat(east, north);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  // Canonical frame q = s · R(θ) · p, then stored y-down (v = -q_y).
  const qx = ROTATED_SCALE * (c * east - s * north);
  const qy = ROTATED_SCALE * (s * east + c * north);
  return { u: 0.5 + qx, v: 0.5 - qy, lon, lat, accuracy: null };
}
function rotatedGrid(angle = ROTATED_THETA) {
  const points = [];
  for (let i = -2; i <= 2; i++) {
    for (let j = -2; j <= 2; j++) {
      points.push(rotatedPoint(i * 2000, j * 2000, angle));
    }
  }
  return points;
}

// An anisotropic affine map: the ground-to-image linear part is a rotation
// followed by a NON-uniform scale (SX != SY). A similarity fits a single
// uniform scale, so it cannot represent this map — the fixture is what
// distinguishes the affine extent from the similarity one. This is the
// stretched-scan / ski-panorama case.
const ANISOTROPIC_THETA = (20 * Math.PI) / 180;
const ANISOTROPIC_SX = 1e-4;
const ANISOTROPIC_SY = 2.5e-4;
function anisotropicPoint(east, north) {
  const { lon, lat } = mlsToLonLat(east, north);
  const c = Math.cos(ANISOTROPIC_THETA);
  const s = Math.sin(ANISOTROPIC_THETA);
  const rx = c * east - s * north;
  const ry = s * east + c * north;
  // Canonical frame q = diag(SX, SY) · R(θ) · p, stored y-down (v = -q_y).
  return { u: 0.5 + ANISOTROPIC_SX * rx, v: 0.5 - ANISOTROPIC_SY * ry, lon, lat, accuracy: null };
}
function anisotropicGrid() {
  const points = [];
  for (let i = -2; i <= 2; i++) {
    for (let j = -2; j <= 2; j++) {
      points.push(anisotropicPoint(i * 2000, j * 2000));
    }
  }
  return points;
}
// Ground-truth image->ground for the anisotropic fixture: invert
// q = diag(SX, SY)·R(θ)·p, so p = R(−θ)·diag(1/SX, 1/SY)·q. The fixture stores
// u = 0.5 + qx and v = 0.5 - qy, so qx = x - 0.5 and qy = y + 0.5 in the
// canonical frame.
function anisotropicGround(u, v) {
  const { x, y } = imageFramePoint(u, v);
  const rx = (x - 0.5) / ANISOTROPIC_SX;
  const ry = (y + 0.5) / ANISOTROPIC_SY;
  const c = Math.cos(ANISOTROPIC_THETA);
  const s = Math.sin(ANISOTROPIC_THETA);
  return { east: c * rx + s * ry, north: -s * rx + c * ry };
}

describe('computeLeastSquaresSimilarityTransform', () => {
  it('recovers the exact similarity from exactly-similarity correspondences', () => {
    const points = [
      mlsPoint(-2000, -1000),
      mlsPoint(2000, -1000),
      mlsPoint(2000, 3000),
      mlsPoint(-2000, 3000),
    ];
    const t = computeLeastSquaresSimilarityTransform(points, MLS_LON0, MLS_LAT0);
    expect(t.type).toBe('similarity');
    expect(t.m[6]).toBe(0);
    expect(t.m[7]).toBe(0);
    // The fit is exact, so every control point maps back to itself.
    for (const point of points) {
      const uv = geoToUV(point.lon, point.lat, t);
      expect(uv.u).toBeCloseTo(point.u, 9);
      expect(uv.v).toBeCloseTo(point.v, 9);
    }
  });

  it('fits a similarity exactly from three or more correspondences', () => {
    const points = [
      mlsPoint(-2000, 0),
      mlsPoint(0, 0),
      mlsPoint(2000, 0),
    ];
    const t = computeLeastSquaresSimilarityTransform(points, MLS_LON0, MLS_LAT0);
    for (const point of points) {
      const uv = geoToUV(point.lon, point.lat, t);
      expect(uv.u).toBeCloseTo(point.u, 9);
      expect(uv.v).toBeCloseTo(point.v, 9);
    }
  });

  it('recovers a rotated similarity, not its mirror', () => {
    // The other exactness fixtures are upright (b = 0), so a fit that returns
    // conj(s) — a reflection — passes them. A rotated map is the only fixture
    // that pins the sign of the fitted rotation.
    for (const angle of [0.4, -0.4, Math.PI / 2]) {
      const points = rotatedGrid(angle);
      const t = computeLeastSquaresSimilarityTransform(points, MLS_LON0, MLS_LAT0);
      for (const point of points) {
        const uv = geoToUV(point.lon, point.lat, t);
        expect(uv.u).toBeCloseTo(point.u, 9);
        expect(uv.v).toBeCloseTo(point.v, 9);
      }
    }
  });

  it('throws for fewer than two points and for coincident ground points', () => {
    expect(() => computeLeastSquaresSimilarityTransform([mlsPoint(0, 0)], MLS_LON0, MLS_LAT0))
      .toThrow('Need at least 2 reference points');
    const coincident = [
      { u: 0, v: 0, lon: MLS_LON0, lat: MLS_LAT0 },
      { u: 1, v: 1, lon: MLS_LON0, lat: MLS_LAT0 },
    ];
    expect(() => computeLeastSquaresSimilarityTransform(coincident, MLS_LON0, MLS_LAT0))
      .toThrow('Reference points must be distinct');
  });

  it('rejects non-finite coordinates', () => {
    const bad = [mlsPoint(0, 0), { u: 1, v: 0, lon: null, lat: 45 }];
    expect(() => computeLeastSquaresSimilarityTransform(bad, MLS_LON0, MLS_LAT0))
      .toThrow('Reference points must have finite coordinates');
  });

  it('throws when the image points do not vary (degenerate image spread)', () => {
    // Ground positions differ but every image point is identical, so the
    // similarity's rotation block collapses to zero.
    const points = [
      { u: 0.5, v: 0.5, lon: MLS_LON0, lat: MLS_LAT0 },
      { u: 0.5, v: 0.5, lon: MLS_LON0 + 0.01, lat: MLS_LAT0 },
      { u: 0.5, v: 0.5, lon: MLS_LON0, lat: MLS_LAT0 + 0.01 },
    ];
    expect(() => computeLeastSquaresSimilarityTransform(points, MLS_LON0, MLS_LAT0))
      .toThrow('Reference points must be distinct');
  });
});

describe('computeLeastSquaresAffineTransform', () => {
  it('requires at least three points', () => {
    expect(() => computeLeastSquaresAffineTransform([mlsPoint(0, 0), mlsPoint(1, 1)], MLS_LON0, MLS_LAT0))
      .toThrow('Need at least 3 reference points');
  });

  it('rejects non-finite coordinates', () => {
    const bad = [
      { u: 0, v: 0, lon: NaN, lat: MLS_LAT0 },
      { u: 1, v: 0, lon: MLS_LON0, lat: MLS_LAT0 },
      { u: 0, v: 1, lon: MLS_LON0, lat: MLS_LAT0 },
    ];
    expect(() => computeLeastSquaresAffineTransform(bad, MLS_LON0, MLS_LAT0))
      .toThrow('Reference points must have finite coordinates');
  });

  it('recovers an anisotropic affine map exactly', () => {
    // A similarity cannot fit this map; the affine must be exact.
    const points = anisotropicGrid();
    const t = computeLeastSquaresAffineTransform(points, MLS_LON0, MLS_LAT0);
    expect(t.type).toBe('affine');
    expectMatrixShape(t);
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1], [0.3, 0.7]]) {
      const truth = anisotropicGround(u, v);
      const { x, y } = imageFramePoint(u, v);
      expect(t.m[0] * x + t.m[1] * y + t.m[2]).toBeCloseTo(truth.east, 4);
      expect(t.m[3] * x + t.m[4] * y + t.m[5]).toBeCloseTo(truth.north, 4);
    }
  });

  it('interpolates three correspondences exactly', () => {
    // With exactly three points the least-squares affine is exactly determined,
    // so it must pass through every control point (matching computeAffineTransform
    // up to the metric origin, which each fitter chooses independently).
    const points = [mlsPoint(-2000, -1000), mlsPoint(2000, -1000), mlsPoint(500, 1500)];
    const t = computeLeastSquaresAffineTransform(points, MLS_LON0, MLS_LAT0);
    for (const point of points) {
      const geo = uvToGeo(point.u, point.v, t);
      expect(geo.lon).toBeCloseTo(point.lon, 9);
      expect(geo.lat).toBeCloseTo(point.lat, 9);
    }
  });

  it('degrades to the similarity fit for a collinear control layout', () => {
    // Collinear points leave the affine's extra DOF undetermined; the fitter
    // must return the similarity rather than a wild matrix.
    const collinear = [];
    for (let i = 0; i < 5; i++) {
      collinear.push(mlsPoint(i * 1000, i * 1000));
    }
    const t = computeLeastSquaresAffineTransform(collinear, MLS_LON0, MLS_LAT0);
    const sim = computeLeastSquaresSimilarityTransform(collinear, MLS_LON0, MLS_LAT0);
    expect(t.type).toBe('similarity');
    for (let i = 0; i < 9; i++) {
      expect(t.m[i]).toBeCloseTo(sim.m[i], 12);
    }
  });

  it('degrades to the similarity for a near-collinear control layout', () => {
    // A second point only 1 m off a 4 km line: the affine's second eigenvalue
    // is ~1e-8 of its first, so the solve would amplify GPS noise by 8 digits.
    const nearly = [mlsPoint(0, 0), mlsPoint(1000, 1000), mlsPoint(2000, 2000), mlsPoint(3000, 3000), mlsPoint(4000, 4001)];
    const t = computeLeastSquaresAffineTransform(nearly, MLS_LON0, MLS_LAT0);
    expect(t.type).toBe('similarity');
    expect(t.m.every(Number.isFinite)).toBe(true);
  });

  it('keeps the affine fit for a tight but well-shaped cluster', () => {
    // Conditioning is about shape, not size: a small square cluster is still a
    // perfectly determined affine, so the fit stays affine.
    const cluster = [mlsPoint(0, 0), mlsPoint(3, 1), mlsPoint(1, 3), mlsPoint(2, 2)];
    const t = computeLeastSquaresAffineTransform(cluster, MLS_LON0, MLS_LAT0);
    expect(t.type).toBe('affine');
    expect(t.m.every(Number.isFinite)).toBe(true);
  });
});

describe('computeMLSWarp', () => {
  it('requires at least four points', () => {
    expect(() => computeMLSWarp(mlsGrid().slice(0, 3))).toThrow('Need at least 4 reference points for an MLS warp');
  });

  it('is exact at every control point when accuracy is null (sigma = 0)', () => {
    const points = mlsGrid();
    const warp = computeMLSWarp(points, { lon0: MLS_LON0, lat0: MLS_LAT0 });
    for (const point of points) {
      const uv = warp.geoToUV(point.lon, point.lat);
      expect(uv.u).toBeCloseTo(point.u, 9);
      expect(uv.v).toBeCloseTo(point.v, 9);
    }
  });

  it('reproduces a rotated (non-symmetric) affine map between control points', () => {
    // The affine MLS must recover any affine map exactly, at interior points
    // too, not just at the control points. A rotation makes the linear part
    // non-symmetric, which is what distinguishes M = A·B⁻¹ from the transposed
    // M = Aᵀ·B⁻¹; an axis-aligned fixture cannot tell the two apart.
    const warp = computeMLSWarp(rotatedGrid(), { lon0: MLS_LON0, lat0: MLS_LAT0 });
    for (const [east, north] of [[500, 700], [-1500, 1200], [2500, -1800], [0, 0]]) {
      const expected = rotatedPoint(east, north);
      const ground = mlsToLonLat(east, north);
      const uv = warp.geoToUV(ground.lon, ground.lat);
      expect(uv.u).toBeCloseTo(expected.u, 6);
      expect(uv.v).toBeCloseTo(expected.v, 6);
    }
  });

  it('derives its own plane origin when none is supplied', () => {
    const points = mlsGrid();
    const warp = computeMLSWarp(points);
    const origin = planeOrigin(points);
    expect(warp.lon0).toBeCloseTo(origin.lon0, 12);
    expect(warp.lat0).toBeCloseTo(origin.lat0, 12);
  });

  it('round-trips an interior point through geoToUV and uvToGeo', () => {
    const warp = computeMLSWarp(mlsGrid(), { lon0: MLS_LON0, lat0: MLS_LAT0 });
    const ground = mlsToLonLat(500, 700);
    const uv = warp.geoToUV(ground.lon, ground.lat);
    const back = warp.uvToGeo(uv.u, uv.v);
    expect(back.lon).toBeCloseTo(ground.lon, 6);
    expect(back.lat).toBeCloseTo(ground.lat, 6);
  });

  it('exposes the control points it was built from', () => {
    const points = mlsGrid();
    const warp = computeMLSWarp(points, { lon0: MLS_LON0, lat0: MLS_LAT0 });
    expect(warp.points).toBe(points);
  });

  it('treats a non-finite accuracy as sigma = 0 rather than NaN', () => {
    const points = mlsGrid();
    points[12].accuracy = null;
    const warp = computeMLSWarp(points, { lon0: MLS_LON0, lat0: MLS_LAT0 });
    const uv = warp.geoToUV(points[12].lon, points[12].lat);
    expect(uv.u).toBeCloseTo(points[12].u, 9);
  });

  it('falls back to the global similarity for a singular (collinear) local fit', () => {
    // Control points along one diagonal make every local fit singular away from
    // the exact control-point hits; the warp then falls back to the extent
    // similarity rather than throwing.
    const collinear = [];
    for (let i = -2; i <= 2; i++) collinear.push(mlsPoint(i * 1000, i * 1000));
    const warp = computeMLSWarp(collinear, { lon0: MLS_LON0, lat0: MLS_LAT0 });
    const query = mlsToLonLat(500, 300);
    const uv = warp.geoToUV(query.lon, query.lat);
    expect(Number.isFinite(uv.u)).toBe(true);
    expect(Number.isFinite(uv.v)).toBe(true);
    // The fallback is the least-squares similarity evaluated at the query.
    const seed = computeLeastSquaresSimilarityTransform(collinear, MLS_LON0, MLS_LAT0);
    const expected = geoToUV(query.lon, query.lat, seed);
    expect(uv.u).toBeCloseTo(expected.u, 12);
    expect(uv.v).toBeCloseTo(expected.v, 12);
  });

  it('falls back to the global fit when the inverse cannot converge', () => {
    // The same collinear configuration: uvToGeo cannot Newton-solve, so it
    // returns the seed from the least-squares similarity instead of throwing.
    const collinear = [];
    for (let i = -2; i <= 2; i++) collinear.push(mlsPoint(i * 1000, i * 1000));
    const warp = computeMLSWarp(collinear, { lon0: MLS_LON0, lat0: MLS_LAT0 });
    const back = warp.uvToGeo(0.5, 0.5);
    expect(Number.isFinite(back.lon)).toBe(true);
    expect(Number.isFinite(back.lat)).toBe(true);
  });

  it('handles a null accuracy on every point (plain 1/d^2 MLS)', () => {
    const points = mlsGrid();
    for (const point of points) point.accuracy = null;
    const warp = computeMLSWarp(points, { lon0: MLS_LON0, lat0: MLS_LAT0 });
    const uv = warp.geoToUV(points[0].lon, points[0].lat);
    expect(uv.u).toBeCloseTo(points[0].u, 9);
  });

  it('softens a control point by its accuracy, so sigma > 0 is not pinned', () => {
    // A query exactly at a control point with a large accuracy is pulled toward
    // its neighbours: the result is not that point's image coordinate.
    const points = mlsGrid();
    points[12].accuracy = 4000;
    const warp = computeMLSWarp(points, { lon0: MLS_LON0, lat0: MLS_LAT0 });
    const uv = warp.geoToUV(points[12].lon, points[12].lat);
    const drift = Math.hypot(uv.u - points[12].u, uv.v - points[12].v);
    expect(drift).toBeGreaterThan(0);
    // Still finite and near the map, not NaN.
    expect(Number.isFinite(uv.u)).toBe(true);
  });

  it('Newton-inverts a genuinely non-projective warp', () => {
    // A quadratic radial warp (a deliberately non-projective metro/ski map):
    // the affine MLS fits it exactly at the control points, but between them
    // the map is curved, so the inverse must iterate rather than trust the
    // global similarity seed.
    const points = warpedGrid();
    const warp = computeMLSWarp(points, { lon0: MLS_LON0, lat0: MLS_LAT0 });
    for (const [east, north] of [[-3000, -3000], [-1000, 0], [500, 1500], [3000, 2500]]) {
      const ground = mlsToLonLat(east, north);
      const uv = warp.geoToUV(ground.lon, ground.lat);
      const back = warp.uvToGeo(uv.u, uv.v);
      expect(back.lon).toBeCloseTo(ground.lon, 8);
      expect(back.lat).toBeCloseTo(ground.lat, 8);
    }
  });
});

describe('computeFoldState', () => {
  it('reports a correct map as not folded with a positive minimum determinant', () => {
    const points = mlsGrid();
    const warp = computeMLSWarp(points, { lon0: MLS_LON0, lat0: MLS_LAT0 });
    const state = computeFoldState(warp.geoToUV, points, MLS_LON0, MLS_LAT0);
    expect(state.folded).toBe(false);
    expect(state.minDet).toBeGreaterThan(0);
  });

  it('reports a rotated map as not folded, even past 45 degrees', () => {
    // The determinant's sign flips with the map rotation, so an upright fixture
    // cannot tell the canonical (y-up) Jacobian from a y-down one: both read
    // positive below 45 degrees. Only a rotation past 45 degrees pins the sign,
    // where a y-down mix-up would flag a perfectly good map as folded.
    for (const angle of [Math.PI / 3, (80 * Math.PI) / 180]) {
      const points = rotatedGrid(angle);
      const warp = computeMLSWarp(points, { lon0: MLS_LON0, lat0: MLS_LAT0 });
      const state = computeFoldState(warp.geoToUV, points, MLS_LON0, MLS_LAT0);
      expect(state.folded).toBe(false);
      expect(state.minDet).toBeGreaterThan(0);
    }
  });

  it('flags a folded warp when a control point is misplaced', () => {
    const points = mlsGrid();
    // Swap the ground positions of two control points, folding the warp.
    [points[0].lon, points[6].lon] = [points[6].lon, points[0].lon];
    [points[0].lat, points[6].lat] = [points[6].lat, points[0].lat];
    const warp = computeMLSWarp(points, { lon0: MLS_LON0, lat0: MLS_LAT0 });
    const state = computeFoldState(warp.geoToUV, points, MLS_LON0, MLS_LAT0);
    expect(state.folded).toBe(true);
  });
});

describe('computeReferenceLayout', () => {
  // The three-point layout that produced a "Folded map" warning even though
  // P2 is only a few metres off the P1-P3 line: both triangles are thin, and
  // the image is far thinner than the ground.
  const THIN = [
    { u: 0.492, v: 0.559, lon: 15.964918, lat: 43.801858, accuracy: 25 },
    { u: 0.444, v: 0.333, lon: 15.965960, lat: 43.803902, accuracy: 13 },
    { u: 0.408, v: 0.104, lon: 15.966470, lat: 43.805750, accuracy: 6 },
  ];

  it('does not flag fewer than three points', () => {
    const empty = {
      nearCollinear: false,
      imageMinorToMajor: null,
      groundMinorToMajor: null,
      groundMarginSigma: null,
    };
    expect(computeReferenceLayout(null)).toEqual(empty);
    expect(computeReferenceLayout([])).toEqual(empty);
    expect(computeReferenceLayout([
      mlsPoint(-2000, -2000),
      mlsPoint(2000, 2000),
    ])).toEqual(empty);
  });

  it('flags the thin three-point layout that flipped the affine determinant', () => {
    const layout = computeReferenceLayout(THIN);
    expect(layout.nearCollinear).toBe(true);
    expect(layout.imageMinorToMajor).toBeLessThan(0.01);
    expect(layout.groundMinorToMajor).toBeLessThan(0.01);
    // The GPS area margin is also under one sigma for this layout.
    expect(layout.groundMarginSigma).toBeLessThan(1.1);
  });

  it('checks the ground plane as well as the image plane', () => {
    // Image spread widely, ground points on a line: the affine is singular
    // even though the user's clicks look well spread on the map.
    const imageSpread = [
      { u: 0.1, v: 0.1, lon: 0, lat: 0 },
      { u: 0.9, v: 0.1, lon: 0.01, lat: 0.01 },
      { u: 0.1, v: 0.9, lon: 0.02, lat: 0.02 },
    ];
    const layout = computeReferenceLayout(imageSpread);
    expect(layout.imageMinorToMajor).toBeGreaterThan(0.01);
    expect(layout.groundMinorToMajor).toBeLessThan(0.01);
    expect(layout.nearCollinear).toBe(true);
    expect(layout.groundMarginSigma).toBeNull();

    // Ground spread widely, image points on a line: the same problem, now
    // caused by the clicks rather than the GPS fixes.
    const groundSpread = [
      { u: 0.1, v: 0.5, lon: 0, lat: 0 },
      { u: 0.5, v: 0.5, lon: 0.01, lat: 0 },
      { u: 0.9, v: 0.5, lon: 0, lat: 0.01 },
    ];
    const mirrored = computeReferenceLayout(groundSpread);
    expect(mirrored.imageMinorToMajor).toBeLessThan(0.01);
    expect(mirrored.groundMinorToMajor).toBeGreaterThan(0.01);
    expect(mirrored.nearCollinear).toBe(true);
  });

  it('does not flag a well-spread layout', () => {
    const layout = computeReferenceLayout([
      mlsPoint(-2000, -2000),
      mlsPoint(2000, -2000),
      mlsPoint(-2000, 2000),
    ]);
    expect(layout.nearCollinear).toBe(false);
    expect(layout.imageMinorToMajor).toBeGreaterThan(0.01);
    expect(layout.groundMinorToMajor).toBeGreaterThan(0.01);
    expect(layout.groundMarginSigma).toBeNull();
  });

  it('flags a spread layout that is ambiguous at the reported accuracy', () => {
    // A well-shaped triangle (the geometric ratio is far above 1%), but the
    // GPS fixes are coarse relative to the triangle, so the orientation is
    // only two sigma from collinear. This is the case the percentage rule
    // cannot see.
    const coarse = [
      mlsPoint(-2000, -2000, 1000),
      mlsPoint(2000, -2000, 1000),
      mlsPoint(-2000, 2000, 1000),
    ];
    const layout = computeReferenceLayout(coarse);
    expect(layout.imageMinorToMajor).toBeGreaterThan(0.01);
    expect(layout.groundMinorToMajor).toBeGreaterThan(0.01);
    expect(layout.groundMarginSigma).toBeCloseTo(2, 1);
    expect(layout.nearCollinear).toBe(true);
  });

  it('uses the thin-direction spread for 4+ points', () => {
    // An 8:1 rectangle: the geometric ratio is above 1%, but the 500 m total
    // thin-direction spread is only 2.5 sigma against the 200 m fixes.
    const rectangle = [
      mlsPoint(-2000, -250, 200),
      mlsPoint(2000, -250, 200),
      mlsPoint(2000, 250, 200),
      mlsPoint(-2000, 250, 200),
    ];
    const layout = computeReferenceLayout(rectangle);
    expect(layout.imageMinorToMajor).toBeGreaterThan(0.01);
    expect(layout.groundMinorToMajor).toBeGreaterThan(0.01);
    expect(layout.groundMarginSigma).toBeCloseTo(2.5, 1);
    expect(layout.nearCollinear).toBe(true);

    const wide = mlsGrid().map((point) => ({ ...point, accuracy: 10 }));
    const wideLayout = computeReferenceLayout(wide);
    expect(wideLayout.groundMarginSigma).toBeGreaterThan(3);
    expect(wideLayout.nearCollinear).toBe(false);
  });

  it('does not lower the margin when a point adds no perpendicular spread', () => {
    // A point on the band's centreline adds no orientation information, so the
    // fitted slope's uncertainty is unchanged and the margin must be too.
    const rectangle = [
      mlsPoint(-2000, -250, 200),
      mlsPoint(2000, -250, 200),
      mlsPoint(2000, 250, 200),
      mlsPoint(-2000, 250, 200),
    ];
    const withCentre = [...rectangle, mlsPoint(0, 0, 200)];
    const before = computeReferenceLayout(rectangle);
    const after = computeReferenceLayout(withCentre);
    expect(after.groundMarginSigma).toBeCloseTo(before.groundMarginSigma, 10);
  });

  it('falls back to the geometric ratio when accuracies are missing or zero', () => {
    const spread = [
      mlsPoint(-2000, -2000),
      mlsPoint(2000, -2000),
      mlsPoint(-2000, 2000),
    ];
    const missing = computeReferenceLayout(spread);
    expect(missing.groundMarginSigma).toBeNull();
    expect(missing.nearCollinear).toBe(false);

    // One missing accuracy is enough to skip the sigma test; a zero-valued
    // accuracy would otherwise look like a perfect fix.
    const mixed = computeReferenceLayout([
      { ...spread[0], accuracy: 1e9 },
      { ...spread[1], accuracy: null },
      spread[2],
    ]);
    expect(mixed.groundMarginSigma).toBeNull();
    expect(mixed.nearCollinear).toBe(false);

    const zero = computeReferenceLayout([
      { ...spread[0], accuracy: 0 },
      { ...spread[1], accuracy: 0 },
      { ...spread[2], accuracy: 0 },
    ]);
    expect(zero.groundMarginSigma).toBeNull();
    expect(zero.nearCollinear).toBe(false);

    const zero4 = computeReferenceLayout([
      mlsPoint(-2000, -500, 0),
      mlsPoint(2000, -500, 0),
      mlsPoint(2000, 500, 0),
      mlsPoint(-2000, 500, 0),
    ]);
    expect(zero4.groundMarginSigma).toBeNull();
    expect(zero4.nearCollinear).toBe(false);
  });

  it('treats coincident points as collinear rather than dividing by zero', () => {
    const coincident = [
      { u: 0.5, v: 0.5, lon: 0, lat: 0 },
      { u: 0.5, v: 0.5, lon: 0, lat: 0 },
      { u: 0.5, v: 0.5, lon: 0, lat: 0 },
    ];
    const layout = computeReferenceLayout(coincident);
    expect(layout.nearCollinear).toBe(true);
    expect(layout.imageMinorToMajor).toBe(0);
    expect(layout.groundMinorToMajor).toBe(0);
    expect(layout.groundMarginSigma).toBeNull();
  });

  it('rejects non-finite coordinates', () => {
    const bad = THIN.map((point, index) =>
      index === 1 ? { ...point, lon: NaN } : point);
    expect(() => computeReferenceLayout(bad))
      .toThrow('Reference points must have finite coordinates');
  });
});

describe('createGeoreference', () => {
  it('returns null with fewer than two points', () => {
    expect(createGeoreference([])).toBeNull();
    expect(createGeoreference(null)).toBeNull();
  });

  it('follows the model ladder: 2 similarity, 3 affine, 4+ mls', () => {
    const corners = [
      mlsPoint(-2000, -2000),
      mlsPoint(2000, -2000),
      mlsPoint(-2000, 2000),
      mlsPoint(2000, 2000),
      mlsPoint(0, 0),
    ];
    expect(createGeoreference(corners.slice(0, 2)).type).toBe('similarity');
    expect(createGeoreference(corners.slice(0, 3)).type).toBe('affine');
    expect(createGeoreference(corners.slice(0, 4)).type).toBe('mls');
    expect(createGeoreference(corners.slice(0, 5)).type).toBe('mls');
  });

  it('wraps a matrix model with a matrix extent and the mirrored fold check', () => {
    const points = [mlsPoint(-2000, -2000), mlsPoint(2000, -2000), mlsPoint(-2000, 2000)];
    const georef = createGeoreference(points);
    expect(georef.extentTransform.m).toHaveLength(9);
    expect(georef.extentTransform.type).toBe('affine');
    expect(georef.isFolded()).toBe(false);
    // The warp methods agree with the matrix implementation.
    const direct = geoToUV(points[0].lon, points[0].lat, georef.extentTransform);
    const viaGeoref = georef.geoToUV(points[0].lon, points[0].lat);
    expect(viaGeoref.u).toBeCloseTo(direct.u, 12);
    const geoDirect = uvToGeo(points[0].u, points[0].v, georef.extentTransform);
    const geoVia = georef.uvToGeo(points[0].u, points[0].v);
    expect(geoVia.lon).toBeCloseTo(geoDirect.lon, 12);
    expect(geoVia.lat).toBeCloseTo(geoDirect.lat, 12);
  });

  it('exposes the near-collinear layout on the georeference', () => {
    const thin = createGeoreference([
      { u: 0.492, v: 0.559, lon: 15.964918, lat: 43.801858, accuracy: 25 },
      { u: 0.444, v: 0.333, lon: 15.965960, lat: 43.803902, accuracy: 13 },
      { u: 0.408, v: 0.104, lon: 15.966470, lat: 43.805750, accuracy: 6 },
    ]);
    expect(thin.isNearCollinear()).toBe(true);
    expect(thin.layout.imageMinorToMajor).toBeLessThan(0.01);
    expect(thin.layout.groundMarginSigma).toBeLessThan(3);

    const spread = createGeoreference([
      mlsPoint(-2000, -2000),
      mlsPoint(2000, -2000),
      mlsPoint(-2000, 2000),
    ]);
    expect(spread.isNearCollinear()).toBe(false);

    const two = createGeoreference([mlsPoint(-2000, -2000), mlsPoint(2000, 2000)]);
    expect(two.isNearCollinear()).toBe(false);
    expect(two.layout.imageMinorToMajor).toBeNull();
  });

  it('uses a least-squares affine extent for an MLS map', () => {
    const points = mlsGrid();
    const georef = createGeoreference(points);
    expect(georef.type).toBe('mls');
    expect(georef.extentTransform.type).toBe('affine');
    expect(georef.isFolded()).toBe(false);
    expect(georef.isNearCollinear()).toBe(false);
    // Exact at a control point through the closure.
    const uv = georef.geoToUV(points[0].lon, points[0].lat);
    expect(uv.u).toBeCloseTo(points[0].u, 9);
  });

  it('projects the image corners to the true footprint of an anisotropic map', () => {
    // The footprint is what the landing page classifies and badges against, so
    // a similarity extent — which forces one uniform scale — bakes an
    // anisotropic map's scale difference into the bounds. The affine extent
    // must recover the true footprint where a similarity cannot.
    const points = anisotropicGrid();
    const georef = createGeoreference(points);
    expect(georef.extentTransform.type).toBe('affine');
    const { m } = georef.extentTransform;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const truth = anisotropicGround(u, v);
      const { x, y } = imageFramePoint(u, v);
      expect(m[0] * x + m[1] * y + m[2]).toBeCloseTo(truth.east, 4);
      expect(m[3] * x + m[4] * y + m[5]).toBeCloseTo(truth.north, 4);
    }
  });

  it('projects the image corners to the true footprint of a rotated map', () => {
    // The extent is what the landing page classifies and badges against, so a
    // sign error in the similarity fit shows up here as a footprint that is
    // reflected about the map centre. The upright extent test above cannot see
    // it, because a reflection fixes an upright map.
    const points = rotatedGrid(ROTATED_THETA);
    const georef = createGeoreference(points);
    const { m } = georef.extentTransform;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const { x, y } = imageFramePoint(u, v);
      // Ground truth: the fixture is q = t + ROTATED_SCALE·R(θ)·p in the
      // canonical frame, so p = R(−θ)·(q − t)/ROTATED_SCALE.
      const qx = x - 0.5;
      const qy = y + 0.5;
      const cos = Math.cos(ROTATED_THETA);
      const sin = Math.sin(ROTATED_THETA);
      const east = (cos * qx + sin * qy) / ROTATED_SCALE;
      const north = (-sin * qx + cos * qy) / ROTATED_SCALE;
      expect(m[0] * x + m[1] * y + m[2]).toBeCloseTo(east, 3);
      expect(m[3] * x + m[4] * y + m[5]).toBeCloseTo(north, 3);
    }
  });

  it('reports a folded MLS map through isFolded', () => {
    const points = mlsGrid();
    [points[0].lon, points[6].lon] = [points[6].lon, points[0].lon];
    [points[0].lat, points[6].lat] = [points[6].lat, points[0].lat];
    const georef = createGeoreference(points);
    expect(georef.isFolded()).toBe(true);
  });

  it('routes the module-level uvToGeo/geoToUV through a georeference', () => {
    const points = mlsGrid();
    const georef = createGeoreference(points);
    const uv = geoToUV(points[3].lon, points[3].lat, georef);
    expect(uv.u).toBeCloseTo(points[3].u, 9);
    const geo = uvToGeo(points[3].u, points[3].v, georef);
    expect(geo.lon).toBeCloseTo(points[3].lon, 6);
    expect(geo.lat).toBeCloseTo(points[3].lat, 6);
  });

  it('propagates a singular matrix model error', () => {
    const coincident = [
      { u: 0, v: 0, lon: MLS_LON0, lat: MLS_LAT0 },
      { u: 1, v: 1, lon: MLS_LON0, lat: MLS_LAT0 },
    ];
    expect(() => createGeoreference(coincident))
      .toThrow('Reference points must be distinct');
  });
});