/**
 * Coordinate transformation utilities for BYOM.
 *
 * Similarity and affine map image coordinates to local east/north metres and
 * share the same homogeneous 3x3 matrix representation, so callers only ever
 * hold one shape: the fitted matrix, its type label, and the metric plane's
 * origin. Ground distance per degree varies with latitude, so a fit is only
 * isotropic in that metric plane; every model is therefore fitted there.
 *
 * Image coordinates are stored and fitted as fractions of a single divisor,
 * `u = imageX / D` and `v = imageY / D` with `D = max(imageWidth, imageHeight)`.
 * A single divisor makes the image-to-fraction change of coordinates a
 * similarity of the plane, so a similarity fitted on (u, v) is still a
 * similarity in metres; per-axis scaling would turn it into an ellipse unless
 * the image is square. It also keeps both coordinates within [0, 1] for any
 * aspect ratio, and separates metres-per-fraction from the image resolution.
 *
 * Fitting and projection both use one canonical image frame, `x = u`,
 * `y = -v`, so `y` grows upward like the metric `north` axis. Stored `v` is
 * still y-down (canvas/screen convention); the flip happens here, once, at the
 * transform boundary. This matters for orientation: the map image is an
 * orientation-reversing view of the ground (its y axis points the other way),
 * so fitting in the raw `(u, v)` frame would either mirror a similarity or push
 * the reflection into the affine coefficients, leaving no uniform
 * way to tell a correct fit from a reflected one. In the canonical frame a
 * correctly georeferenced map always has a positive determinant, and a negative
 * one unambiguously means the correspondences are mirrored, which
 * `transformIsMirrored` reports (see the docs on it).
 *
 * Matrix layout is row-major, mapping canonical image coordinates `(x, y)` to
 * local east/north metres:
 *   [m0 m1 m2]
 *   [m3 m4 m5]
 *   [m6 m7 m8]
 * with m6/m7 zero for both models.
 */

/**
 * Fitter failures. They are exported so the UI can translate one by matching
 * its exact text: fitting stays pure and never reads the UI language.
 */
export const FIT_ERRORS = {
  NO_ORIGIN: 'Cannot compute a plane origin from no points',
  NON_FINITE: 'Reference points must have finite coordinates',
  NEED_TWO: 'Need at least 2 reference points',
  NEED_THREE_AFFINE: 'Need at least 3 reference points for affine transform',
  NEED_THREE: 'Need at least 3 reference points',
  NEED_FOUR_MLS: 'Need at least 4 reference points for an MLS warp',
  DISTINCT: 'Reference points must be distinct',
  COLLINEAR: 'Points are collinear, cannot compute affine transform',
  SINGULAR: 'Transform is singular',
};

// Mean metres per degree of latitude, adequate for a local planar fit.
const METERS_PER_DEG_LAT = 111320;
const DEG_TO_RAD = Math.PI / 180;
const PIVOT_EPSILON = 1e-12;
const HALF_TURN = 180;
const FULL_TURN = 360;

// Moving-least-squares (MLS) warp constants. The grid and step are fixed, not
// tuned, so the fold test stays a sign check rather than a threshold.
const MLS_NEWTON_ITERATIONS = 20;
const MLS_NEWTON_TOLERANCE = 1e-9;
const FOLD_GRID_SIZE = 48;
const FOLD_GRID_PADDING = 0.1;
const FOLD_STEP = 1e-3;

// A layout is flagged when its minor/major variance ratio is under
// NEAR_COLLINEAR_RATIO (a shape floor that always applies), or when its
// orientation is under NEAR_COLLINEAR_SIGMA standard deviations from collinear
// given the reported GPS accuracies (a signal-to-noise test, used when every
// point has an accuracy). The ratio is scale-free: 0 on a line, 1 for an
// isotropic cloud. This is a user-facing warning, not the affine fitter's
// singularity guard, which uses a much smaller 1e-4 on det/trace².
const NEAR_COLLINEAR_RATIO = 0.01;
const NEAR_COLLINEAR_SIGMA = 3;

/**
 * Metres spanned by one degree of longitude at the given latitude.
 * @param {number} lat
 * @returns {number}
 */
export function metersPerDegreeLon(lat) {
  return METERS_PER_DEG_LAT * Math.cos(lat * DEG_TO_RAD);
}

/**
 * Wrap a longitude (or a longitude difference) into [-180, 180). Longitudes
 * are cyclic, so a naive linearisation of a map crossing the antimeridian
 * spans ~20,000 km for neighbouring points.
 * @param {number} lon
 * @returns {number}
 */
export function wrapLongitude(lon) {
  // Short-circuit in-range values: the modulo below is exact for them but
  // rounds at a magnitude of 180, which would perturb every ordinary fit.
  if (lon >= -HALF_TURN && lon < HALF_TURN) {
    return lon;
  }
  return ((lon + HALF_TURN) % FULL_TURN + FULL_TURN) % FULL_TURN - HALF_TURN;
}

/**
 * Project (lon, lat) into a local east/north metre plane about an origin.
 * One degree of longitude spans less ground than one degree of latitude, so
 * fitting in raw degree space is anisotropic and cannot be a similarity.
 * @param {number} lon
 * @param {number} lat
 * @param {number} lon0 - Origin longitude
 * @param {number} lat0 - Origin latitude
 * @returns {Object} {east, north} in metres
 */
export function lonLatToLocalMeters(lon, lat, lon0, lat0) {
  return {
    east: wrapLongitude(lon - lon0) * metersPerDegreeLon(lat0),
    north: (lat - lat0) * METERS_PER_DEG_LAT,
  };
}

/**
 * Inverse of lonLatToLocalMeters.
 * @param {number} east
 * @param {number} north
 * @param {number} lon0 - Origin longitude
 * @param {number} lat0 - Origin latitude
 * @returns {Object} {lon, lat} in degrees
 */
export function localMetersToLonLat(east, north, lon0, lat0) {
  return {
    lon: wrapLongitude(lon0 + east / metersPerDegreeLon(lat0)),
    lat: lat0 + north / METERS_PER_DEG_LAT,
  };
}

/**
 * Map a stored fractional image coordinate to the canonical fitting frame:
 * `x = u`, `y = -v`. Stored `v` grows downward (canvas convention), so
 * negating it makes `y` grow upward, the same way as metric north. Doing this
 * once at the transform boundary lets every model fit an orientation-preserving
 * map and makes a mirrored correspondence detectable as a sign flip (see
 * `transformIsMirrored`).
 * @param {number} u - Fractional image x
 * @param {number} v - Fractional image y (y-down)
 * @returns {Object} {x, y} in the canonical y-up frame
 */
