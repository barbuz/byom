import { geoToUV, geoDistanceToUV, imageDivisor } from './transforms.js';
import { pickGridStepForScale, visibleLines } from './grid.js';
import { MARK, MARK_BOUNDS, PENNANT_JOIN, POINT_FLAG } from './flagMark.js';
import { imageToScreen, projectToImageBorder } from './viewport.js';
import {
  DEFAULT_OVERLAY_COLOR,
  lightenOverlayColor,
  overlayColorWithAlpha,
} from './overlayColor.js';

// The user marker is a screen-space overlay: its radius is in CSS pixels and
// must not grow with the map. The accuracy ring, however, is a ground distance
// and does scale with the map.
export const USER_MARKER_RADIUS = 6;
export const USER_MARKER_INNER_RADIUS = 2;

// When the fix falls outside the image, the marker is replaced by an arrow
// whose tip sits on the map border, where the ray from the image centre to the
// fix crosses it, and whose body points back into the map, so the arrow points
// outward at the user. The rear corners are closer together than the sides and
// the back edge curves in toward the tip, so the point is unmistakably the
// leading vertex. Lengths are CSS pixels: the arrow is drawn in screen space,
// like the dot.
const OFF_MAP_ARROW_LENGTH = 15;
const OFF_MAP_ARROW_HALF_WIDTH = 7;
const OFF_MAP_ARROW_BACK_CONTROL = 0.35;
const OFF_MAP_ARROW_HALO = 4;

// Graticule styling. Widths are in CSS pixels and divided by the map scale so
// the grid keeps a constant screen weight while zooming.
const GRID_LINE_WIDTH = 1;
// Coordinate labels sit in the black margin outside the image, so they are
// white on a solid black plate rather than a halo over map content.
const GRID_LABEL_FONT = '11px sans-serif';
const GRID_LABEL_COLOR = '#fff';
const GRID_LABEL_BG = '#000';
const GRID_LABEL_HEIGHT = 11;
const GRID_LABEL_GAP_PX = 8;
const GRID_LABEL_PAD_X = 3;
const GRID_LABEL_PAD_Y = 2;
// Which image edge a label prefers. Latitude lines run roughly east-west and
// longitude lines roughly north-south, so each gets the edge that suits it;
// the remaining edges are fallbacks for a rotated map.
const GRID_LABEL_EDGES = {
  lat: ['left', 'right', 'top', 'bottom'],
  lon: ['bottom', 'top', 'left', 'right'],
};

// Dashed flags (a pending point and the point being edited) keep the map's
// overlay colour and signal their provisional state with the dash instead.
const FLAG_DASH = [4, 3];
const FLAG_OUTLINE_WIDTH = 1.5;
// The number sits on a solid chip inside the pennant of a dashed flag, where
// white text over a translucent outline would not be readable. Sizes are
// fractions of the pennant's height.
const FLAG_LABEL_RADIUS = 0.3;
const FLAG_LABEL_BORDER = 1.5;

// Scale the current transform about a fixed point, so a marker drawn afterwards
// stays centered while its radius changes in screen space. Expressed as one
// matrix so it does not perturb the transform stack's translate calls.
function scaleAbout(ctx, x, y, factor) {
  ctx.transform(factor, 0, 0, factor, x * (1 - factor), y * (1 - factor));
}

export function applyImageTransform(ctx, transform, imageWidth, imageHeight) {
  ctx.translate(transform.translateX, transform.translateY);
  ctx.rotate(transform.rotation);
  ctx.scale(transform.scale, transform.scale);
  ctx.translate(-imageWidth / 2, -imageHeight / 2);
}

// Stored points carry [0,1] fractions; canvas drawing is inherently
// pixel-space, so each draw entry point converts here at its edge.
function toPixels(u, v, imageWidth, imageHeight) {
  const divisor = imageDivisor(imageWidth, imageHeight);
  return { x: u * divisor, y: v * divisor };
}

