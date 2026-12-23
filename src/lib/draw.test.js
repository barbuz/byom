// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import {
  applyImageTransform,
  drawGraticule,
  drawPendingPoint,
  drawReferencePoints,
  drawUserMarker,
} from './draw.js';
import { calculateTransform } from './transforms.js';
import { buildGraticule } from './grid.js';
import { POINT_FLAG } from './flagMark.js';

function fakeCtx() {
  return { calls: [], translate(...a) { this.calls.push(['translate', a]); }, rotate(...a) { this.calls.push(['rotate', a]); }, scale(...a) { this.calls.push(['scale', a]); }, transform(...a) { this.calls.push(['transform', a]); }, arc(...a) { this.calls.push(['arc', a]); }, fill() { this.calls.push(['fill']); }, stroke() { this.calls.push(['stroke']); }, beginPath() { this.calls.push(['beginPath']); }, rect(...a) { this.calls.push(['rect', a]); }, clip() { this.calls.push(['clip']); }, moveTo(...a) { this.calls.push(['moveTo', a]); }, lineTo(...a) { this.calls.push(['lineTo', a]); }, bezierCurveTo(...a) { this.calls.push(['bezierCurveTo', a]); }, quadraticCurveTo(...a) { this.calls.push(['quadraticCurveTo', a]); }, closePath() { this.calls.push(['closePath']); }, strokeText(...a) { this.calls.push(['strokeText', a]); }, setLineDash(...a) { this.calls.push(['setLineDash', a]); }, save() { this.calls.push(['save']); }, restore() { this.calls.push(['restore']); }, measureText(t) { this.calls.push(['measureText', t]); return { width: 30 }; }, fillRect(...a) { this.calls.push(['fillRect', a]); }, fillText(...a) { this.calls.push(['fillText', a]); }, set fillStyle(v) { this.fs = v; this.calls.push(['fillStyle', v]); }, get fillStyle() { return this.fs; }, set strokeStyle(v) { this.ss = v; this.calls.push(['strokeStyle', v]); }, get strokeStyle() { return this.ss; }, set lineWidth(v) { this.lw = v; }, get lineWidth() { return this.lw; }, set font(v) { this.fn = v; }, get font() { return this.fn; }, set textAlign(v) { this.ta = v; }, get textAlign() { return this.ta; }, set textBaseline(v) { this.tb = v; }, get textBaseline() { return this.tb; } };
}

describe('applyImageTransform', () => {
  it('applies translate-rotate-scale-translate transform stack', () => {
    const ctx = fakeCtx();
    applyImageTransform(ctx, { translateX:  10, translateY:  20, rotation:  0.5, scale:  2 },  100,  80);
    expect(ctx.calls).toEqual([
      ['translate', [10, 20]],
      ['rotate', [0.5]],
      ['scale', [2, 2]],
      ['translate', [-50, -40]],
    ]);
  });
});