export function imageFramePoint(u, v) {
  return { x: u, y: -v };
}

/**
 * Inverse of imageFramePoint: recover the stored y-down fractions from a point
 * in the canonical frame.
 * @param {number} x
 * @param {number} y
 * @returns {Object} {u, v} with v y-down
 */
function imageFrameToUV(x, y) {
  return { u: x, v: -y };
}

/**
 * Determinant of a row-major 3x3 matrix, used to check orientation. For an
 * affine map of the plane it is the signed factor by which the transform
 * scales oriented area.
 * @param {Array<number>} m
 * @returns {number}
 */
function matrixDeterminant(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  return a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
}

/**
 * Whether a fitted transform mirrors the map. Fits are made in the canonical
 * y-up image frame (`x = u`, `y = -v`), where a correctly georeferenced map
 * preserves orientation, so its linear block has a positive determinant. A
 * negative determinant means the image-to-ground correspondence reverses
 * orientation — a reflection — which almost always means at least one reference
 * point has the wrong ground position (e.g. two points swapped, or a coordinate
 * typed into the wrong field). Maps are not generally mirrored, so this is worth
 * surfacing as a likely error rather than rendering silently.
 *
 * @param {Object|null} transform - Transform object {m, type, lon0, lat0}
 * @returns {boolean}
 */
export function transformIsMirrored(transform) {
  if (!transform || !transform.m) return false;
  const determinant = matrixDeterminant(transform.m);
  return Number.isFinite(determinant) && determinant < 0;
}

/**
 * Invert a row-major 3x3 matrix via its adjugate.
 * @param {Array<number>} m
 * @returns {Array<number>|null} Inverse, or null when singular.
 */
export function invertMatrix(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const c11 = e * i - f * h;
  const c12 = -(d * i - f * g);
  const c13 = d * h - e * g;
  const determinant = a * c11 + b * c12 + c * c13;
  if (!Number.isFinite(determinant) || Math.abs(determinant) < PIVOT_EPSILON) {
    return null;
  }
  const adjugate = [
    c11, -(b * i - c * h), b * f - c * e,
    c12, a * i - c * g, -(a * f - c * d),
    c13, -(a * h - b * g), a * e - b * d,
  ];
  return adjugate.map(value => value / determinant);
}

/**
 * Apply a homogeneous matrix to a point.
 * @param {Array<number>} m
 * @param {number} x
 * @param {number} y
 * @returns {Object|null} {x, y}, or null when the point maps to infinity.
 */
function applyMatrix(m, x, y) {
  const w = m[6] * x + m[7] * y + m[8];
  const mappedX = (m[0] * x + m[1] * y + m[2]) / w;
  const mappedY = (m[3] * x + m[4] * y + m[5]) / w;
  if (!Number.isFinite(mappedX) || !Number.isFinite(mappedY)) {
    return null;
  }
  return { x: mappedX, y: mappedY };
}

/**
 * Solve a square linear system by Gauss-Jordan elimination with partial
 * pivoting, used to fit each model's coefficients.
 * @param {Array<Array<number>>} matrix
 * @param {Array<number>} vector
 * @returns {Array<number>|null} Solution, or null when the system is singular.
 */
function solveLinearSystem(matrix, vector) {
  const size = vector.length;
  const rows = matrix.map((row, index) => [...row, vector[index]]);

  for (let col = 0; col < size; col++) {
    let pivot = col;
    for (let row = col + 1; row < size; row++) {
      if (Math.abs(rows[row][col]) > Math.abs(rows[pivot][col])) {
        pivot = row;
      }
    }
    if (Math.abs(rows[pivot][col]) < PIVOT_EPSILON) {
      return null;
    }
    [rows[col], rows[pivot]] = [rows[pivot], rows[col]];
    for (let row = 0; row < size; row++) {
      if (row === col) continue;
      const factor = rows[row][col] / rows[col][col];
      for (let k = col; k <= size; k++) {
        rows[row][k] -= factor * rows[col][k];
      }
    }
  }

  return rows.map((row, index) => row[size] / row[index]);
}

/**
 * Mean geographic position of the points a model is fitted from. Sharing one
 * origin keeps every model's coefficients in the same metric plane. There is
 * no fitting here: it is a plain mean, so the name says so.
 *
 * Longitudes are averaged as wrapped offsets from the first point, so a map
 * that crosses the antimeridian yields an origin next to the map rather than
 * on the opposite side of the planet. Callers must pass finite coordinates.
 * @param {Array} points
 * @returns {Object} {lon0, lat0}
 */
export function planeOrigin(points) {
  if (points.length === 0) {
    throw new Error(FIT_ERRORS.NO_ORIGIN);
  }

  const referenceLon = points[0].lon;
  let lonOffset = 0;
  let lat = 0;
  for (const point of points) {
    lonOffset += wrapLongitude(point.lon - referenceLon);
    lat += point.lat;
  }
  return {
    lon0: wrapLongitude(referenceLon + lonOffset / points.length),
    lat0: lat / points.length,
  };
}

/**
 * Reject reference points whose image or geographic coordinates cannot be
 * projected. A null coordinate would otherwise coerce to a number and yield a
 * finite but wrong transform, and undefined would propagate NaN.
 * @param {Array} points - [{u, v, lon, lat}, ...]
 */
function assertFinitePoints(points) {
  for (const point of points) {
    if (
      !Number.isFinite(point.u) || !Number.isFinite(point.v) ||
      !Number.isFinite(point.lon) || !Number.isFinite(point.lat)
    ) {
      throw new Error(FIT_ERRORS.NON_FINITE);
    }
  }
}

/**
 * Eigenvalues of the centred 2D scatter matrix of a point cloud. `minor` is
 * the variance perpendicular to the best-fit line; `major` is the variance
 * along it. Both are zero for coincident points.
 * @param {Array<{x: number, y: number}>} points
 * @returns {{minor: number, major: number}}
 */
function scatterEigenvalues(points) {
  const count = points.length;
  let xBar = 0;
  let yBar = 0;
  for (const point of points) {
    xBar += point.x;
    yBar += point.y;
  }
  xBar /= count;
  yBar /= count;

  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const point of points) {
    const dx = point.x - xBar;
    const dy = point.y - yBar;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }

  const trace = sxx + syy;
  const det = sxx * syy - sxy * sxy;
  // A tiny negative discriminant is rounding noise on a nearly collinear set.
  const discriminant = Math.sqrt(Math.max(0, (trace * trace) / 4 - det));
  return {
    minor: Math.max(0, trace / 2 - discriminant),
    major: trace / 2 + discriminant,
  };
}