function drawAccuracyRing(ctx, point, geoTransform, imageWidth, imageHeight, color) {
  const accuracyRadius = geoDistanceToUV(point.lon, point.lat, point.accuracy, geoTransform)
    * imageDivisor(imageWidth, imageHeight);
  const { x, y } = toPixels(point.u, point.v, imageWidth, imageHeight);
  ctx.fillStyle = overlayColorWithAlpha(color, 0.1);
  ctx.strokeStyle = overlayColorWithAlpha(color, 0.35);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, accuracyRadius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

/** Screen y for a mark y, with the pole's foot on the current origin. */
function markerY(markY, scale) {
  return (markY - MARK_BOUNDS.maxY) * scale;
}

/** The pennant's outline in marker pixels, scaled about the foot. */
function pennantPath(ctx, scale) {
  const { pennant } = MARK;
  const spanX = pennant.tipX - pennant.left;
  const controlX = pennant.left + pennant.control.x * spanX;
  const controlTopY = pennant.top + (pennant.tipY - pennant.top) * pennant.control.y;
  const controlBottomY = pennant.bottom - (pennant.bottom - pennant.tipY) * pennant.control.y;
  ctx.beginPath();
  ctx.moveTo(pennant.left * scale, markerY(pennant.top, scale));
  ctx.quadraticCurveTo(
    controlX * scale,
    markerY(controlTopY, scale),
    pennant.tipX * scale,
    markerY(pennant.tipY, scale),
  );
  ctx.quadraticCurveTo(
    controlX * scale,
    markerY(controlBottomY, scale),
    pennant.left * scale,
    markerY(pennant.bottom, scale),
  );
  ctx.closePath();
}

/** The pole, from the foot up to where its round cap hides under the bowl. The
 * stroke's bottom cap reaches exactly the origin, so the foot is the point. */
function polePath(ctx, scale) {
  ctx.beginPath();
  ctx.moveTo(0, markerY(MARK.pole.base, scale));
  ctx.lineTo(0, markerY(MARK.pole.end, scale));
}

/**
 * The whole flag silhouette — the pennant plus the exposed part of the mast —
 * as one closed path, so a dashed outline has no lines inside the shape. The
 * pennant's lower edge stops where the mast's right side leaves it.
 */
function flagOutlinePath(ctx, scale) {
  const { pennant } = MARK;
  const spanX = pennant.tipX - pennant.left;
  const controlX = pennant.left + pennant.control.x * spanX;
  const controlTopY = pennant.top + (pennant.tipY - pennant.top) * pennant.control.y;
  const poleRadius = (MARK.pole.width / 2) * scale;
  const poleBottomY = markerY(MARK.pole.base, scale);

  ctx.beginPath();
  ctx.moveTo(pennant.left * scale, markerY(pennant.top, scale));
  ctx.quadraticCurveTo(
    controlX * scale,
    markerY(controlTopY, scale),
    pennant.tipX * scale,
    markerY(pennant.tipY, scale),
  );
  ctx.quadraticCurveTo(
    PENNANT_JOIN.controlX * scale,
    markerY(PENNANT_JOIN.controlY, scale),
    PENNANT_JOIN.x * scale,
    markerY(PENNANT_JOIN.y, scale),
  );
  ctx.lineTo(poleRadius, poleBottomY);
  ctx.arc(0, poleBottomY, poleRadius, 0, Math.PI);
  ctx.lineTo(pennant.left * scale, markerY(pennant.top, scale));
  ctx.closePath();
}

/**
 * Draw the mark with its foot at the current origin: a flagpole carrying the
 * pennant. Callers have already translated to the point, cancelled the map
 * scale and counter-rotated, so the flag is upright and the same size at any
 * zoom. It is the mark's own shape at `POINT_FLAG.scale`, not a redrawn
 * variant. Returns the pennant's box, which the number is placed inside.
 */
function drawFlag(ctx, color, scale = 1, { ghost = false } = {}) {
  const s = POINT_FLAG.scale * scale;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = ghost ? 'butt' : 'round';

  if (ghost) {
    // A dashed flag is a pure outline sketch: every edge, mast included, is a
    // dash rather than a fill, so it reads as "not committed yet". Butt caps
    // keep the gaps visible even under the wider white halo.
    ctx.setLineDash(FLAG_DASH);

    ctx.strokeStyle = 'white';
    ctx.lineWidth = POINT_FLAG.halo * 2;
    flagOutlinePath(ctx, s);
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.lineWidth = FLAG_OUTLINE_WIDTH;
    flagOutlinePath(ctx, s);
    ctx.stroke();
    ctx.setLineDash([]);
  } else {
    // Stroke a white halo first; the fills painted over it leave only the rim,
    // which keeps the flag readable over dark map features.
    ctx.strokeStyle = 'white';
    ctx.lineWidth = POINT_FLAG.halo * 2;
    pennantPath(ctx, s);
    ctx.stroke();
    ctx.lineWidth = MARK.pole.width * s + POINT_FLAG.halo * 2;
    polePath(ctx, s);
    ctx.stroke();

    ctx.fillStyle = color;
    pennantPath(ctx, s);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = MARK.pole.width * s;
    polePath(ctx, s);
    ctx.stroke();
  }

  ctx.restore();
  return {
    left: MARK.pennant.left * s,
    top: markerY(MARK.pennant.top, s),
    width: (MARK.pennant.tipX - MARK.pennant.left) * s,
    height: (MARK.pennant.bottom - MARK.pennant.top) * s,
  };
}

/** The point's number, set inside the pennant of a solid flag. */
function drawPointLabel(ctx, label, box) {
  // Numbers past 9 are rare, so the face shrinks instead of the flag growing.
  const fit = label.length === 1 ? 0.4 : label.length === 2 ? 0.33 : 0.26;
  ctx.font = `bold ${box.width * fit}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'white';
  ctx.fillText(
    label,
    box.left + box.width * POINT_FLAG.labelX,
    box.top + box.height * POINT_FLAG.labelY,
  );
}

/** The point's number on a solid chip, for the dashed flags. */
function drawLabelChip(ctx, label, box, color) {
  const radius = box.height * FLAG_LABEL_RADIUS;
  const x = box.left + box.width * POINT_FLAG.labelX;
  const y = box.top + box.height * POINT_FLAG.labelY;

  ctx.fillStyle = 'white';
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius - FLAG_LABEL_BORDER, 0, Math.PI * 2);
  ctx.fill();

  const fit = label.length === 1 ? 0.68 : label.length === 2 ? 0.55 : 0.44;
  ctx.fillStyle = 'white';
  ctx.font = `bold ${(radius - FLAG_LABEL_BORDER) * 2 * fit}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y);
}