describe('drawPendingPoint', () => {
  it('sketches a dashed outline at the pending point and rings the ground beneath it', () => {
    const ctx = fakeCtx();
    drawPendingPoint(ctx, { u: 0.5, v: 0.6 }, { scale: 1, rotation: 0.3, translateX: 0, translateY: 0 }, 100, 80);

    // The flag's foot is at the point, in image pixels.
    expect(ctx.calls.filter((c) => c[0] === 'translate')[0][1]).toEqual([50, 60]);
    // Counter-rotated and scale-cancelled, so the flag is upright and keeps a
    // constant screen size while the map rotates and zooms.
    expect(ctx.calls.filter((c) => c[0] === 'rotate')[0][1]).toEqual([-0.3]);
    expect(ctx.calls.filter((c) => c[0] === 'scale')[0][1]).toEqual([1, 1]);

    expect(ctx.calls.some((c) => c[0] === 'quadraticCurveTo')).toBe(true);

    // A dashed outline, not the solid committed flag, in the same default
    // overlay colour as the committed flags.
    expect(ctx.calls.some((c) => c[0] === 'setLineDash' && c[1][0].join() === '4,3')).toBe(true);
    expect(ctx.calls.some((c) => c[0] === 'strokeStyle' && c[1] === '#1d4ed8')).toBe(true);
    // Every edge is an outline: nothing is filled, mast included.
    expect(ctx.calls.some((c) => c[0] === 'fill')).toBe(false);

    // The whole silhouette is one outline: only the foot's cap is an arc, and
    // there is no top cap or interior mast line. Each path is stroked once for
    // the white halo and once for the colour.
    const poleRadius = POINT_FLAG.poleWidth / 2;
    const caps = ctx.calls.filter(
      (c) => c[0] === 'arc' && c[1][0] === 0 && c[1][2] === poleRadius,
    );
    expect(caps).toHaveLength(2);
    expect(caps.every((c) => c[1][1] < 0)).toBe(true);
    expect(ctx.calls.filter((c) => c[0] === 'moveTo')).toHaveLength(2);
    expect(ctx.calls.filter((c) => c[0] === 'closePath')).toHaveLength(2);

    // A dashed ring on the ground the new point will be planted in.
    const ring = ctx.calls.find(
      (c) => c[0] === 'arc' && c[1][0] === 0 && c[1][1] === 0,
    );
    expect(ring[1][2]).toBeGreaterThan(0);
    expect(ctx.calls.some((c) => c[0] === 'setLineDash' && c[1][0].join() === '3,3')).toBe(true);
    expect(ctx.lw).toBe(2);
  });

  it('puts the prospective number on a chip inside the pennant', () => {
    const ctx = fakeCtx();
    drawPendingPoint(
      ctx,
      { u: 0.5, v: 0.6 },
      { scale: 1, rotation: 0, translateX: 0, translateY: 0 },
      100,
      80,
      { label: 3 },
    );

    const arcs = ctx.calls.filter((c) => c[0] === 'arc');
    // The last two arcs are the chip's white rim and coloured face.
    const [rim, face] = arcs.slice(-2);
    expect(rim[1].slice(0, 2)).toEqual(face[1].slice(0, 2));
    expect(rim[1][2]).toBeGreaterThan(face[1][2]);

    const [x, y] = rim[1];
    const { pennant } = POINT_FLAG;
    expect(x).toBeGreaterThan(pennant.left);
    expect(x).toBeLessThan(pennant.left + pennant.width);
    expect(y).toBeGreaterThan(pennant.top);
    expect(y).toBeLessThan(pennant.top + pennant.height);
    expect(ctx.calls.some((c) => c[0] === 'fillText' && c[1][0] === '3')).toBe(true);
  });

  it('uses the map overlay colour so the pending flag matches the committed flags', () => {
    const ctx = fakeCtx();
    drawPendingPoint(
      ctx,
      { u: 0.5, v: 0.6 },
      { scale: 1, rotation: 0, translateX: 0, translateY: 0 },
      100,
      80,
      { label: 2, color: '#c026d3' },
    );

    expect(ctx.calls.some((c) => c[0] === 'fillStyle' && c[1] === 'rgba(192, 38, 211, 0.16)')).toBe(false);
    expect(ctx.calls.some((c) => c[0] === 'strokeStyle' && c[1] === '#c026d3')).toBe(true);
    expect(ctx.calls.some((c) => c[0] === 'strokeStyle' && c[1] === 'rgba(192, 38, 211, 0.65)')).toBe(true);
    // The number chip is filled with the same colour, not warning orange.
    expect(ctx.calls.some((c) => c[0] === 'fillStyle' && c[1] === '#c026d3')).toBe(true);
  });
});

