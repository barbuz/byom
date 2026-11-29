import { describe, it, beforeEach } from "vitest";
import { render } from "@testing-library/svelte";
import { getCtxCalls } from "../../../tests/setup.js";
import UserPositionMarker from "../UserPositionMarker.svelte";
import assert from "node:assert/strict";

const SIM = {
  // 100 metres per pixel, and the test's image is 800x600 so the divisor is
  // 800: 100 * 800 = 80000 metres per fraction unit.
  m: [80000, 0, 0, 0, 80000, 0, 0, 0, 1],
  type: 'similarity',
  lon0: 10,
  lat0: 20,
};

describe("UserPositionMarker", () => {
  beforeEach(() => {
    globalThis.__canvasTestUtil.reset();
    const calls = getCtxCalls();
    calls.length = 0;
  });

  it("draws nothing when there is no position", () => {
    const result = render(UserPositionMarker);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const beforeCalls = getCtxCalls();
    const before = beforeCalls.length;
    result.component.drawUserPosition(ctx);
    const afterCalls = getCtxCalls();
    const after = afterCalls.length;
    assert.equal(after, before);
  });

  it("draws user position and accuracy circle in the expected order", () => {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const result = render(
      UserPositionMarker,
      {
        props: {
          position: { latitude: 20, longitude: 10, accuracy: 900 },
          geoTransform: SIM,
          transform: { scale:  2, translateX:  5, translateY:  6, rotation:  0.3 },
          imageWidth:  800,
          imageHeight:  600,
        },
      },
    );
    result.component.drawUserPosition(ctx);
    const calls = ctx.ctxCalls;
    const filtered = calls.filter(function (c) {
      return c[0] !== "getContext";
    });
    const methods = filtered.map(function (c) {
      return c[0];
    });
    const lastIndex = methods.length - 1;
    const last = methods[lastIndex];
    assert.equal(last, "restore");
    const arcs = filtered.filter(function (c) {
      return c[0] === "arc";
    });
    const arcsCount = arcs.length;
    assert.equal(arcsCount, 3);
    const accuracyRadius = arcs[0][1][2];
    const markerOuter = arcs[1][1][2];
    assert.ok(accuracyRadius > 0.05);
    // The accuracy ring is a real ground distance (900 m, well above the
    // screen-space dot), so it is the larger of the two.
    assert.ok(accuracyRadius > markerOuter);
    // The dot is a screen-space overlay, so at any zoom its radii stay 6 and 2
    // CSS pixels even though this map is drawn at scale 2.
    assert.equal(markerOuter, 6);
    assert.equal(arcs[2][1][2], 2);
  });

  it("draws an inner dot when the marker is rendered", () => {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const result = render(
      UserPositionMarker,
      {
        props: {
          position: { latitude: 20, longitude: 10, accuracy: null },
          geoTransform: SIM,
        },
      },
    );
    result.component.drawUserPosition(ctx);
    const calls = ctx.ctxCalls;
    const filtered = calls.filter(function (c) {
      return c[0] !== "getContext";
    });
    const arcs = filtered.filter(function (c) {
      return c[0] === "arc";
    });
    const arcsCount = arcs.length;
    assert.equal(arcsCount, 2);
    // Outer dot then inner dot; both keep their CSS-pixel radii at any zoom.
    assert.equal(arcs[0][1][2], 6);
    assert.equal(arcs[1][1][2], 2);
  });
});