/**
 * Minor/major variance ratio of a 2D point cloud about its centroid. Zero when
 * the points are collinear, 1 for an isotropic cloud.
 * @param {Array<{x: number, y: number}>} points
 * @returns {number}
 */
function minorToMajorSpread(points) {
  const { minor, major } = scatterEigenvalues(points);
  return major > 0 ? minor / major : 0;
}

/**
 * How many standard deviations of point uncertainty separate the layout's
 * orientation from collinear. For exactly three points this is the triangle
 * area divided by its propagated standard deviation, which is the direct test
 * of whether the affine determinant's sign is meaningful. For 4+ points there
 * is no single triangle, so it is the cloud's total thin-direction spread
 * (the norm of the perpendicular offsets, which is the same "height in sigmas"
 * scale the triangle test uses) over the RMS reported accuracy.
 *
 * Returns null when any accuracy is missing or every accuracy is zero, so the
 * caller falls back to the geometric ratio. A missing accuracy must not make
 * the layout look more certain than it is.
 * @param {Array} points - [{accuracy}, ...]
 * @param {Array<{x: number, y: number}>} ground - Points in the metric plane
 * @returns {number|null}
 */
function accuracyMarginSigma(points, ground) {
  const sigmas = points.map((point) =>
    Number.isFinite(point.accuracy) ? Math.abs(point.accuracy) : null
  );
  if (sigmas.some((sigma) => sigma === null)) {
    return null;
  }

  if (points.length === 3) {
    const [p1, p2, p3] = ground;
    const edge12 = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const edge23 = Math.hypot(p3.x - p2.x, p3.y - p2.y);
    const edge31 = Math.hypot(p1.x - p3.x, p1.y - p3.y);
    const area = Math.abs(
      (p2.x - p1.x) * (p3.y - p1.y) - (p2.y - p1.y) * (p3.x - p1.x)
    ) / 2;
    const sigmaArea = Math.hypot(
      edge23 * sigmas[0],
      edge31 * sigmas[1],
      edge12 * sigmas[2]
    ) / 2;
    return sigmaArea > 0 ? area / sigmaArea : null;
  }

  const rms = Math.sqrt(
    sigmas.reduce((sum, sigma) => sum + sigma * sigma, 0) / sigmas.length
  );
  if (!(rms > 0)) {
    return null;
  }
  // `minor` is the perpendicular scatter sum, so sqrt(minor) is the total
  // perpendicular spread in metres. Dividing by the fix sigma gives the band
  // width in fix-sigmas, the same scale as the triangle test's height/sigma.
  // Do not divide by the count: that shrinks the margin when a point on the
  // band's centreline (zero perpendicular information) is added, and puts the
  // 4+ branch a factor sqrt(n) below the 3-point branch.
  return Math.sqrt(scatterEigenvalues(ground).minor) / rms;
}

/**
 * Conditioning of the reference-point layout, in both the image and the ground
 * planes. A near-collinear layout makes an affine fit fragile: a few metres of
 * GPS or click error can flip the determinant sign, so the fold warning can
 * blame a reference point when the layout is the real cause. A thin layout in
 * either plane also makes the image-to-ground affine badly conditioned, so the
 * warning uses the worse of the two ratios.
 *
 * The geometric ratio is a scale-free floor that works even when accuracies are
 * missing. When every point reports an accuracy, a second, signal-to-noise
 * test also flags a layout whose orientation is under a few standard
 * deviations from collinear; that catches a layout that is not thin as a
 * percentage of the map but is still ambiguous at the fix quality.
 *
 * Two points always lie on a line, but a similarity is fully determined by
 * them, so the check applies only to 3+ points.
 * @param {Array} points - [{u, v, lon, lat, accuracy?}, ...]
 * @returns {{nearCollinear: boolean, imageMinorToMajor: number|null,
 *   groundMinorToMajor: number|null, groundMarginSigma: number|null}}
 */
export function computeReferenceLayout(points) {
  if (!points || points.length < 3) {
    return {
      nearCollinear: false,
      imageMinorToMajor: null,
      groundMinorToMajor: null,
      groundMarginSigma: null,
    };
  }
  assertFinitePoints(points);

  const origin = planeOrigin(points);
  const image = points.map(({ u, v }) => imageFramePoint(u, v));
  const ground = points.map((point) => {
    const { east, north } = lonLatToLocalMeters(
      point.lon, point.lat, origin.lon0, origin.lat0
    );
    return { x: east, y: north };
  });
  const imageMinorToMajor = minorToMajorSpread(image);
  const groundMinorToMajor = minorToMajorSpread(ground);
  const groundMarginSigma = accuracyMarginSigma(points, ground);
  return {
    nearCollinear:
      Math.min(imageMinorToMajor, groundMinorToMajor) < NEAR_COLLINEAR_RATIO ||
      (groundMarginSigma !== null && groundMarginSigma < NEAR_COLLINEAR_SIGMA),
    imageMinorToMajor,
    groundMinorToMajor,
    groundMarginSigma,
  };
}

/**
 * Compute similarity transform (2 points): uniform scale, rotation and
 * translation, fitted in the local metric plane about the midpoint.
 *
 * Fitted in the canonical y-up image frame (`x = u`, `y = -v`), so the map is
 * represented by an ordinary orientation-preserving similarity: a north-up map
 * has a positive determinant, and a reflected (mirrored) correspondence has a
 * negative one. Fitting in the raw y-down `(u, v)` frame instead would mirror
 * every point off the reference line, which is what
 * `transformIsMirrored` and the module doc warn about.
 * @param {Array} referencePoints - [{u, v, lon, lat}, ...]
 * @returns {Object} Transform {m, type, lon0, lat0}
 */
