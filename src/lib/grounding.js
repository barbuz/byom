/**
 * Pure helpers for the grounding panel: the two independent observations that
 * make a reference point (image position from the photo, ground position from
 * the online map) and the layout/view math the panel needs.
 *
 * The current fit is only ever used to *predict* where a pending point should
 * land. Nothing here feeds a prediction back into a point: a pair derived from
 * the fit has zero residual, so it cannot correct the projection and would
 * only anchor it.
 */

import { geoToUV, uvToGeo } from './transforms.js';
import { imageCornersToGeoBounds } from './mapMatch.js';

/** Below this viewport width the panel stacks the map under the photo. */
export const GROUNDING_STACK_BREAKPOINT = 760;

/**
 * How far in the map goes when it is asked to centre on one ground position
 * (an edit's point, or the live fix behind Use my location). Close enough to
 * tell a house from a field, wide enough to recognise the street.
 */
export const GROUNDING_LOCATE_ZOOM = 16;

/**
 * The stacked panel's share of the viewport height; the photo keeps the rest.
 * 58% leaves the map and the photo within a few percent of each other once the
 * panel's footer (a fixed ~108 px) is subtracted, so neither pane reads as the
 * lesser one — a larger share made the map outgrow the photo instead.
 */
export const STACKED_PANEL_SHARE = 0.58;

/**
 * Which split the panel uses. Stacking puts the map under the photo, so it only
 * suits a narrow *portrait* viewport: a landscape phone has the width for the
 * side-by-side split, and a short stacked panel leaves the map — the pane that
 * is panned and zoomed — too little height to use.
 * @param {Object} options
 * @returns {'side'|'stacked'}
 */
export function groundingLayout({ canvasWidth = 0, canvasHeight = 0 } = {}) {
  return canvasWidth > 0
    && canvasWidth < GROUNDING_STACK_BREAKPOINT
    && canvasHeight >= canvasWidth
    ? 'stacked'
    : 'side';
}

/**
 * Where the current fit thinks an image point lands, or null when there is no
 * fit. Display-only: never write this into a point's ground coordinates.
 * @param {Object|null} geoTransform
 * @param {number} u
 * @param {number} v
 * @returns {{lat: number, lon: number}|null}
 */
export function predictedGround(geoTransform, u, v) {
  if (!geoTransform || !Number.isFinite(u) || !Number.isFinite(v)) return null;

  try {
    const { lat, lon } = uvToGeo(u, v, geoTransform);
    return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
  } catch {
    return null;
  }
}

/**
 * Where a ground position projects onto the photo under the current fit, or
 * null when there is no fit. Display-only, like predictedGround.
 * @param {Object|null} geoTransform
 * @param {number} lat
 * @param {number} lon
 * @returns {{u: number, v: number}|null}
 */
export function predictedImage(geoTransform, lat, lon) {
  if (!geoTransform || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  try {
    const { u, v } = geoToUV(lon, lat, geoTransform);
    return Number.isFinite(u) && Number.isFinite(v) ? { u, v } : null;
  } catch {
    return null;
  }
}

/**
 * The first view for the online map. Editing starts at the point being fixed;
 * otherwise a fitted map opens on its footprint, then any known points, then
 * the live fix, then the world.
 * @param {Object} options
 * @returns {{bounds: [[number, number], [number, number]]}|{center: [number, number], zoom: number}}
 */
export function groundingInitialView({
  geoTransform = null,
  referencePoints = [],
  activePoint = null,
  userPosition = null,
  imageWidth = 0,
  imageHeight = 0,
} = {}) {
  if (
    activePoint?.mode === 'edit'
    && Number.isFinite(activePoint.lat)
    && Number.isFinite(activePoint.lon)
  ) {
    return { center: [activePoint.lon, activePoint.lat], zoom: GROUNDING_LOCATE_ZOOM };
  }

  if (geoTransform) {
    const bounds = imageCornersToGeoBounds(geoTransform, imageWidth, imageHeight);
    if (bounds) {
      return {
        bounds: [
          [bounds.minLon, bounds.minLat],
          [bounds.maxLon, bounds.maxLat],
        ],
      };
    }
  }

  const points = referencePoints.filter(
    (point) => Number.isFinite(point.lat) && Number.isFinite(point.lon),
  );
  if (points.length > 0) {
    const lats = points.map((point) => point.lat);
    const lons = points.map((point) => point.lon);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLon = Math.min(...lons);
    const maxLon = Math.max(...lons);

    if (minLat === maxLat && minLon === maxLon) {
      return { center: [minLon, minLat], zoom: 15 };
    }
    return {
      bounds: [
        [minLon, minLat],
        [maxLon, maxLat],
      ],
    };
  }

  if (
    userPosition
    && Number.isFinite(userPosition.latitude)
    && Number.isFinite(userPosition.longitude)
  ) {
    return { center: [userPosition.longitude, userPosition.latitude], zoom: 15 };
  }

  return { center: [0, 0], zoom: 2 };
}

/**
 * The stored set with the draft's two independent observations applied. An
 * add appends; an edit replaces the point's image and ground halves together.
 * The fitter is the validator, so the candidate is exactly what would be saved.
 * @param {Array<Object>} referencePoints
 * @param {{mode: string, id?: number|string}|null} point
 * @param {{u: number, v: number, lat: number, lon: number}} draft
 * @returns {Array<Object>}
 */
export function draftCandidatePoints(referencePoints, point, draft) {
  if (!draft) return referencePoints;

  const observation = {
    u: draft.u,
    v: draft.v,
    lat: draft.lat,
    lon: draft.lon,
    accuracy: null,
  };

  if (!point || point.mode === 'add' || point.id == null) {
    return [...referencePoints, observation];
  }

  return referencePoints.map((candidate) =>
    candidate.id === point.id ? { ...candidate, ...observation } : candidate,
  );
}

/**
 * The part of the canvas the photo occupies while the panel is open. The map
 * takes the rest: the right column on a wide screen, the lower half when the
 * panel stacks. Keeping this pure lets the viewer fit the photo to it without
 * measuring DOM.
 * @param {Object} options
 * @returns {{x: number, y: number, width: number, height: number}}
 */
export function groundingViewport({ canvasWidth = 0, canvasHeight = 0, layout = 'side' } = {}) {
  const width = Math.max(1, canvasWidth);
  const height = Math.max(1, canvasHeight);

  if (layout === 'stacked') {
    return { x: 0, y: 0, width, height: Math.max(1, height * (1 - STACKED_PANEL_SHARE)) };
  }
  return { x: 0, y: 0, width: Math.max(1, width * 0.52), height };
}