describe('drawReferencePoints', () => {
  const view = { scale: 2, rotation: 0.4, translateX: 0, translateY: 0 };

  function drawPoints(ctx, points, options = {}) {
    drawReferencePoints(ctx, points, view, 100, 80, { showingPoints: true, ...options });
  }

  function fillStyleBefore(ctx, method) {
    const index = ctx.calls.findIndex((c) => c[0] === method);
    return ctx.calls.slice(0, index).filter((c) => c[0] === 'fillStyle').pop()[1];
  }

  /** The bowl's tip, which scales with the flag. */
  function flagTip(options) {
    const ctx = fakeCtx();
    drawPoints(ctx, [{ id: 1, u: 0.1, v: 0.2 }], options);
    return ctx.calls.filter((c) => c[0] === 'quadraticCurveTo')[0][1][2];
  }

  it('skips hidden points (showingPoints=false, no editing)', () => {
    const ctx = fakeCtx();
    drawReferencePoints(ctx, [{ id: 1, u: 0.1, v: 0.1 }], view, 100, 80, {});
    expect(ctx.calls).toHaveLength(0);
  });

  it('plants a flag at the point with its number inside the flag', () => {
    const ctx = fakeCtx();
    drawPoints(ctx, [{ id: 1, u: 0.1, v: 0.2 }]);

    // Foot at the point's image pixel; the flag flies above it, upright.
    expect(ctx.calls.filter((c) => c[0] === 'translate')[0][1]).toEqual([10, 20]);
    expect(ctx.calls.filter((c) => c[0] === 'scale')[0][1][0]).toBeCloseTo(0.5);
    expect(ctx.calls.filter((c) => c[0] === 'rotate')[0][1][0]).toBeCloseTo(-0.4);

    // The pole is stroked from half a width below the origin, so its round
    // bottom cap ends exactly on the point, up to where the cap hides under
    // the bowl.
    const pole = ctx.calls.find((c) => c[0] === 'moveTo' && c[1][0] === 0);
    expect(pole[1][1]).toBeCloseTo(-POINT_FLAG.poleWidth / 2);
    expect(ctx.calls.some((c) => c[0] === 'quadraticCurveTo')).toBe(true);

    const labels = ctx.calls.filter((c) => c[0] === 'fillText');
    expect(labels).toHaveLength(1);
    expect(labels[0][1][0]).toBe('1');
    // The number sits inside the pennant: right of the pole, below the flag's
    // top edge and above its bottom edge.
    const { pennant } = POINT_FLAG;
    const [, labelX, labelY] = labels[0][1];
    expect(labelX).toBeGreaterThan(pennant.left);
    expect(labelX).toBeLessThan(pennant.left + pennant.width);
    expect(labelY).toBeGreaterThan(pennant.top);
    expect(labelY).toBeLessThan(pennant.top + pennant.height);
  });

  it('scales the flag up for hover and editing', () => {
    const tip = POINT_FLAG.pennant.left + POINT_FLAG.pennant.width;
    expect(flagTip({})).toBeCloseTo(tip);
    expect(flagTip({ hoverPointIndex: 0 })).toBeCloseTo(tip * POINT_FLAG.hoverScale);
    expect(flagTip({ editingPointId: 1 })).toBeCloseTo(tip * POINT_FLAG.hoverScale);
  });

  it('shrinks the number for multi-digit labels instead of widening the flag', () => {
    const fontFor = (count) => {
      const ctx = fakeCtx();
      const points = Array.from({ length: count }, (_, i) => ({ id: i + 1, u: 0.1, v: 0.2 }));
      drawPoints(ctx, points);
      return Number(ctx.fn.match(/([\d.]+)px/)[1]);
    };

    expect(fontFor(10)).toBeLessThan(fontFor(1));
    expect(fontFor(100)).toBeLessThan(fontFor(10));
  });

  it('draws the editing flag as a dashed outline in the map overlay colour', () => {
    const ctx = fakeCtx();
    drawPoints(ctx, [{ id: 1, u: 0.1, v: 0.2 }], { editingPointId: 1, color: '#c026d3' });

    expect(ctx.calls.some((c) => c[0] === 'setLineDash' && c[1][0].join() === '4,3')).toBe(true);
    expect(ctx.calls.some((c) => c[0] === 'strokeStyle' && c[1] === '#c026d3')).toBe(true);
    // The old warning orange is gone; editing uses the map's own colour.
    expect(ctx.calls.some((c) => c[0] === 'strokeStyle' && c[1] === '#ff9800')).toBe(false);

    // The number sits on a chip inside the flag, scaled with it.
    const labels = ctx.calls.filter((c) => c[0] === 'fillText');
    expect(labels).toHaveLength(1);
    const [, labelX, labelY] = labels[0][1];
    const { pennant, hoverScale } = POINT_FLAG;
    expect(labelX).toBeGreaterThan(pennant.left * hoverScale);
    expect(labelX).toBeLessThan((pennant.left + pennant.width) * hoverScale);
    expect(labelY).toBeGreaterThan(pennant.top * hoverScale);
    expect(labelY).toBeLessThan((pennant.top + pennant.height) * hoverScale);
  });

  it('leaves committed flags solid', () => {
    const ctx = fakeCtx();
    drawPoints(ctx, [{ id: 1, u: 0.1, v: 0.2 }]);

    expect(ctx.calls.some((c) => c[0] === 'setLineDash')).toBe(false);
    expect(fillStyleBefore(ctx, 'fill')).toBe('#1d4ed8');
  });

  it('keeps the flag number and border white on a light overlay colour', () => {
    const light = fakeCtx();
    drawPoints(light, [{ id: 1, u: 0.1, v: 0.2 }], { color: '#ffff00' });
    expect(fillStyleBefore(light, 'fillText')).toBe('white');
    expect(light.calls.filter((c) => c[0] === 'strokeStyle')[0][1]).toBe('white');

    const dark = fakeCtx();
    drawPoints(dark, [{ id: 1, u: 0.1, v: 0.2 }], { color: '#1d4ed8' });
    expect(fillStyleBefore(dark, 'fillText')).toBe('white');
    expect(dark.calls.filter((c) => c[0] === 'strokeStyle')[0][1]).toBe('white');
  });

  it('draws the accuracy ring around the point, scaled by its ground radius', () => {
    const ringFor = (accuracy) => {
      const ctx = fakeCtx();
      drawPoints(
        ctx,
        [{ id: 1, u: 0.1, v: 0.2, lon: 1, lat: 2, accuracy }],
        { geoTransform: { m: [10000, 0, 0, 0, 10000, 0, 0, 0, 1], type: 'similarity', lon0: 1, lat0: 2 } },
      );
      return ctx.calls.filter((c) => c[0] === 'arc')[0];
    };

    const small = ringFor(100);
    const large = ringFor(1000);
    expect(small[1].slice(0, 2)).toEqual([10, 20]);
    expect(small[1][2]).toBeGreaterThan(0);
    expect(large[1][2]).toBeGreaterThan(small[1][2]);
  });

  it('draws the accuracy ring with translucent rgba colors', () => {
    const ctx = fakeCtx();
    drawPoints(
      ctx,
      [{ id: 1, u: 0.1, v: 0.2, lon: 1, lat: 2, accuracy: 100 }],
      { geoTransform: { m: [10000, 0, 0, 0, 10000, 0, 0, 0, 1], type: 'similarity', lon0: 1, lat0: 2 } },
    );
    const fs = ctx.calls.filter((c) => c[0] === 'fillStyle');
    const ss = ctx.calls.filter((c) => c[0] === 'strokeStyle');
    expect(fs[0][1]).toBe('rgba(29, 78, 216, 0.1)');
    expect(ss[0][1]).toBe('rgba(29, 78, 216, 0.35)');
  });

  it('uses the map overlay colour for the flags and accuracy ring', () => {
    const ctx = fakeCtx();
    drawPoints(
      ctx,
      [{ id: 1, u: 0.1, v: 0.2, lon: 1, lat: 2, accuracy: 100 }],
      {
        color: '#c81e1e',
        geoTransform: { m: [10000, 0, 0, 0, 10000, 0, 0, 0, 1], type: 'similarity', lon0: 1, lat0: 2 },
      },
    );
    const fs = ctx.calls.filter((c) => c[0] === 'fillStyle').map((c) => c[1]);
    const ss = ctx.calls.filter((c) => c[0] === 'strokeStyle').map((c) => c[1]);
    expect(fs).toContain('rgba(200, 30, 30, 0.1)');
    expect(fs).toContain('#c81e1e');
    expect(ss).toContain('rgba(200, 30, 30, 0.35)');
  });

  it('lightens the map overlay colour for a hovered flag', () => {
    const ctx = fakeCtx();
    drawPoints(ctx, [{ id: 1, u: 0.1, v: 0.2 }], { color: '#000000', hoverPointIndex: 0 });
    expect(ctx.calls.filter((c) => c[0] === 'fillStyle').map((c) => c[1]))
      .toContain('rgb(51, 51, 51)');
  });
});