export function computeSimilarityTransform(referencePoints) {
  if (referencePoints.length < 2) {
    throw new Error(FIT_ERRORS.NEED_TWO);
  }

  const [p1, p2] = referencePoints;
  assertFinitePoints([p1, p2]);
  const { lon0, lat0 } = planeOrigin([p1, p2]);

  const m1 = lonLatToLocalMeters(p1.lon, p1.lat, lon0, lat0);
  const m2 = lonLatToLocalMeters(p2.lon, p2.lat, lon0, lat0);

  const q1 = imageFramePoint(p1.u, p1.v);
  const q2 = imageFramePoint(p2.u, p2.v);
  const dxImage = q2.x - q1.x;
  const dyImage = q2.y - q1.y;
  const dxMetric = m2.east - m1.east;
  const dyMetric = m2.north - m1.north;

  const distanceImage = Math.hypot(dxImage, dyImage);
  const distanceMetric = Math.hypot(dxMetric, dyMetric);
  if (!(distanceImage > 0) || !(distanceMetric > 0)) {
    throw new Error(FIT_ERRORS.DISTINCT);
  }

  // Metres per fraction unit, and the rotation aligning the canonical image
  // frame (both axes up = north) with the metric plane.
  const scale = distanceMetric / distanceImage;
  const rotation = Math.atan2(dyMetric, dxMetric) - Math.atan2(dyImage, dxImage);
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const a = scale * cos;
  const b = scale * sin;

  // east = a*x - b*y + tx, north = b*x + a*y + ty: an orientation-preserving
  // similarity in the canonical frame, so det = a^2 + b^2 > 0.
  return {
    m: [
      a, -b, m1.east - (a * q1.x - b * q1.y),
      b, a, m1.north - (b * q1.x + a * q1.y),
      0, 0, 1,
    ],
    type: 'similarity',
    lon0,
    lat0,
  };
}

/**
 * Compute affine transform (3 points), fitted in the local metric plane using
 * the canonical y-up image frame (`x = u`, `y = -v`), so a correct map has a
 * positive determinant and a mirrored correspondence a negative one.
 * @param {Array} referencePoints - [{u, v, lon, lat}, ...]
 * @returns {Object} Transform {m, type, lon0, lat0}
 */
export function computeAffineTransform(referencePoints) {
  if (referencePoints.length < 3) {
    throw new Error(FIT_ERRORS.NEED_THREE_AFFINE);
  }

  const used = referencePoints.slice(0, 3);
  assertFinitePoints(used);
  const { lon0, lat0 } = planeOrigin(used);
  const rows = [];
  const values = [];

  for (const point of used) {
    const { east, north } = lonLatToLocalMeters(point.lon, point.lat, lon0, lat0);
    const { x, y } = imageFramePoint(point.u, point.v);
    rows.push([x, y, 1, 0, 0, 0]);
    values.push(east);
    rows.push([0, 0, 0, x, y, 1]);
    values.push(north);
  }

  // The system is singular exactly when the image points are collinear.
  const solution = solveLinearSystem(rows, values);
  if (!solution) {
    throw new Error(FIT_ERRORS.COLLINEAR);
  }

  const [a, b, c, d, e, f] = solution;
  return { m: [a, b, c, d, e, f, 0, 0, 1], type: 'affine', lon0, lat0 };
}

/**
 * Whether an object is a Georeference (see `createGeoreference`) rather than a
 * bare matrix transform. A local warp has no single matrix, so the two shapes
 * are told apart by the warp methods the georeference exposes.
 * @param {Object|null} transform
 * @returns {boolean}
 */
function isGeoreference(transform) {
  return Boolean(transform && typeof transform.geoToUV === 'function');
}

/**
 * Transform fractional image coordinates to geographic coordinates for a
 * matrix model. The stored y-down fractions are flipped into the canonical
 * frame before applying `m`.
 * @param {number} u - Fractional image x in [0, 1]
 * @param {number} v - Fractional image y in [0, 1] (y-down)
 * @param {Object} transform - Transform object {m, type, lon0, lat0}
 * @returns {Object} {lon, lat}
 */
function matrixUVToGeo(u, v, transform) {
  const { x, y } = imageFramePoint(u, v);
  const local = applyMatrix(transform.m, x, y);
  if (!local) {
    throw new Error(FIT_ERRORS.SINGULAR);
  }
  return localMetersToLonLat(local.x, local.y, transform.lon0, transform.lat0);
}

/**
 * Transform geographic coordinates to fractional image coordinates for a
 * matrix model. The result is converted from the canonical frame back to the
 * stored y-down fractions.
 * @param {number} lon
 * @param {number} lat
 * @param {Object} transform - Transform object {m, type, lon0, lat0}
 * @returns {Object} {u, v}
 */
function matrixGeoToUV(lon, lat, transform) {
  const inverseMatrix = invertMatrix(transform.m);
  if (!inverseMatrix) {
    throw new Error(FIT_ERRORS.SINGULAR);
  }
  const local = lonLatToLocalMeters(lon, lat, transform.lon0, transform.lat0);
  const image = applyMatrix(inverseMatrix, local.east, local.north);
  if (!image) {
    throw new Error(FIT_ERRORS.SINGULAR);
  }
  return imageFrameToUV(image.x, image.y);
}

/**
 * Transform fractional image coordinates to geographic coordinates. Accepts a
 * bare matrix transform or a Georeference; the latter routes through its own
 * `uvToGeo` so a local warp is evaluated by its closure rather than a matrix.
 * @param {number} u - Fractional image x in [0, 1]
 * @param {number} v - Fractional image y in [0, 1] (y-down)
 * @param {Object} transform - Transform {m, type, lon0, lat0} or Georeference
 * @returns {Object} {lon, lat}
 */
export function uvToGeo(u, v, transform) {
  if (isGeoreference(transform)) {
    return transform.uvToGeo(u, v);
  }
  return matrixUVToGeo(u, v, transform);
}

/**
 * Transform geographic coordinates to fractional image coordinates. Accepts a
 * bare matrix transform or a Georeference; the latter routes through its own
 * `geoToUV` so a local warp is evaluated by its closure rather than a matrix.
 * @param {number} lon
 * @param {number} lat
 * @param {Object} transform - Transform {m, type, lon0, lat0} or Georeference
 * @returns {Object} {u, v}
 */
export function geoToUV(lon, lat, transform) {
  if (isGeoreference(transform)) {
    return transform.geoToUV(lon, lat);
  }
  return matrixGeoToUV(lon, lat, transform);
}

/**
 * The divisor that maps image pixels to the [0, 1] fractional frame:
 * `u = imageX / D`, `v = imageY / D`. One divisor for both axes makes the
 * change of coordinates a similarity of the plane, so a similarity fitted on
 * (u, v) is still a similarity in metres; per-axis scaling would turn it into
 * a rotated ellipse unless the image is square. Using max instead of width
 * keeps both coordinates within [0, 1] for any aspect ratio.
 * @param {number} imageWidth
 * @param {number} imageHeight
 * @returns {number}
 */