/** Translate to the point and undo the map transform, leaving screen pixels. */
function enterMarkerFrame(ctx, x, y, scale, rotation) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1 / scale, 1 / scale);
  ctx.rotate(-rotation);
}

function markerScale(scale) {
  return Number.isFinite(scale) && scale !== 0 ? scale : 1;
}

export function drawReferencePoints(ctx, points, transform, imageWidth, imageHeight, options = {}) {
  const {
    showingPoints = false,
    editingPointId = null,
    hoverPointIndex = -1,
    scale = transform.scale,
    geoTransform = null,
    color = DEFAULT_OVERLAY_COLOR,
  } = options;
  const mapScale = markerScale(scale);

  points.forEach((point, index) => {
    const isHovered = hoverPointIndex === index;
    const isEditing = editingPointId === point.id;

    if (!showingPoints && !isEditing) return;

    if (point.accuracy && geoTransform) {
      drawAccuracyRing(ctx, point, geoTransform, imageWidth, imageHeight, color);
    }

    const { x, y } = toPixels(point.u, point.v, imageWidth, imageHeight);
    const pointColor = isHovered && !isEditing ? lightenOverlayColor(color) : color;
    const flagScale = isHovered || isEditing ? POINT_FLAG.hoverScale : 1;

    enterMarkerFrame(ctx, x, y, mapScale, transform.rotation);
    const box = drawFlag(ctx, pointColor, flagScale, { ghost: isEditing });
    const label = (index + 1).toString();
    if (isEditing) {
      drawLabelChip(ctx, label, box, pointColor);
    } else {
      drawPointLabel(ctx, label, box);
    }
    ctx.restore();
  });
}

export function drawPendingPoint(ctx, pendingPoint, transform, imageWidth, imageHeight, options = {}) {
  const { label = null, color = DEFAULT_OVERLAY_COLOR } = options;
  const { x, y } = toPixels(pendingPoint.u, pendingPoint.v, imageWidth, imageHeight);
  const rotation = Number.isFinite(transform?.rotation) ? transform.rotation : 0;

  enterMarkerFrame(ctx, x, y, markerScale(transform?.scale), rotation);
  const box = drawFlag(ctx, color, 1, { ghost: true });

  // Ring on the ground the new point will be planted in, dashed to match the
  // provisional flag.
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = overlayColorWithAlpha(color, 0.65);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, POINT_FLAG.width * 0.55, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  if (label != null) {
    drawLabelChip(ctx, String(label), box, color);
  }

  ctx.restore();
}

/**
 * The graticule line as a pixel-space polyline. The builder already sampled
 * each line, so the Bezier segment endpoints are enough to find where it meets
 * the image border.
 * @param {Object} line
 * @param {number} divisor
 * @returns {Array<{x: number, y: number}>}
 */