describe('drawUserMarker error path', () => {
  it('logs and swallows errors when the geo transform cannot be inverted', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const ctx = fakeCtx();
    drawUserMarker(
      ctx,
      { longitude:  0, latitude:  0, accuracy:  0 },
      { m: [1, 2, 3, 1, 2, 3, 0, 0, 1], type: 'affine', lon0: 0, lat0: 0 },
      { scale:  1, rotation:  0, translateX:  0, translateY:  0 },
      100,
      80
    );
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(ctx.calls.filter(c => c[0] === 'arc')).toHaveLength(0);
    errorSpy.mockRestore();
   });
});

describe('drawUserMarker', () => {
  it('returns early without a position or geoTransform', () => {
    const ctx = fakeCtx();
    drawUserMarker(ctx, null, null,{ scale:  1, rotation:  0, translateX:  0, translateY:  0 },  100,  80);
    drawUserMarker(ctx, { longitude:  1, latitude:  2, accuracy:  5 },   null,{ scale:  1, rotation:  0, translateX:  0, translateY:  0 },  100,  80);
    expect(ctx.calls).toHaveLength(0);
   });

 it('draws position marker when geoTransform is provided', () => {
    const ctx = fakeCtx();
    const geoTransform = { m: [10000, 0, 0, 0, 10000, 0, 0, 0, 1], type: 'similarity', lon0: 0, lat0: 0 };
    drawUserMarker(ctx, { longitude:  0, latitude:  0, accuracy:  5 },  geoTransform,{ scale:  1, rotation:  0, translateX:  0, translateY:  0 },  100,  80);
    expect(ctx.calls.filter(c => c[0] === 'arc').length).toBeGreaterThanOrEqual(1);
    expect(ctx.calls.filter(c => c[0] === 'restore')).toHaveLength(1);
    const ss = ctx.calls.filter(c => c[0] === 'strokeStyle');
    const fs = ctx.calls.filter(c => c[0] === 'fillStyle');
    expect(ss[0][1]).toMatch(/^rgba\(29,\s*78,\s*216,\s*0\.4\)$/);
    expect(fs[0][1]).toMatch(/^rgba\(29,\s*78,\s*216,\s*0\.15\)$/);
   });

  it('uses the map overlay colour for the dot and its accuracy ring', () => {
    const ctx = fakeCtx();
    const geoTransform = { m: [10000, 0, 0, 0, 10000, 0, 0, 0, 1], type: 'similarity', lon0: 0, lat0: 0 };
    drawUserMarker(
      ctx,
      { longitude: 0, latitude: 0, accuracy: 5 },
      geoTransform,
      { scale: 1, rotation: 0, translateX: 0, translateY: 0 },
      100,
      80,
      { color: '#c81e1e' },
    );
    const ss = ctx.calls.filter(c => c[0] === 'strokeStyle').map(c => c[1]);
    const fs = ctx.calls.filter(c => c[0] === 'fillStyle').map(c => c[1]);
    expect(ss).toContain('rgba(200, 30, 30, 0.4)');
    expect(fs).toContain('rgba(200, 30, 30, 0.15)');
    expect(fs).toContain('#c81e1e');
  });

  it('keeps the dot halo and centre white with a light overlay colour', () => {
    const ctx = fakeCtx();
    const geoTransform = { m: [10000, 0, 0, 0, 10000, 0, 0, 0, 1], type: 'similarity', lon0: 0, lat0: 0 };
    drawUserMarker(
      ctx,
      { longitude: 0, latitude: 0, accuracy: null },
      geoTransform,
      { scale: 1, rotation: 0, translateX: 0, translateY: 0 },
      100,
      80,
      { color: '#ffff00' },
    );
    const ss = ctx.calls.filter(c => c[0] === 'strokeStyle').map(c => c[1]);
    const fs = ctx.calls.filter(c => c[0] === 'fillStyle').map(c => c[1]);
    expect(ss).toContain('white');
    expect(fs).toContain('white');
  });

  it('places the marker north of a lower point, i.e. toward smaller image y', () => {
    // A north-up map: the top edge (v = 0) is north, the bottom (v = 1) south.
    // A GPS fix at higher latitude must land at a smaller pixel y than a lower
    // one. A y-flip in the transform or the drawing would invert this, so this
    // is the regression guard for the image y-down convention.
    const ctx = fakeCtx();
    const geoTransform = calculateTransform([
      { u: 0, v: 0, lon: 0, lat: 0.01 },
      { u: 1, v: 1, lon: 0.01, lat: 0 },
    ]);
    const view = { scale: 1, rotation: 0, translateX: 0, translateY: 0 };

    drawUserMarker(ctx, { longitude: 0.005, latitude: 0.0075, accuracy: null }, geoTransform, view, 100, 100);
    const northY = ctx.calls.filter(c => c[0] === 'arc')[0][1][1];
    ctx.calls.length = 0;
    drawUserMarker(ctx, { longitude: 0.005, latitude: 0.0025, accuracy: null }, geoTransform, view, 100, 100);
    const southY = ctx.calls.filter(c => c[0] === 'arc')[0][1][1];

    expect(northY).toBeCloseTo(25, 6);
    expect(southY).toBeCloseTo(75, 6);
    expect(northY).toBeLessThan(southY);
  });

  it('keeps the marker a constant screen size at any zoom', () => {
    const geoTransform = { m: [10000, 0, 0, 0, 10000, 0, 0, 0, 1], type: 'similarity', lon0: 0, lat0: 0 };
    const radiiAt = (scale) => {
      const ctx = fakeCtx();
      drawUserMarker(
        ctx,
        { longitude: 0, latitude: 0, accuracy: null },
        geoTransform,
        { scale, rotation: 0, translateX: 0, translateY: 0 },
        100,
        80
      );
      return ctx.calls.filter(c => c[0] === 'arc').map(c => c[1][2]);
    };

    // The outer dot and inner dot radii must not change with the map scale,
    // unlike the accuracy ring which is a real ground distance.
    expect(radiiAt(1)).toEqual([6, 2]);
    expect(radiiAt(4)).toEqual([6, 2]);
  });

  it('draws the marker at the correct screen point under rotation and zoom', () => {
    // Compose the recorded canvas transform stack and confirm the marker's
    // image point lands on the same screen point imageToScreen would give, and
    // that the marker is drawn at unit screen scale. The scale cancellation is
    // a post-multiplied matrix, so an error in its fixed point would shift the
    // marker off the user's location whenever the map is rotated or panned.
    const geoTransform = { m: [10000, 0, 0, 0, 10000, 0, 0, 0, 1], type: 'similarity', lon0: 0, lat0: 0 };
    const transform = { scale: 2.5, rotation: 0.7, translateX: 40, translateY: -15 };
    const imageWidth = 120;
    const imageHeight = 80;

    const ctx = fakeCtx();
    drawUserMarker(
      ctx,
      { longitude: 0, latitude: 0, accuracy: null },
      geoTransform,
      transform,
      imageWidth,
      imageHeight
    );

    // Marker image position: geo (0,0) maps to fraction (0,0) -> pixel (0,0).
    const markerX = 0;
    const markerY = 0;

    const mul = (A, B) => [
      A[0] * B[0] + A[2] * B[1],
      A[1] * B[0] + A[3] * B[1],
      A[0] * B[2] + A[2] * B[3],
      A[1] * B[2] + A[3] * B[3],
      A[0] * B[4] + A[2] * B[5] + A[4],
      A[1] * B[4] + A[3] * B[5] + A[5],
    ];
    const asMatrix = ([name, args]) => {
      if (name === 'translate') return [1, 0, 0, 1, args[0], args[1]];
      if (name === 'scale') return [args[0], 0, 0, args[1], 0, 0];
      if (name === 'rotate') {
        const c = Math.cos(args[0]);
        const s = Math.sin(args[0]);
        return [c, s, -s, c, 0, 0];
      }
      if (name === 'transform') return [args[0], args[1], args[2], args[3], args[4], args[5]];
      return [1, 0, 0, 1, 0, 0];
    };

    const transformNames = ['translate', 'rotate', 'scale', 'transform'];
    let ctm = [1, 0, 0, 1, 0, 0];
    ctx.calls
      .filter(c => transformNames.includes(c[0]))
      .forEach(c => { ctm = mul(ctm, asMatrix(c)); });

    const screenX = ctm[0] * markerX + ctm[2] * markerY + ctm[4];
    const screenY = ctm[1] * markerX + ctm[3] * markerY + ctm[5];

    // Reference: imageToScreen applies the same stack as the app's renderer.
    const expectedX = (() => {
      const ox = markerX - imageWidth / 2;
      const oy = markerY - imageHeight / 2;
      const sx = ox * transform.scale;
      const sy = oy * transform.scale;
      const cr = Math.cos(transform.rotation);
      const sr = Math.sin(transform.rotation);
      return cr * sx - sr * sy + transform.translateX;
    })();
    const expectedY = (() => {
      const ox = markerX - imageWidth / 2;
      const oy = markerY - imageHeight / 2;
      const sx = ox * transform.scale;
      const sy = oy * transform.scale;
      const cr = Math.cos(transform.rotation);
      const sr = Math.sin(transform.rotation);
      return sr * sx + cr * sy + transform.translateY;
    })();

    expect(screenX).toBeCloseTo(expectedX, 9);
    expect(screenY).toBeCloseTo(expectedY, 9);
    // The dot is drawn at unit screen scale, so its radius is zoom-independent.
    expect(Math.hypot(ctm[0], ctm[1])).toBeCloseTo(1, 9);
  });
});