export function imageDivisor(imageWidth, imageHeight) {
  return Math.max(imageWidth, imageHeight);
}

/**
 * Convert a ground distance in meters to a distance in fractional image
 * units (multiply by the divisor to get pixels). The offset is applied in the
 * local metric plane, where one degree of longitude is weighted by cos(lat)
 * and a ground distance is isotropic, and is split across both axes so no
 * single axis is privileged.
 * @param {number} lon
 * @param {number} lat
 * @param {number} meters
 * @param {Object} transform - Transform object {m, type, lon0, lat0}
 * @returns {number} Distance in fractional image units
 */
export function geoDistanceToUV(lon, lat, meters, transform) {
  const { lon0, lat0 } = transform;
  const component = meters / Math.SQRT2;
  const local = lonLatToLocalMeters(lon, lat, lon0, lat0);
  const offset = localMetersToLonLat(
    local.east + component,
    local.north + component,
    lon0,
    lat0
  );

  const start = geoToUV(lon, lat, transform);
  const end = geoToUV(offset.lon, offset.lat, transform);
  return Math.hypot(end.u - start.u, end.v - start.v);
}

/**
 * Fit the appropriate matrix model for the number of reference points
 * available: two -> similarity, three or more -> affine. Extra points are
 * ignored by the matrix models; callers that want a local warp for 4+ points
 * use `createGeoreference`, which escalates to affine MLS. Kept exported and
 * matrix-only for the landing page and tests.
 * @param {Array} referencePoints
 * @returns {Object|null} Transform object, or null if fewer than two points.
 */
export function calculateTransform(referencePoints) {
  if (!referencePoints || referencePoints.length < 2) {
    return null;
  }
  if (referencePoints.length === 2) {
    return computeSimilarityTransform(referencePoints);
  }
  return computeAffineTransform(referencePoints);
}

/**
 * Solve a 2x2 linear system `[[a, b], [c, d]] x = [e, f]` by Cramer's rule.
 * @param {number} a
 * @param {number} b
 * @param {number} c
 * @param {number} d
 * @param {number} e
 * @param {number} f
 * @returns {Object|null} {x, y}, or null when the matrix is singular.
 */
function solve2x2(a, b, c, d, e, f) {
  const determinant = a * d - b * c;
  // A NaN determinant also fails this test, so no separate isFinite guard.
  if (!(Math.abs(determinant) >= PIVOT_EPSILON)) {
    return null;
  }
  return {
    x: (e * d - b * f) / determinant,
    y: (a * f - e * c) / determinant,
  };
}

/**
 * Complex-number representation of a 2D similarity, fitted by least squares.
 *
 * Writing the similarity as `q = s·p + t` with `s = a + bi` turns it into a
 * linear least-squares problem in `(a, b, tx, ty)` with a closed-form solution
 * (the 2D Procrustes/Umeyama fit, here in complex form to avoid an SVD of a
 * 2x2 matrix). With `p̄`/`q̄` the centroids:
 *
 *   num = Σ (q_i − q̄) conj(p_i − p̄)          // complex
 *   den = Σ |p_i − p̄|²                        // real
 *   s   = num / den
 *   t   = q̄ − s·p̄
 *
 * It seeds the MLS map's extent fallback: projecting the image corners through
 * a global similarity gives a plausible footprint where the local warp would
 * extrapolate badly, and it is what the affine extent fitter degrades to when
 * the control points are near-degenerate. At least two points are required.
 * @param {Array} points - [{u, v, lon, lat}, ...]
 * @param {number} lon0 - Origin longitude of the metric plane
 * @param {number} lat0 - Origin latitude of the metric plane
 * @returns {Object} Transform {m, type: 'similarity', lon0, lat0}
 */
export function computeLeastSquaresSimilarityTransform(points, lon0, lat0) {
  if (points.length < 2) {
    throw new Error(FIT_ERRORS.NEED_TWO);
  }
  assertFinitePoints(points);

  // Ground points (metric plane) and canonical image points (x = u, y = -v),
  // represented as complex numbers p = east + i·north and q = x + i·y.
  const p = points.map((point) => {
    const { east, north } = lonLatToLocalMeters(point.lon, point.lat, lon0, lat0);
    return { re: east, im: north };
  });
  const q = points.map(({ u, v }) => {
    const { x, y } = imageFramePoint(u, v);
    return { re: x, im: y };
  });

  let pBarRe = 0;
  let pBarIm = 0;
  let qBarRe = 0;
  let qBarIm = 0;
  for (let i = 0; i < points.length; i++) {
    pBarRe += p[i].re;
    pBarIm += p[i].im;
    qBarRe += q[i].re;
    qBarIm += q[i].im;
  }
  pBarRe /= points.length;
  pBarIm /= points.length;
  qBarRe /= points.length;
  qBarIm /= points.length;

  // num = Σ (q_i − q̄) conj(p_i − p̄); den = Σ |p_i − p̄|².
  let numRe = 0;
  let numIm = 0;
  let den = 0;
  for (let i = 0; i < points.length; i++) {
    const dpRe = p[i].re - pBarRe;
    const dpIm = p[i].im - pBarIm;
    const dqRe = q[i].re - qBarRe;
    const dqIm = q[i].im - qBarIm;
    // (dqRe + i·dqIm)(dpRe − i·dpIm). Conjugating p (not q) is what keeps the
    // fitted rotation on the same side as the correspondences; the other order
    // returns conj(s), a reflection that is invisible when the map is upright.
    numRe += dqRe * dpRe + dqIm * dpIm;
    numIm += dqIm * dpRe - dqRe * dpIm;
    den += dpRe * dpRe + dpIm * dpIm;
  }

  if (!(den > 0)) {
    throw new Error(FIT_ERRORS.DISTINCT);
  }

  // s = num / den = a + bi.
  const a = numRe / den;
  const b = numIm / den;
  // t = q̄ − s·p̄.
  const tx = qBarRe - (a * pBarRe - b * pBarIm);
  const ty = qBarIm - (b * pBarRe + a * pBarIm);

  // q = s·p + t maps (east, north) -> (x, y). Invert: p = s⁻¹(q − t), with
  // s⁻¹ = conj(s)/|s|², giving the canonical-frame -> metric matrix
  //   east  = (a·qx + b·qy)/S
  //   north = (−b·qx + a·qy)/S,   qx = x − tx, qy = y − ty, S = a² + b².
  const scaleSquared = a * a + b * b;
  if (!(scaleSquared > 0)) {
    throw new Error(FIT_ERRORS.DISTINCT);
  }
  const eastFromX = a / scaleSquared;
  const eastFromY = b / scaleSquared;
  const northFromX = -b / scaleSquared;
  const northFromY = a / scaleSquared;
  return {
    m: [
      eastFromX, eastFromY, -(eastFromX * tx + eastFromY * ty),
      northFromX, northFromY, -(northFromX * tx + northFromY * ty),
      0, 0, 1,
    ],
    type: 'similarity',
    lon0,
    lat0,
  };
}