function linePolyline(line, divisor) {
  const points = [{ x: line.start.u * divisor, y: line.start.v * divisor }];
  for (const segment of line.curves) {
    points.push({ x: segment.to.u * divisor, y: segment.to.v * divisor });
  }
  return points;
}

/**
 * Intersection of a segment with a vertical (`axis: 'x'`) or horizontal
 * (`axis: 'y'`) line, or null when the segment does not cross it.
 */
function segmentCrossing(a, b, axis, value) {
  const da = a[axis] - value;
  const db = b[axis] - value;
  if (da === db || da * db > 0) return null;
  const t = da / (da - db);
  if (t < 0 || t > 1) return null;
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
}

/**
 * Where a line crosses the image border, preferring the edge that suits its
 * axis and offsetting just outside the image so the label sits on the black
 * margin rather than over map content.
 * @returns {{side: string, x: number, y: number}|null}
 */
function labelCrossing(line, kind, imageWidth, imageHeight, divisor, gap) {
  const points = linePolyline(line, divisor);
  const edges = { left: [], right: [], top: [], bottom: [] };

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const left = segmentCrossing(a, b, 'x', 0);
    if (left && left.y >= 0 && left.y <= imageHeight) edges.left.push(left);
    const right = segmentCrossing(a, b, 'x', imageWidth);
    if (right && right.y >= 0 && right.y <= imageHeight) edges.right.push(right);
    const top = segmentCrossing(a, b, 'y', 0);
    if (top && top.x >= 0 && top.x <= imageWidth) edges.top.push(top);
    const bottom = segmentCrossing(a, b, 'y', imageHeight);
    if (bottom && bottom.x >= 0 && bottom.x <= imageWidth) edges.bottom.push(bottom);
  }

  for (const side of GRID_LABEL_EDGES[kind]) {
    const crossings = edges[side];
    if (crossings.length === 0) continue;
    const crossing = crossings[Math.floor(crossings.length / 2)];
    if (side === 'left') return { side, x: -gap, y: crossing.y };
    if (side === 'right') return { side, x: imageWidth + gap, y: crossing.y };
    if (side === 'top') return { side, x: crossing.x, y: -gap };
    return { side, x: crossing.x, y: imageHeight + gap };
  }
  return null;
}

/**
 * Draw one coordinate label on a black plate just outside the image. The text
 * is counter-rotated and scale-cancelled so it stays upright and constant size.
 */
function drawGraticuleLabel(ctx, text, crossing, scale, rotation) {
  ctx.save();
  ctx.translate(crossing.x, crossing.y);
  ctx.scale(1 / scale, 1 / scale);
  ctx.rotate(-rotation);
  ctx.font = GRID_LABEL_FONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  const width = ctx.measureText(text).width;
  const x = crossing.side === 'left'
    ? -width
    : crossing.side === 'right'
      ? 0
      : -width / 2;

  ctx.fillStyle = GRID_LABEL_BG;
  ctx.fillRect(
    x - GRID_LABEL_PAD_X,
    -GRID_LABEL_HEIGHT / 2 - GRID_LABEL_PAD_Y,
    width + GRID_LABEL_PAD_X * 2,
    GRID_LABEL_HEIGHT + GRID_LABEL_PAD_Y * 2,
  );
  ctx.fillStyle = GRID_LABEL_COLOR;
  ctx.fillText(text, x, 0);
  ctx.restore();
}

/**
 * Draw the zoom-appropriate level of a precomputed graticule. The level is
 * selected from `transform.scale` so on-screen spacing stays in a comfortable
 * band; only that subset is stroked, and the line weight is divided by the
 * scale so it stays constant on screen. Assumes the caller has already applied
 * the image transform stack. Grid lines are clipped to the image; coordinate
 * labels are drawn outside that clip, in the margin around the image.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object|null} grid - From buildGraticule.
 * @param {Object} transform - View transform {scale, ...}.
 * @param {number} imageWidth
 * @param {number} imageHeight
 * @param {Object} [options]
 * @param {boolean} [options.labels]
 * @param {string} [options.color] - The map's overlay colour.
 */