describe('drawUserMarker off the map', () => {
  /** A georeference whose fix always lands at the given image fractions. */
  function geoAt(u, v) {
    return {
      type: 'similarity',
      lon0: 0,
      lat0: 0,
      m: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      geoToUV() { return { u, v }; },
    };
  }

  function drawAt(uv, transform, imageWidth = 100, imageHeight = 80) {
    const ctx = fakeCtx();
    drawUserMarker(
      ctx,
      { longitude: 0, latitude: 0, accuracy: null },
      geoAt(uv.u, uv.v),
      transform,
      imageWidth,
      imageHeight,
    );
    return ctx;
  }

  function expectTransform(ctx, expected) {
    const actual = ctx.calls.filter((c) => c[0] === 'transform')[0][1];
    expected.forEach((value, i) => expect(actual[i]).toBeCloseTo(value, 9));
  }

  it('draws an arrow on the border the fix lies toward instead of the usual marker', () => {
    const ctx = drawAt({ u: 1.5, v: 0.5 }, { scale: 1, rotation: 0, translateX: 0, translateY: 0 });

    // No dot, no accuracy ring: the fix is not on the map.
    expect(ctx.calls.filter((c) => c[0] === 'arc')).toHaveLength(0);
    // The ray from the image centre (50, 40) to the fix (150, 50) crosses the
    // right border at (100, 45), which is screen (50, 5) for a 100x80 image
    // centred on the origin. The arrow points outward along that ray.
    const angle = Math.atan2(50 - 45, 150 - 100);
    expectTransform(ctx, [Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), 50, 5]);

    // A closed arrowhead whose tip is on the border and whose body extends
    // into the map. Its shorter back edge curves in toward the tip.
    expect(ctx.calls.filter((c) => c[0] === 'moveTo')[0][1]).toEqual([0, 0]);
    expect(ctx.calls.filter((c) => c[0] === 'lineTo')).toEqual([
      ['lineTo', [-15, -7]],
    ]);
    expect(ctx.calls.filter((c) => c[0] === 'quadraticCurveTo')).toEqual([
      ['quadraticCurveTo', [-15 * 0.35, 0, -15, 7]],
    ]);
    expect(ctx.calls.some((c) => c[0] === 'closePath')).toBe(true);
    expect(ctx.calls.filter((c) => c[0] === 'fillStyle').pop()[1]).toBe('#1d4ed8');
    expect(ctx.calls.filter((c) => c[0] === 'strokeStyle')[0][1]).toBe('white');
    expect(ctx.lw).toBe(4);
  });

  it('colours the off-map arrow with the map overlay colour', () => {
    const ctx = fakeCtx();
    drawUserMarker(
      ctx,
      { longitude: 0, latitude: 0, accuracy: null },
      geoAt(1.5, 0.5),
      { scale: 1, rotation: 0, translateX: 0, translateY: 0 },
      100,
      80,
      { color: '#c81e1e' },
    );
    expect(ctx.calls.filter((c) => c[0] === 'fillStyle').pop()[1]).toBe('#c81e1e');
  });

  it('keeps the off-map arrow halo white with a light overlay colour', () => {
    const ctx = fakeCtx();
    drawUserMarker(
      ctx,
      { longitude: 0, latitude: 0, accuracy: null },
      geoAt(1.5, 0.5),
      { scale: 1, rotation: 0, translateX: 0, translateY: 0 },
      100,
      80,
      { color: '#ffff00' },
    );
    expect(ctx.calls.filter((c) => c[0] === 'strokeStyle')[0][1]).toBe('white');
  });

  it('keeps a diagonal fix off the corner and on the edge it lies toward', () => {
    // Clamping each axis independently would put this fix on the bottom-right
    // corner (100, 80). The bearing ray crosses the bottom edge instead.
    const ctx = drawAt({ u: 1.5, v: 2 }, { scale: 1, rotation: 0, translateX: 0, translateY: 0 });

    // Centre (50, 40) to fix (150, 200): t = min(50/100, 40/160) = 1/4.
    // Tip at (75, 80) -> screen (25, 40).
    const screen = ctx.calls.filter((c) => c[0] === 'transform')[0][1];
    expect(screen[4]).toBeCloseTo(25, 9);
    expect(screen[5]).toBeCloseTo(40, 9);
  });

  it('keeps the arrow a constant screen size at any zoom', () => {
    const scaleFor = (scale) => drawAt(
      { u: 1.5, v: 0.5 },
      { scale, rotation: 0, translateX: 0, translateY: 0 },
    ).calls.filter((c) => c[0] === 'transform')[0][1];

    const at1 = scaleFor(1);
    const at4 = scaleFor(4);
    const angle = Math.atan2(5, 50);
    // The arrow's own matrix stays unit-scaled, so its screen size is fixed;
    // only its anchor moves with the zoomed map.
    [Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), 50, 5]
      .forEach((value, i) => expect(at1[i]).toBeCloseTo(value, 9));
    [Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), 200, 20]
      .forEach((value, i) => expect(at4[i]).toBeCloseTo(value, 9));
  });

  it('puts a diagonal fix on the top edge, not the top-right corner', () => {
    const ctx = drawAt({ u: 1.5, v: -0.5 }, { scale: 1, rotation: 0, translateX: 0, translateY: 0 });

    // Centre (50, 40) to fix (150, -50): t = min(50/100, 40/90) = 4/9.
    // Tip at (94.44, 0) -> screen (44.44, -40), aimed up and to the right.
    const expected = Math.atan2(-50, 150 - 94.4444444444);
    expectTransform(ctx, [
      Math.cos(expected),
      Math.sin(expected),
      -Math.sin(expected),
      Math.cos(expected),
      400 / 9,
      -40,
    ]);
  });

  it('follows the map rotation when placing and aiming the arrow', () => {
    const ctx = drawAt(
      { u: 1.5, v: 0.5 },
      { scale: 2, rotation: Math.PI / 2, translateX: 10, translateY: 20 },
    );
    const [a, b, c, d, e, f] = ctx.calls.filter((call) => call[0] === 'transform')[0][1];

    // The border point (100, 45) rotated a quarter turn about the image
    // centre and scaled lands at (0, 120).
    expect(e).toBeCloseTo(0, 9);
    expect(f).toBeCloseTo(120, 9);
    // Image +x becomes screen down, so the arrow points down at its usual
    // screen size, with the bearing ray's slight tilt carried through.
    const angle = Math.atan2(5, 50) + Math.PI / 2;
    expect(a).toBeCloseTo(Math.cos(angle), 9);
    expect(b).toBeCloseTo(Math.sin(angle), 9);
    expect(c).toBeCloseTo(-Math.sin(angle), 9);
    expect(d).toBeCloseTo(Math.cos(angle), 9);
  });
});