/**
 * Least-squares affine extent fit (image fractions -> local east/north metres).
 *
 * The full affine `q = A·p + t` (six parameters) is fitted by ordinary least
 * squares, so it captures an anisotropic or sheared map that a similarity
 * cannot: a similarity forces one uniform scale, baking any real x/y scale
 * difference (a ski panorama, a stretched scan) straight into the footprint.
 *
 * Both planes are centred before the normal equations are formed. Solving on
 * raw coordinates mixes metres (~1e3) with fractions (~1) and drives
 * `cond(AᵀA)` to the float64 floor, so the centred 2x2 system is what keeps the
 * fit well conditioned regardless of map size (the same reason the homography
 * DLT Hartley-normalises). The linear part is recovered about the centroids and
 * the translation re-expanded, so the result is an ordinary `{m, type, lon0,
 * lat0}` matrix with `m[6] = m[7] = 0`.
 *
 * `extentTransform` for an MLS map is a *bounding* device, not the map model
 * itself, so a near-degenerate control layout (near-collinear points, where the
 * extra two degrees of freedom are poorly determined) falls back to the
 * similarity fit rather than returning a wild footprint.
 *
 * @param {Array} points - [{u, v, lon, lat}, ...], at least 3
 * @param {number} lon0 - Origin longitude of the metric plane
 * @param {number} lat0 - Origin latitude of the metric plane
 * @returns {Object} Transform {m, type: 'affine', lon0, lat0}
 */
export function computeLeastSquaresAffineTransform(points, lon0, lat0) {
  if (points.length < 3) {
    throw new Error(FIT_ERRORS.NEED_THREE);
  }
  assertFinitePoints(points);

  // Image (fraction) and ground (metric) points; the affine maps the former to
  // the latter, matching the app's convention (`uvToGeo`).
  const image = points.map(({ u, v }) => imageFramePoint(u, v));
  const ground = points.map((point) =>
    lonLatToLocalMeters(point.lon, point.lat, lon0, lat0)
  );

  let xBar = 0;
  let yBar = 0;
  let eastBar = 0;
  let northBar = 0;
  for (let i = 0; i < points.length; i++) {
    xBar += image[i].x;
    yBar += image[i].y;
    eastBar += ground[i].east;
    northBar += ground[i].north;
  }
  xBar /= points.length;
  yBar /= points.length;
  eastBar /= points.length;
  northBar /= points.length;

  // Centred normal equations for the 2x2 linear part: solve
  //   [[Sxx, Sxy], [Sxy, Syy]] · l = [Sx·g, Sy·g]
  // for each output (east, north) about the centroids.
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  let sxe = 0;
  let sye = 0;
  let sxn = 0;
  let syn = 0;
  for (let i = 0; i < points.length; i++) {
    const dx = image[i].x - xBar;
    const dy = image[i].y - yBar;
    const de = ground[i].east - eastBar;
    const dn = ground[i].north - northBar;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
    sxe += dx * de;
    sye += dy * de;
    sxn += dx * dn;
    syn += dy * dn;
  }

  // Condition check: the control points must not be near-collinear. `det`
  // scales as (spread)^4 while the entries scale as (spread)^2, so the ratio
  // `det / trace²` is scale-free — it measures the *shape* of the point cloud
  // (0 for collinear, 1/4 for isotropic), not its size, so it is the right test
  // for a fixed-epsilon comparison. It is ~1/κ of the normal matrix, so a
  // threshold of 1e-4 rejects only layouts whose second eigenvalue is under
  // 1e-4 of the first, where the affine solve amplifies noise by 4+ digits.
  const det = sxx * syy - sxy * sxy;
  const traceSquared = (sxx + syy) * (sxx + syy);
  if (!(det > 1e-4 * traceSquared)) {
    return computeLeastSquaresSimilarityTransform(points, lon0, lat0);
  }

  // l_east and l_north are the rows of the linear part about the centroids.
  const eastFromX = (syy * sxe - sxy * sye) / det;
  const eastFromY = (sxx * sye - sxy * sxe) / det;
  const northFromX = (syy * sxn - sxy * syn) / det;
  const northFromY = (sxx * syn - sxy * sxn) / det;
  const tx = eastBar - (eastFromX * xBar + eastFromY * yBar);
  const ty = northBar - (northFromX * xBar + northFromY * yBar);

  return {
    m: [eastFromX, eastFromY, tx, northFromX, northFromY, ty, 0, 0, 1],
    type: 'affine',
    lon0,
    lat0,
  };
}

/**
 * Affine moving-least-squares warp (Schaefer, McPhail & Warren, 2006).
 *
 * Control points `p_i` (ground, local metres) map to `q_i` (image, canonical
 * frame `x = u`, `y = -v`). For a query ground point `v`:
 *
 *   w_i = 1 / (sigma_i + d_i)²                 // sigma_i = accuracy in metres
 *   p* = Σ w_i p_i / Σ w_i,  q* = Σ w_i q_i / Σ w_i
 *   M  = (Σ w_i (q_i − q*)(p_i − p*)ᵀ)·(Σ w_i (p_i − p*)(p_i − p*)ᵀ)⁻¹
 *   f(v) = M (v − p*) + q*
 *
 * The warp is smooth, locally supported and interpolating, so a metro or ski
 * map's piecewise/non-projective warp is represented without a global model.
 * The second factor is a 2x2 inverse, singular exactly when the local
 * control points are collinear; `sigma_i = 0` (null accuracy) reproduces plain
 * 1/d² interpolating MLS and makes the warp exact at the control points.
 *
 * Four control points are the minimum: with four affine MLS is already
 * well-posed, and it reproduces an affine map exactly, so it degrades to the
 * affine fit rather than diverging when the map has no warp.
 *
 * @param {Array} referencePoints - [{u, v, lon, lat, accuracy}, ...]
 * @param {Object} [options]
 * @param {number} [options.lon0] - Metric plane origin longitude.
 * @param {number} [options.lat0] - Metric plane origin latitude.
 * @returns {Object} { geoToUV, uvToGeo, lon0, lat0, points }
 */