export function drawGraticule(ctx, grid, transform, imageWidth, imageHeight, options = {}) {
  if (!grid || !grid.lines || grid.lines.length === 0) return;
  const { labels = false, color = DEFAULT_OVERLAY_COLOR } = options;
  const scale = Number.isFinite(transform?.scale) && transform.scale !== 0 ? transform.scale : 1;
  const rotation = Number.isFinite(transform?.rotation) ? transform.rotation : 0;
  const divisor = imageDivisor(imageWidth, imageHeight);
  const { latStep, lonStep } = pickGridStepForScale(grid, { scale }, imageWidth);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, imageWidth, imageHeight);
  ctx.clip();

  ctx.lineWidth = GRID_LINE_WIDTH / scale;
  ctx.strokeStyle = overlayColorWithAlpha(color, 0.35);

  const drawLevel = (kind, step) => {
    for (const line of visibleLines(grid, step, kind)) {
      const start = { x: line.start.u * divisor, y: line.start.v * divisor };
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      for (const segment of line.curves) {
        ctx.bezierCurveTo(
          segment.c1.u * divisor, segment.c1.v * divisor,
          segment.c2.u * divisor, segment.c2.v * divisor,
          segment.to.u * divisor, segment.to.v * divisor,
        );
      }
      ctx.stroke();
    }
  };

  drawLevel('lat', latStep);
  drawLevel('lon', lonStep);

  ctx.restore();

  if (labels) {
    const gap = GRID_LABEL_GAP_PX / scale;
    const drawLabels = (kind, step) => {
      for (const line of visibleLines(grid, step, kind)) {
        const crossing = labelCrossing(line, kind, imageWidth, imageHeight, divisor, gap);
        if (crossing) drawGraticuleLabel(ctx, line.label, crossing, scale, rotation);
      }
    };
    drawLabels('lat', latStep);
    drawLabels('lon', lonStep);
  }
}

/**
 * Draw an arrow marker on the map border for a fix that falls outside the
 * image. Its tip is where the ray from the image centre to the fix crosses the
 * border, and it points outward at the fix; the body lies inside the map. One
 * `transform` matrix maps the arrow's local pixels straight to the canvas, so
 * it keeps a constant screen size and follows the rotated map without extra
 * `translate` calls.
 */
function drawOffMapArrow(ctx, x, y, transform, imageWidth, imageHeight, color) {
  const border = projectToImageBorder(x, y, imageWidth, imageHeight);
  const angle = Math.atan2(y - border.y, x - border.x) + transform.rotation;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const screen = imageToScreen(border.x, border.y, transform, imageWidth, imageHeight);

  ctx.save();
  ctx.transform(cos, sin, -sin, cos, screen.x, screen.y);

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-OFF_MAP_ARROW_LENGTH, -OFF_MAP_ARROW_HALF_WIDTH);
  ctx.quadraticCurveTo(
    -OFF_MAP_ARROW_LENGTH * OFF_MAP_ARROW_BACK_CONTROL,
    0,
    -OFF_MAP_ARROW_LENGTH,
    OFF_MAP_ARROW_HALF_WIDTH,
  );
  ctx.closePath();

  ctx.strokeStyle = 'white';
  ctx.lineWidth = OFF_MAP_ARROW_HALO;
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.fill();

  ctx.restore();
}

export function drawUserMarker(ctx, position, geoTransform, transform, imageWidth, imageHeight, options = {}) {
  if (!position || !geoTransform) return;
  const { color = DEFAULT_OVERLAY_COLOR } = options;

  try {
    const uv = geoToUV(position.longitude, position.latitude, geoTransform);
    const divisor = imageDivisor(imageWidth, imageHeight);
    const x = uv.u * divisor;
    const y = uv.v * divisor;

    if (x < 0 || x > imageWidth || y < 0 || y > imageHeight) {
      drawOffMapArrow(ctx, x, y, transform, imageWidth, imageHeight, color);
      return;
    }

    ctx.save();
    // Place the marker in image space, then cancel the map scale about the
    // marker center so the dot itself keeps a constant screen size at any zoom.
    // The accuracy ring is drawn before that cancellation because it represents
    // real ground coverage and must shrink and grow with the map.
    applyImageTransform(ctx, transform, imageWidth, imageHeight);

    if (position.accuracy) {
      const accuracyInPixels = geoDistanceToUV(position.longitude, position.latitude, position.accuracy, geoTransform) * divisor;

      ctx.strokeStyle = overlayColorWithAlpha(color, 0.4);
      ctx.fillStyle = overlayColorWithAlpha(color, 0.15);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, accuracyInPixels, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    scaleAbout(ctx, x, y, 1 / transform.scale);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, USER_MARKER_RADIUS, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'white';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = 'white';
    ctx.beginPath();
    ctx.arc(x, y, USER_MARKER_INNER_RADIUS, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  } catch (error) {
    console.error('Error drawing user position:', error);
  }
}