describe('drawGraticule', () => {
  /** A linear georeference: image fractions map 1:1 to metres / 1000. */
  function linearGeo() {
    const m = [1000, 0, 0, 0, 1000, 0, 0, 0, 1];
    return {
      type: 'affine',
      lon0: 0,
      lat0: 0,
      m,
      extentTransform: { m },
      geoToUV(lon, lat) {
        return { u: lon * (111320 / 1000), v: 0.5 - lat * (111320 / 1000) };
      },
      isFolded() { return false; },
    };
  }

  function gridFor(georef) {
    // The builder is deterministic, so build once per georeference and reuse.
    if (!cache.has(georef)) {
      cache.set(georef, buildGraticule(georef, 800, 600));
    }
    return cache.get(georef);
  }
  const cache = new Map();

  it('draws nothing without a grid', () => {
    const ctx = fakeCtx();
    drawGraticule(ctx, null, { scale: 1, rotation: 0 }, 800, 600, {});
    expect(ctx.calls).toHaveLength(0);
    drawGraticule(ctx, { lines: [] }, { scale: 1, rotation: 0 }, 800, 600, {});
    expect(ctx.calls).toHaveLength(0);
  });

  it('clips to the image rectangle and restores the context', () => {
    const ctx = fakeCtx();
    const grid = gridFor(linearGeo());
    drawGraticule(ctx, grid, { scale: 1, rotation: 0 }, 800, 600, {});
    expect(ctx.calls[0]).toEqual(['save']);
    expect(ctx.calls.some(c => c[0] === 'rect' && c[1][0] === 0 && c[1][1] === 0 && c[1][2] === 800 && c[1][3] === 600)).toBe(true);
    expect(ctx.calls.some(c => c[0] === 'clip')).toBe(true);
    expect(ctx.calls[ctx.calls.length - 1]).toEqual(['restore']);
  });

  it('strokes Bezier paths with a constant screen line width', () => {
    const ctx = fakeCtx();
    const grid = gridFor(linearGeo());
    drawGraticule(ctx, grid, { scale: 2, rotation: 0 }, 800, 600, {});
    expect(ctx.calls.some(c => c[0] === 'moveTo')).toBe(true);
    expect(ctx.calls.some(c => c[0] === 'bezierCurveTo')).toBe(true);
    expect(ctx.calls.some(c => c[0] === 'stroke')).toBe(true);
    // lineWidth is divided by the map scale so the on-screen weight is constant.
    expect(ctx.lw).toBeCloseTo(0.5, 9);
  });

  it('strokes only one level per axis', () => {
    const ctx = fakeCtx();
    const grid = gridFor(linearGeo());
    drawGraticule(ctx, grid, { scale: 1, rotation: 0 }, 800, 600, {});
    // Each stroked line is one beginPath + moveTo + stroke. At a coarse level
    // the count is far below the number of generated lines.
    const strokes = ctx.calls.filter(c => c[0] === 'stroke').length;
    expect(strokes).toBeGreaterThan(0);
    expect(strokes).toBeLessThan(grid.lines.length);
  });

  it('draws white labels on black plates outside the image', () => {
    const ctx = fakeCtx();
    const grid = gridFor(linearGeo());
    drawGraticule(ctx, grid, { scale: 1, rotation: 0 }, 800, 600, { labels: true });

    const texts = ctx.calls.filter(c => c[0] === 'fillText');
    expect(texts.length).toBeGreaterThan(0);
    expect(ctx.calls.filter(c => c[0] === 'fillRect').length).toBe(texts.length);
    expect(ctx.calls.some(c => c[0] === 'strokeText')).toBe(false);

    const fills = ctx.calls.filter(c => c[0] === 'fillStyle').map(c => c[1]);
    expect(fills).toContain('#000');
    expect(fills).toContain('#fff');

    // Every label anchor is outside the image rectangle, in the black margin.
    const anchors = ctx.calls.filter(c => c[0] === 'translate').map(c => c[1]);
    expect(anchors.length).toBe(texts.length);
    for (const [x, y] of anchors) {
      expect(x < 0 || x > 800 || y < 0 || y > 600).toBe(true);
    }

    // Labels are counter-rotated and scale-cancelled like point labels.
    expect(ctx.calls.some(c => c[0] === 'scale' && c[1][0] === 1)).toBe(true);
    expect(ctx.calls.some(c => c[0] === 'rotate')).toBe(true);
  });

  it('strokes the grid in the map overlay colour', () => {
    const ctx = fakeCtx();
    const grid = gridFor(linearGeo());
    drawGraticule(ctx, grid, { scale: 1, rotation: 0 }, 800, 600, { color: '#c81e1e' });
    const strokes = ctx.calls.filter((c) => c[0] === 'strokeStyle').map((c) => c[1]);
    expect(strokes).toContain('rgba(200, 30, 30, 0.35)');
  });

  it('omits labels by default', () => {
    const ctx = fakeCtx();
    const grid = gridFor(linearGeo());
    drawGraticule(ctx, grid, { scale: 1, rotation: 0 }, 800, 600, {});
    expect(ctx.calls.filter(c => c[0] === 'fillText')).toHaveLength(0);
  });

  it('falls back to a unit scale and no rotation for a bare transform', () => {
    const ctx = fakeCtx();
    const grid = gridFor(linearGeo());
    drawGraticule(ctx, grid, undefined, 800, 600, {});
    expect(ctx.calls.some(c => c[0] === 'stroke')).toBe(true);
    expect(ctx.lw).toBeCloseTo(1, 9);
  });
});