export function computeMLSWarp(referencePoints, { lon0, lat0 } = {}) {
  if (referencePoints.length < 4) {
    throw new Error(FIT_ERRORS.NEED_FOUR_MLS);
  }
  assertFinitePoints(referencePoints);

  const origin = lon0 === undefined || lat0 === undefined
    ? planeOrigin(referencePoints)
    : { lon0, lat0 };

  // Control points in the metric plane (p) and the canonical image frame (q).
  const ground = referencePoints.map((point) => {
    const { east, north } = lonLatToLocalMeters(point.lon, point.lat, origin.lon0, origin.lat0);
    return { x: east, y: north };
  });
  const image = referencePoints.map(({ u, v }) => imageFramePoint(u, v));
  const sigma = referencePoints.map((point) =>
    Number.isFinite(point.accuracy) ? Math.abs(point.accuracy) : 0
  );

  // The global extent: its inverse seeds the iterative `uvToGeo`, and its
  // forward map is the fallback where a local fit is singular. A global affine
  // captures an anisotropic map (a stretched scan, a ski panorama) that a
  // similarity cannot; the fitter itself degrades to a similarity when the
  // control points are near-degenerate, so it is stable everywhere the local
  // warp is not.
  const extent = computeLeastSquaresAffineTransform(
    referencePoints, origin.lon0, origin.lat0
  );

  /** Weight of control point i at ground query (x, y): 1 / (sigma + d)². */
  function weightAt(i, x, y) {
    const d = Math.hypot(ground[i].x - x, ground[i].y - y);
    const denom = sigma[i] + d;
    return 1 / (denom * denom);
  }

  /** The affine MLS transform f at ground (x, y): {x, y} in the image frame. */
  function forward(x, y) {
    // An exact hit on a hand-placed control point (sigma = 0) interpolates
    // directly; the weighted fit is singular there because every weight but
    // this one is finite. A point with sigma > 0 has a finite weight at d = 0,
    // so it is deliberately softened rather than pinned.
    for (let i = 0; i < ground.length; i++) {
      if (sigma[i] === 0 && ground[i].x === x && ground[i].y === y) {
        return { x: image[i].x, y: image[i].y };
      }
    }

    let sumW = 0;
    let pStarX = 0;
    let pStarY = 0;
    let qStarX = 0;
    let qStarY = 0;
    const w = new Array(ground.length);
    for (let i = 0; i < ground.length; i++) {
      const wi = weightAt(i, x, y);
      w[i] = wi;
      sumW += wi;
      pStarX += wi * ground[i].x;
      pStarY += wi * ground[i].y;
      qStarX += wi * image[i].x;
      qStarY += wi * image[i].y;
    }
    pStarX /= sumW;
    pStarY /= sumW;
    qStarX /= sumW;
    qStarY /= sumW;

    // Accumulate A = Σ w (q−q*)(p−p*)ᵀ (2x2) and B = Σ w (p−p*)(p−p*)ᵀ (2x2).
    let a00 = 0, a01 = 0, a10 = 0, a11 = 0;
    let b00 = 0, b01 = 0, b10 = 0, b11 = 0;
    for (let i = 0; i < ground.length; i++) {
      const dpX = ground[i].x - pStarX;
      const dpY = ground[i].y - pStarY;
      const dqX = image[i].x - qStarX;
      const dqY = image[i].y - qStarY;
      a00 += w[i] * dqX * dpX;
      a01 += w[i] * dqX * dpY;
      a10 += w[i] * dqY * dpX;
      a11 += w[i] * dqY * dpY;
      b00 += w[i] * dpX * dpX;
      b01 += w[i] * dpX * dpY;
      b10 += w[i] * dpY * dpX;
      b11 += w[i] * dpY * dpY;
    }

    // M = A · B⁻¹. B is symmetric, so Mᵀ = B⁻¹ · Aᵀ: each row of M is found by
    // solving B · (M_row)ᵀ = (A_row)ᵀ by Cramer's rule, avoiding an explicit
    // B⁻¹. B is singular when the local control points are collinear.
    const bx = solve2x2(b00, b01, b10, b11, a00, a01);
    const by = solve2x2(b00, b01, b10, b11, a10, a11);
    if (!bx || !by) {
      return null;
    }
    const dx = x - pStarX;
    const dy = y - pStarY;
    return {
      x: bx.x * dx + bx.y * dy + qStarX,
      y: by.x * dx + by.y * dy + qStarY,
    };
  }

  /**
   * Direct evaluation ground -> image, then back to stored y-down fractions.
   * Where the local fit is singular (collinear control points) it falls back to
   * the global similarity, matching `uvToGeo`, so a singular configuration is
   * handled without throwing.
   */
  function warpGeoToUV(lon, lat) {
    const local = lonLatToLocalMeters(lon, lat, origin.lon0, origin.lat0);
    const mapped = forward(local.east, local.north);
    if (mapped) {
      return imageFrameToUV(mapped.x, mapped.y);
    }
    return matrixGeoToUV(lon, lat, extent);
  }

  /**
   * Inverse image -> ground by Newton iteration: v ← v + M(v)⁻¹ (target − f(v)).
   * `M(v)` is the affine Jacobian at v, obtained from `forward` by finite
   * differences. Falls back to the global fit's inverse on non-convergence, so
   * a query outside the warp's support still returns a sane position.
   */
  function warpUVToGeo(u, v) {
    const target = imageFramePoint(u, v);
    const seed = matrixUVToGeo(u, v, extent);
    let local = lonLatToLocalMeters(seed.lon, seed.lat, origin.lon0, origin.lat0);
    let converged = false;
    // A small finite-difference step (metres) for the local Jacobian.
    const step = 1;

    for (let iteration = 0; iteration < MLS_NEWTON_ITERATIONS; iteration++) {
      const at = forward(local.east, local.north);
      const atX = forward(local.east + step, local.north);
      const atY = forward(local.east, local.north + step);
      // A singular local configuration (collinear control points) makes the
      // Jacobian undefined; fall back rather than diverge.
      if (!at || !atX || !atY) break;
      const residualX = target.x - at.x;
      const residualY = target.y - at.y;
      if (Math.hypot(residualX, residualY) < MLS_NEWTON_TOLERANCE) {
        converged = true;
        break;
      }
      const j00 = (atX.x - at.x) / step;
      const j10 = (atX.y - at.y) / step;
      const j01 = (atY.x - at.x) / step;
      const j11 = (atY.y - at.y) / step;
      const delta = solve2x2(j00, j01, j10, j11, residualX, residualY);
      if (!delta) break;
      local = { east: local.east + delta.x, north: local.north + delta.y };
    }
    return converged
      ? localMetersToLonLat(local.east, local.north, origin.lon0, origin.lat0)
      : seed;
  }

  return {
    geoToUV: warpGeoToUV,
    uvToGeo: warpUVToGeo,
    lon0: origin.lon0,
    lat0: origin.lat0,
    points: referencePoints,
  };
}

/**
 * Fold state of a warp over a fixed grid: the finite-difference Jacobian
 * determinant of the ground -> image map. A correctly georeferenced map has a
 * positive determinant everywhere; a misplaced control point folds the warp so
 * some sample has `det <= 0`. This is a sign test, generalising the
 * single-matrix `transformIsMirrored` check to a local warp.
 *
 * 3 warp evaluations per sample over a 48x48 grid is O(N) each and computed
 * once per fit, cached on the georeference, never on the per-frame path.
 * @param {(lon: number, lat: number) => {u: number, v: number}} geoToUV
 * @param {Array} points - Control points [{lon, lat}, ...]
 * @param {number} lon0
 * @param {number} lat0
 * @param {number} [grid]
 * @returns {{folded: boolean, minDet: number}}
 */
export function computeFoldState(geoToUV, points, lon0, lat0, grid = FOLD_GRID_SIZE) {
  // Ground AABB of the control points, padded ~10%.
  const locals = points.map((point) =>
    lonLatToLocalMeters(point.lon, point.lat, lon0, lat0)
  );
  const minEast = Math.min(...locals.map((p) => p.east));
  const maxEast = Math.max(...locals.map((p) => p.east));
  const minNorth = Math.min(...locals.map((p) => p.north));
  const maxNorth = Math.max(...locals.map((p) => p.north));
  const padEast = (maxEast - minEast) * FOLD_GRID_PADDING || 1;
  const padNorth = (maxNorth - minNorth) * FOLD_GRID_PADDING || 1;
  const e0 = minEast - padEast;
  const e1 = maxEast + padEast;
  const n0 = minNorth - padNorth;
  const n1 = maxNorth + padNorth;
  const h = Math.max(e1 - e0, n1 - n0) * FOLD_STEP || FOLD_STEP;

  /** Evaluate the warp at a ground point given in the metric plane. */
  const warpAt = (east, north) => {
    const { lon, lat } = localMetersToLonLat(east, north, lon0, lat0);
    return geoToUV(lon, lat);
  };

  let minDet = Infinity;
  let folded = false;
  for (let iy = 0; iy < grid; iy++) {
    const north = n0 + ((n1 - n0) * iy) / (grid - 1);
    for (let ix = 0; ix < grid; ix++) {
      const east = e0 + ((e1 - e0) * ix) / (grid - 1);
      const base = warpAt(east, north);
      const eastPlus = warpAt(east + h, north);
      const northPlus = warpAt(east, north + h);
      // The warp is stored y-down; the canonical frame negates y, which flips
      // the determinant's sign. Work in the canonical frame so a correct map is
      // positive, matching transformIsMirrored.
      const j00 = (eastPlus.u - base.u) / h;
      const j10 = -((eastPlus.v - base.v) / h);
      const j01 = (northPlus.u - base.u) / h;
      const j11 = -((northPlus.v - base.v) / h);
      const det = j00 * j11 - j01 * j10;
      // A NaN sample fails `det > 0`, so it is conservatively treated as folded.
      if (det < minDet) {
        minDet = det;
      }
      if (!(det > 0)) {
        folded = true;
      }
    }
  }
  return { folded, minDet };
}

/**
 * Wrap a matrix transform as a Georeference: the warp methods delegate to the
 * matrix implementation and `extentTransform` is the model itself. Kept
 * internal to `createGeoreference`, which is the public entry point.
 * @param {Object} transform - {m, type, lon0, lat0}
 * @param {Object} layout - Result of `computeReferenceLayout`
 * @returns {Object} Georeference
 */
function createMatrixGeoreference(transform, layout) {
  return {
    type: transform.type,
    lon0: transform.lon0,
    lat0: transform.lat0,
    geoToUV: (lon, lat) => matrixGeoToUV(lon, lat, transform),
    uvToGeo: (u, v) => matrixUVToGeo(u, v, transform),
    extentTransform: transform,
    layout,
    // A matrix warp has a constant determinant, so the fold test degenerates
    // to the existing mirrored check.
    isFolded: () => transformIsMirrored(transform),
    isNearCollinear: () => layout.nearCollinear,
  };
}

/**
 * Build the Georeference for a set of reference points: the single interface
 * every consumer holds, so a local warp (no single matrix) and the matrix
 * models share one shape. The model ladder is deterministic:
 *
 *   2 -> similarity, 3 -> affine, 4+ -> affine MLS
 *
 * `extentTransform` is the model itself for 2–3 points (preserving today's
 * footprint), and a least-squares affine fit for MLS maps (degrading to a
 * similarity for a near-degenerate control layout), so image corners project
 * to a plausible footprint rather than through the local warp.
 * The fit is resolution-independent: reference points are stored as fractions
 * of `imageDivisor(W, H)`, so pixel dimensions are only needed by the callers
 * that convert to and from pixels (`mapMatch.js`, `MapViewer.svelte`).
 * @param {Array} referencePoints
 * @returns {Object|null} Georeference, or null with fewer than two points.
 */
export function createGeoreference(referencePoints) {
  if (!referencePoints || referencePoints.length < 2) {
    return null;
  }

  const layout = computeReferenceLayout(referencePoints);

  if (referencePoints.length < 4) {
    return createMatrixGeoreference(calculateTransform(referencePoints), layout);
  }

  const origin = planeOrigin(referencePoints);
  const warp = computeMLSWarp(referencePoints, {
    lon0: origin.lon0,
    lat0: origin.lat0,
  });
  const extentTransform = computeLeastSquaresAffineTransform(
    referencePoints, origin.lon0, origin.lat0
  );
  const foldState = computeFoldState(
    warp.geoToUV, referencePoints, origin.lon0, origin.lat0
  );

  return {
    type: 'mls',
    lon0: origin.lon0,
    lat0: origin.lat0,
    geoToUV: warp.geoToUV,
    uvToGeo: warp.uvToGeo,
    extentTransform,
    layout,
    isFolded: () => foldState.folded,
    isNearCollinear: () => layout.nearCollinear,
  };
}
