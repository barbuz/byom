import { describe, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/svelte";
import { flushPromises, FakeImage } from "../../../tests/setup.js";
import MapViewer from "../../MapViewer.svelte";
import {
  getMap,
  getReferencePoints,
  addReferencePoint,
  updateReferencePoint,
  deleteReferencePoint,
  restoreReferencePoint,
  renameMap,
  setMapOverlayColor,
} from "../../lib/db.js";
import {
  DEFAULT_OVERLAY_COLOR,
  hexToHsl,
  spectrumOverlayColor,
} from "../../lib/overlayColor.js";
import { clearFeedbackAttachment, getFeedbackAttachment } from "../../lib/feedback.js";
import assert from "node:assert/strict";

const SPECTRUM_BASE = hexToHsl(DEFAULT_OVERLAY_COLOR);
const spectrumColor = (hue) => spectrumOverlayColor(hue, SPECTRUM_BASE.s, SPECTRUM_BASE.l);
const rgbCss = (hex) => {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgb(${value >> 16}, ${(value >> 8) & 255}, ${value & 255})`;
};

const maplibreState = vi.hoisted(() => ({ maps: [], markers: [] }));

vi.mock("../../lib/db.js", () => ({
  getMap: vi.fn(),
  getReferencePoints: vi.fn(),
  addReferencePoint: vi.fn(),
  updateReferencePoint: vi.fn(),
  deleteReferencePoint: vi.fn(),
  restoreReferencePoint: vi.fn(),
  renameMap: vi.fn(),
  setMapOverlayColor: vi.fn(),
}));

const mockMapClasses = () => ({
  Map: class {
    constructor(options) {
      this.options = options;
      this.handlers = {};
      this.sources = {};
      this.layers = {};
      this.controls = [];
      this.removed = false;
      maplibreState.maps.push(this);
    }
    on(event, cb) {
      this.handlers[event] =
        event === 'click' ? (e = {}) => cb({ point: { x: 100, y: 100 }, ...e }) : cb;
      return this;
    }
    addControl(control) {
      this.controls.push(control);
      return this;
    }
    addSource(id, source) {
      this.sources[id] = {
        ...source,
        data: source.data,
        setData: (data) => {
          this.sources[id].data = data;
        },
      };
      return this;
    }
    getSource(id) { return this.sources[id]; }
    removeSource(id) { delete this.sources[id]; }
    addLayer(layer) { this.layers[layer.id] = layer; return this; }
    removeLayer(id) { delete this.layers[id]; }
    getLayer(id) { return this.layers[id]; }
    setPaintProperty(id, prop, value) {
      if (this.layers[id]) this.layers[id].paint[prop] = value;
      return this;
    }
    setCenter() { return this; }
    setZoom() { return this; }
    getZoom() { return this.zoom ?? 2; }
    easeTo(options) {
      this.easeToCalls = [...(this.easeToCalls || []), options];
      return this;
    }
    fitBounds() { return this; }
    resize() { return this; }
    remove() { this.removed = true; }
    project() { return { x: 0, y: 0 }; }
    unproject() { return { lng: 0, lat: 0 }; }
  },
  Marker: class {
    constructor(options = {}) {
      this.options = options;
      this.removed = false;
      maplibreState.markers.push(this);
    }
    setLngLat(lngLat) {
      this.lngLat = lngLat;
      return this;
    }
    addTo() { return this; }
    remove() { this.removed = true; }
    getElement() { return this.options.element; }
  },
  NavigationControl: class {
    constructor(options) {
      this.options = options;
    }
  },
});

vi.mock("maplibre-gl", () => {
  const classes = mockMapClasses();
  return {
    ...classes,
    default: classes,
  };
});

class MapImage extends FakeImage {
  constructor() {
    super();
    this.width = 800;
    this.height = 600;
  }
}

// The viewer's image is 800x600, so the single divisor is 800. These points
// describe the same pixels as the old (100,100) and (700,500): u = x / 800.
const IMAGE_DIVISOR = 800;
const REF_POINTS = [
  { id: 1, mapId: 1, u: 100 / IMAGE_DIVISOR, v: 100 / IMAGE_DIVISOR, lon: -74.0, lat: 40.0, accuracy: null },
  { id: 2, mapId: 1, u: 700 / IMAGE_DIVISOR, v: 500 / IMAGE_DIVISOR, lon: -73.0, lat: 41.0, accuracy: null },
];

/** Where a stored point sits, in image pixels. */
function pointPixels(point) {
  return { x: point.u * IMAGE_DIVISOR, y: point.v * IMAGE_DIVISOR };
}

/** Resolves on the next animation frame, when the viewer's scheduled render runs. */
function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/**
 * Lets pending promises settle and the scheduled render paint. The viewer draws
 * from requestAnimationFrame, so waiting for a frame is exact where a fixed
 * sleep is a guess. An animated transition needs a second frame: the animation
 * step runs on the first and schedules the draw for the next.
 */
async function settle(frames = 1) {
  await flushPromises();
  for (let i = 0; i < frames; i += 1) {
    await nextFrame();
  }
  await flushPromises();
}

/**
 * Applies view transitions in one step, as the app does when the reader asks
 * for reduced motion. Tests that assert only the final transform use this
 * instead of waiting out the animation.
 */
function stubReducedMotion() {
  const original = window.matchMedia;
  window.matchMedia = vi.fn(() => ({ matches: true }));
  return () => {
    window.matchMedia = original;
  };
}

function firstWatchId() {
  const watchers = globalThis.__geolocationTestUtil.getWatchers();
  const entries = watchers.entries();
  const list = [...entries];
  const first = list[0];
  const id = first[0];
  return id;
}

function lastWatcher() {
  const entries = [...globalThis.__geolocationTestUtil.getWatchers().entries()];
  return entries[entries.length - 1];
}

function lastWatchId() {
  return lastWatcher()[0];
}

async function mountViewer() {
  const result = render(MapViewer, { props: { mapId: "1" } });
  await flushPromises();
  return result;
}

/**
 * The debug overlay is behind `?debug` since the menu item became "Report a
 * bug"; mount with the flag and put the URL back so later tests are unaffected.
 */
async function mountViewerWithDebug() {
  window.history.replaceState(null, "", "/?debug");
  try {
    return await mountViewer();
  } finally {
    window.history.replaceState(null, "", "/");
  }
}

function openMenu() {
  fireEvent.click(screen.getByRole("button", { name: /Open menu/ }));
}

function menuItem(name) {
  return screen.getByRole("button", { name });
}

function clickMenuItem(name) {
  openMenu();
  fireEvent.click(menuItem(name));
}

function clickCanvasAt(x, y) {
  const canvas = document.querySelector("canvas");
  fireEvent.click(canvas, { clientX: x, clientY: y });
}

function pointsModeButton() {
  return screen.getByRole("button", { name: /Reference points/ });
}

function isPointsMode() {
  return pointsModeButton().getAttribute("aria-pressed") === "true";
}

async function enablePointsMode() {
  if (!isPointsMode()) {
    fireEvent.click(pointsModeButton());
    await flushPromises();
  }
}

async function openAddPointSheet(screenX = 512, screenY = 384) {
  await enablePointsMode();
  clickCanvasAt(screenX, screenY);
  await screen.findByRole("button", { name: /I'm here/ });
}

async function openManualEntry() {
  await openAddPointSheet();
  fireEvent.click(await screen.findByRole("button", { name: /Enter coordinates/ }));
  await screen.findByLabelText("Coordinates");
}

async function openGroundingPanel() {
  fireEvent.click(await screen.findByRole("button", { name: /Use online map/ }));
  await screen.findByLabelText(/Ground point/);
  await waitFor(() => expect(maplibreState.maps.length).toBeGreaterThan(0));
  await flushPromises();
  await settle();
}

async function openMapPicker() {
  await openAddPointSheet();
  await openGroundingPanel();
}

/** The panel's Image and Ground readout values, in order. */
function groundingReadout() {
  return [...document.querySelectorAll(".grounding-readout-value")]
    .map((element) => element.textContent.trim());
}

async function addPointHere() {
  await openAddPointSheet();
  fireEvent.click(await screen.findByRole("button", { name: /I'm here/ }));
  await flushPromises();
}

beforeEach(() => {
  localStorage.clear();
  clearFeedbackAttachment();
  window.location.hash = "";
  maplibreState.maps.length = 0;
  maplibreState.markers.length = 0;
  getMap.mockReset();
  getReferencePoints.mockReset();
  addReferencePoint.mockReset();
  updateReferencePoint.mockReset();
  deleteReferencePoint.mockReset();
  restoreReferencePoint.mockReset();
  renameMap.mockReset();
  setMapOverlayColor.mockReset();
  getMap.mockResolvedValue({ id: 1, imageBlob: { blob: true } });
  getReferencePoints.mockResolvedValue([]);
  vi.stubGlobal("Image", MapImage);
});

describe("MapViewer image loading", () => {
  it("sets the image source to the map blob URL, not null", async () => {
    const instances = [];
    class TrackingImage extends FakeImage {
      constructor() {
        super();
        this.width = 800;
        this.height = 600;
        instances.push(this);
      }
    }
    vi.stubGlobal("Image", TrackingImage);

    await mountViewer();
    await flushPromises();

    assert.equal(instances.length, 1);
    assert.match(String(instances[0].src), /^blob:/);
  });

  it("does not draw a broken image and reports the failure", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    class BrokenImage extends FakeImage {
      set src(value) {
        this.srcValue = value;
        queueMicrotask(() => {
          this.complete = true;
          if (this.onerror) this.onerror();
        });
      }
      get src() { return this.srcValue; }
    }
    vi.stubGlobal("Image", BrokenImage);

    const result = render(MapViewer, { props: { mapId: "1" } });
    await flushPromises();

    // Interacting schedules a render, which must not reach drawImage on the
    // broken image.
    clickCanvasAt(512, 384);
    await settle();
    const ctxCalls = globalThis.__canvasTestUtil.getCtxCalls();
    assert.equal(ctxCalls.filter(([m]) => m === "drawImage").length, 0);
    assert.ok(errorSpy.mock.calls.some(([msg]) => /Failed to load map image/.test(msg)));

    result.unmount();
    errorSpy.mockRestore();
  });
});

describe("MapViewer pointer input", () => {
  function canvas() {
    return document.querySelector("canvas");
  }

  function touchStart(x, y) {
    fireEvent.touchStart(canvas(), { touches: [{ clientX: x, clientY: y }] });
  }

  function touchMove(x, y) {
    fireEvent.touchMove(canvas(), { touches: [{ clientX: x, clientY: y }] });
  }

  function touchEnd(x, y) {
    fireEvent.touchEnd(canvas(), { changedTouches: [{ clientX: x, clientY: y }] });
  }

  it("starts a new point when the map is tapped", async () => {
    await mountViewer();

    // Browsers emit a compatibility click after a tap on a touch device.
    touchStart(512, 384);
    touchEnd(512, 384);
    clickCanvasAt(512, 384);

    await screen.findByText(/Add reference point/);
    await screen.findByRole("button", { name: /I'm here/ });
  });

  it("pans on drag without starting a new point", async () => {
    await mountViewer();
    await settle();

    // Each render emits the view translate first, then the image-centering
    // translate, so the view offset is the second-to-last translate call.
    const viewOffset = () => {
      const calls = globalThis.__canvasTestUtil
        .getCtxCalls()
        .filter(([method]) => method === "translate");
      return calls[calls.length - 2][1];
    };
    const before = viewOffset();

    // A drag pans and produces no click, so no point is added.
    touchStart(512, 384);
    touchMove(600, 450);
    touchMove(700, 500);
    touchEnd(700, 500);
    await settle();

    assert.equal(screen.queryByText(/Add reference point/), null);

    // The view followed the finger by the full drag delta.
    const after = viewOffset();
    assert.equal(after[0] - before[0], 700 - 512);
    assert.equal(after[1] - before[1], 500 - 384);
  });

  it("ignores the trailing click after a mouse drag", async () => {
    await mountViewer();
    const canvas = document.querySelector("canvas");

    fireEvent.mouseDown(canvas, { clientX: 512, clientY: 384 });
    fireEvent.mouseMove(canvas, { clientX: 600, clientY: 450 });
    fireEvent.mouseUp(canvas, { clientX: 600, clientY: 450 });
    // Browsers still emit a click after a mouse drag.
    fireEvent.click(canvas, { clientX: 600, clientY: 450 });
    await settle();

    assert.equal(screen.queryByText(/Add reference point/), null);
  });

  function lastScale() {
    const calls = globalThis.__canvasTestUtil
      .getCtxCalls()
      .filter(([method]) => method === "scale");
    return calls.length ? calls[calls.length - 1][1][0] : null;
  }

  function lastViewTranslate() {
    const calls = globalThis.__canvasTestUtil
      .getCtxCalls()
      .filter(([method]) => method === "translate");
    return calls[calls.length - 2][1];
  }

  it("animates the double-tap zoom about the tapped point", async () => {
    getReferencePoints.mockResolvedValue(REF_POINTS);
    await mountViewer();
    await settle();
    assert.equal(isPointsMode(), false);

    const canvasWidth = window.innerWidth;
    const canvasHeight = window.innerHeight;
    const startScale = Math.min(canvasWidth / 800, canvasHeight / 600) * 0.9;
    const tapX = canvasWidth / 2 + 100;
    const tapY = canvasHeight / 2 - 60;
    const secondX = tapX + 2;
    const secondY = tapY + 1;

    globalThis.__canvasTestUtil.reset();
    touchStart(tapX, tapY);
    touchEnd(tapX, tapY);
    touchStart(secondX, secondY);
    touchEnd(secondX, secondY);

    // The zoom is animated, so it is only partway through shortly after the tap.
    await settle(2);
    const midScale = lastScale();
    assert.ok(midScale > startScale, `mid scale ${midScale}`);
    assert.ok(midScale < startScale * 2, `mid scale ${midScale}`);

    // Wait for the transition to finish rather than guessing its duration.
    await waitFor(() => {
      assert.ok(Math.abs(lastScale() - startScale * 2) < 1e-9);
    });

    // The image point under the second tap stays there: the view translate
    // moves away from it by the extra scale.
    const translate = lastViewTranslate();
    assert.ok(Math.abs(translate[0] - (2 * (canvasWidth / 2) - secondX)) < 1e-9);
    assert.ok(Math.abs(translate[1] - (2 * (canvasHeight / 2) - secondY)) < 1e-9);
  });

  it("does not zoom when taps are too far apart", async () => {
    getReferencePoints.mockResolvedValue(REF_POINTS);
    await mountViewer();
    await settle();

    globalThis.__canvasTestUtil.reset();
    touchStart(200, 200);
    touchEnd(200, 200);
    touchStart(400, 400);
    touchEnd(400, 400);
    await settle();

    assert.equal(lastScale(), null);
  });

  it("does not treat a tap after a drag as a double tap", async () => {
    getReferencePoints.mockResolvedValue(REF_POINTS);
    await mountViewer();
    await settle();

    touchStart(400, 400);
    touchEnd(400, 400);
    // A drag starting elsewhere breaks the tap chain.
    touchStart(600, 600);
    touchMove(700, 700);
    touchEnd(700, 700);
    await settle();

    globalThis.__canvasTestUtil.reset();
    touchStart(400, 400);
    touchEnd(400, 400);
    await settle();

    assert.equal(lastScale(), null);
  });

  it("does not zoom on a double tap in points mode", async () => {
    await mountViewer();
    await settle();
    assert.equal(isPointsMode(), true);

    globalThis.__canvasTestUtil.reset();
    touchStart(512, 384);
    touchEnd(512, 384);
    touchStart(512, 384);
    touchEnd(512, 384);
    await settle();

    assert.equal(lastScale(), null);
  });

  it("clamps double-tap zoom at the maximum scale", async () => {
    getReferencePoints.mockResolvedValue(REF_POINTS);
    await mountViewer();
    await settle();

    const restoreReducedMotion = stubReducedMotion();
    try {
      // Four double taps would exceed 10x, so the scale clamps; the next one is
      // a no-op. Reduced motion applies each step immediately, so the taps need
      // no waits between them.
      for (let i = 0; i < 4; i++) {
        touchStart(512, 384);
        touchEnd(512, 384);
        touchStart(512, 384);
        touchEnd(512, 384);
      }
      await settle();
      assert.equal(lastScale(), 10);

      globalThis.__canvasTestUtil.reset();
      touchStart(512, 384);
      touchEnd(512, 384);
      touchStart(512, 384);
      touchEnd(512, 384);
      await settle();
      assert.equal(lastScale(), null);
    } finally {
      restoreReducedMotion();
    }
  });

  it("applies the zoom immediately when reduced motion is requested", async () => {
    const restoreReducedMotion = stubReducedMotion();
    try {
      getReferencePoints.mockResolvedValue(REF_POINTS);
      await mountViewer();
      await settle();

      const canvasWidth = window.innerWidth;
      const canvasHeight = window.innerHeight;
      const startScale = Math.min(canvasWidth / 800, canvasHeight / 600) * 0.9;

      globalThis.__canvasTestUtil.reset();
      touchStart(512, 384);
      touchEnd(512, 384);
      touchStart(512, 384);
      touchEnd(512, 384);
      await settle();

      assert.ok(Math.abs(lastScale() - startScale * 2) < 1e-9);
    } finally {
      restoreReducedMotion();
    }
  });

  function twoFingerTouches(x1, y1, x2, y2) {
    return [
      { clientX: x1, clientY: y1 },
      { clientX: x2, clientY: y2 },
    ];
  }

  it("pans with the two-finger center while pinching", async () => {
    await mountViewer();
    await settle();

    const viewOffset = () => {
      const calls = globalThis.__canvasTestUtil
        .getCtxCalls()
        .filter(([method]) => method === "translate");
      return calls[calls.length - 2][1];
    };
    const before = viewOffset();

    // After fitImageToCanvas the canvas (1024x768) centers the 800x600 image
    // at (512, 384); the gesture starts there with the view translate sitting
    // exactly on the pinch center. Fingers start symmetric about that point
    // 100px apart, then spread to 200px apart while moving down-right by
    // (+50, +30).
    fireEvent.touchStart(
      canvas(),
      { touches: twoFingerTouches(462, 384, 562, 384) },
    );
    fireEvent.touchMove(
      canvas(),
      { touches: twoFingerTouches(462, 414, 662, 414) },
    );
    await settle();

    const after = viewOffset();
    // The view follows the fingers' center: zooming alone would keep the map
    // put, so the delta is the pan. The pre-fix code moved it to (-50, -30).
    assert.ok(after[0] - before[0] > 0, `x moved ${after[0] - before[0]}`);
    assert.ok(after[1] - before[1] > 0, `y moved ${after[1] - before[1]}`);
    assert.equal(after[0] - before[0], 50);
    assert.equal(after[1] - before[1], 30);
  });
});

describe("MapViewer menu", () => {
  it("shows one icon-only menu button and no menu actions until opened", async () => {
    await mountViewer();

    const menuButton = screen.getByRole("button", { name: /Open menu/ });
    assert.equal(menuButton.textContent.trim(), "");
    assert.ok(menuButton.querySelector("svg"), "menu button should be an icon");
    assert.equal(screen.queryByRole("button", { name: /Report a bug/ }), null);
    assert.equal(screen.queryByRole("button", { name: /Export/ }), null);
    // The locate control is deliberately not a menu action.
    assert.ok(screen.getByRole("button", { name: /Center on me/ }));

    // Points mode is its own top-left mode button, not a menu action.
    const pointsButton = pointsModeButton();
    assert.equal(pointsButton.getAttribute("aria-pressed"), "true");
    assert.equal(pointsButton.textContent.trim(), "");
    assert.ok(pointsButton.querySelector("svg"), "points button should be an icon");

    openMenu();
    const items = Array.from(document.querySelectorAll(".menu-item"));
    assert.deepEqual(
      items.map((item) => item.textContent.trim()),
      ["Rename", "Color", "Grid", "Report a bug", "Export map", "Exit"],
    );

    // Network-style share glyph, not the Apple box-with-arrow.
    const exportItem = screen.getByRole("button", { name: /^Export map$/ });
    assert.equal(exportItem.querySelectorAll("svg circle").length, 3);
  });

  it("closes on Escape and on a backdrop tap", async () => {
    await mountViewer();
    openMenu();
    fireEvent.keyDown(window, { key: "Escape" });
    assert.equal(screen.queryByRole("button", { name: /Report a bug/ }), null);

    openMenu();
    fireEvent.click(document.querySelector(".menu-backdrop"));
    assert.equal(screen.queryByRole("button", { name: /Report a bug/ }), null);
  });

  it("closes after an action is chosen", async () => {
    await mountViewer();
    clickMenuItem(/Grid/);
    const menuButton = screen.getByRole("button", { name: /Open menu/ });
    assert.equal(menuButton.getAttribute("aria-expanded"), "false");
    assert.equal(screen.queryByRole("button", { name: /Report a bug/ }), null);
  });

  it("reports a bug with a log that carries the coordinates", async () => {
    await mountViewer();
    const id = firstWatchId();
    globalThis.__geolocationTestUtil.emitWatchPosition(id, {
      latitude: 40.5,
      longitude: -73.5,
      accuracy: 20,
    });
    await flushPromises();

    clickMenuItem(/Report a bug/);

    const stored = await waitFor(() => {
      const attachment = getFeedbackAttachment();
      assert.ok(attachment, "the log is prepared before the page opens");
      return attachment;
    });
    assert.equal(stored.app, "muaps");
    assert.match(stored.text, /Build: v\d/);
    assert.match(stored.text, /GPS fix: 40\.500000, -73\.500000 \(±20 m\)/);
    assert.match(stored.text, /Drop the log on the feedback page/);
    assert.equal(window.location.hash, "#feedback");
  });
});

describe("MapViewer rename", () => {
  async function openRename(name = "Old town plan") {
    getMap.mockResolvedValue({
      id: 1,
      name,
      imageBlob: new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }),
      imageWidth: 800,
      imageHeight: 600,
    });
    await mountViewer();
    await settle();
    clickMenuItem(/Rename/);
    return screen.findByRole("dialog");
  }

  it("renames the map from the menu", async () => {
    renameMap.mockResolvedValue({ id: 1, name: "New plan", imageBlob: { blob: true } });
    const dialog = await openRename();

    const input = dialog.querySelector("input");
    assert.equal(input.value, "Old town plan");

    await fireEvent.input(input, { target: { value: "New plan" } });
    await fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));

    await waitFor(() => assert.deepEqual(renameMap.mock.calls[0], [1, "New plan"]));
    await waitFor(() => assert.equal(screen.queryByRole("dialog"), null));
  });

  it("closes without writing when the rename is cancelled", async () => {
    await openRename();
    await fireEvent.click(screen.getByRole("button", { name: /^Cancel$/ }));

    assert.equal(renameMap.mock.calls.length, 0);
    assert.equal(screen.queryByRole("dialog"), null);
  });

  it("does not write when the name is unchanged", async () => {
    await openRename();
    await fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));

    assert.equal(renameMap.mock.calls.length, 0);
    assert.equal(screen.queryByRole("dialog"), null);
  });

  it("alerts when renaming fails", async () => {
    const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => {});
    renameMap.mockRejectedValue(new Error("nope"));
    const dialog = await openRename();

    const input = dialog.querySelector("input");
    await fireEvent.input(input, { target: { value: "New plan" } });
    await fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));

    await waitFor(() => assert.ok(
      alertSpy.mock.calls.some(([message]) => message === "Failed to rename map"),
    ));
    alertSpy.mockRestore();
  });
});

describe("MapViewer map color", () => {
  function stubColoredMap(color = "#047857") {
    getMap.mockResolvedValue({
      id: 1,
      name: "Old town plan",
      imageBlob: new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }),
      imageWidth: 800,
      imageHeight: 600,
      overlayColor: color,
    });
  }

  async function openColorDialog(color) {
    stubColoredMap(color);
    await mountViewer();
    await settle();
    clickMenuItem(/^Color$/);
    return screen.findByRole("dialog");
  }

  async function setSpectrum(hue = 0) {
    await fireEvent.input(screen.getByLabelText("Color"), { target: { value: String(hue) } });
  }

  function openSwatch() {
    openMenu();
    return document.querySelector(".menu-swatch");
  }

  it("shows the map colour in the menu and opens the dialog with it", async () => {
    stubColoredMap("#047857");
    await mountViewer();
    await settle();

    assert.equal(openSwatch().style.backgroundColor, "rgb(4, 120, 87)");

    fireEvent.click(menuItem(/^Color$/));
    const dialog = await screen.findByRole("dialog");
    assert.equal(
      Math.round(Number(dialog.querySelector(".color-spectrum").value)),
      Math.round(hexToHsl("#047857").h),
    );
  });

  it("saves a new colour and updates the menu swatch", async () => {
    const expected = spectrumColor(0);
    setMapOverlayColor.mockResolvedValue({ id: 1, overlayColor: expected });
    await openColorDialog("#047857");

    await setSpectrum(0);
    await fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));

    await waitFor(() => assert.deepEqual(setMapOverlayColor.mock.calls[0], [1, expected]));
    await waitFor(() => assert.equal(screen.queryByRole("dialog"), null));

    assert.equal(openSwatch().style.backgroundColor, rgbCss(expected));
  });

  it("previews changes live and restores the old colour on cancel", async () => {
    await openColorDialog("#047857");

    await setSpectrum(0);
    assert.equal(screen.getByLabelText("Color").value, "0");
    assert.equal(setMapOverlayColor.mock.calls.length, 0);

    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    assert.equal(screen.queryByRole("dialog"), null);
    assert.equal(openSwatch().style.backgroundColor, "rgb(4, 120, 87)");
  });

  it("shows the reference-point flags while choosing a colour", async () => {
    getReferencePoints.mockResolvedValue(REF_POINTS);
    await openColorDialog("#047857");

    await waitFor(() => assert.ok(
      globalThis.__canvasTestUtil.getCtxCalls().some(([method, args]) => method === "fillText" && args[0] === "2"),
    ));
  });

  it("closes without writing when the colour is unchanged", async () => {
    await openColorDialog("#047857");
    await fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));

    assert.equal(setMapOverlayColor.mock.calls.length, 0);
    assert.equal(screen.queryByRole("dialog"), null);
  });

  it("alerts when saving the colour fails and keeps the old colour", async () => {
    const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => {});
    setMapOverlayColor.mockRejectedValue(new Error("nope"));
    await openColorDialog("#047857");

    await setSpectrum(0);
    await fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));

    await waitFor(() => assert.ok(
      alertSpy.mock.calls.some(([message]) => message === "Failed to change map color"),
    ));
    assert.equal(openSwatch().style.backgroundColor, "rgb(4, 120, 87)");
    alertSpy.mockRestore();
  });
});

describe("MapViewer GPS flows", () => {
  it("sets the image half on the photo and the ground half on the map", async () => {
    maplibreState.maps.length = 0;
    maplibreState.markers.length = 0;

    await mountViewer();
    await openMapPicker();

    assert.equal(maplibreState.maps.length, 1);
    const map = maplibreState.maps[0];

    const imageBefore = groundingReadout()[0];
    assert.equal(groundingReadout()[1], "Tap the map");

    // A photo tap moves only the image half.
    clickCanvasAt(220, 220);
    await flushPromises();
    const imageAfter = groundingReadout()[0];
    assert.notEqual(imageAfter, imageBefore);
    assert.equal(groundingReadout()[1], "Tap the map");

    // A map tap moves only the ground half and adds the chosen pin.
    map.handlers.click({ lngLat: { lng: -74.006, lat: 40.7128 } });
    await flushPromises();
    assert.equal(groundingReadout()[1], "40.712800, -74.006000");
    assert.equal(groundingReadout()[0], imageAfter);
    assert.ok(maplibreState.markers.some((marker) => marker.lngLat?.[0] === -74.006));

    // A second map tap moves the pin without touching the image half.
    map.handlers.click({ lngLat: { lng: -73.99, lat: 40.71 } });
    await flushPromises();
    assert.equal(groundingReadout()[1], "40.710000, -73.990000");
    assert.equal(groundingReadout()[0], imageAfter);
  });

  it("opens the online map on the fitted footprint", async () => {
    maplibreState.maps.length = 0;
    maplibreState.markers.length = 0;
    getReferencePoints.mockResolvedValue(REF_POINTS);

    await mountViewer();
    await openMapPicker();

    const map = maplibreState.maps[0];
    assert.ok(Array.isArray(map.options.bounds), "expected a fitted footprint");
    const [[minLon, minLat], [maxLon, maxLat]] = map.options.bounds;
    assert.ok(minLon <= -74 && maxLon >= -73);
    assert.ok(minLat <= 40 && maxLat >= 41);
    assert.equal(map.options.fitBoundsOptions.maxZoom, 17);
    // The footprint outline is added once the map reports its style is ready.
    map.handlers.load();
    assert.ok(map.getSource("grounding-footprint"));
    assert.ok(map.getLayer("grounding-footprint-line"));
  });

  it("shows the live watch and enables I'm here with the current fix", async () => {
    await mountViewer();

    const [watchId, watcher] = lastWatcher();
    assert.deepEqual(watcher.options, {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 1000,
    });

    await openAddPointSheet();

    const here = screen.getByRole("button", { name: /I'm here/ });
    assert.equal(here.disabled, true);

    globalThis.__geolocationTestUtil.emitWatchPosition(watchId, {
      latitude: 40.7128,
      longitude: -74.006,
      accuracy: 10,
    });
    await flushPromises();

    assert.equal(here.disabled, false);
    await screen.findByText(/40.712800/);
    await screen.findByText(/±10 m/);
    await screen.findByText(/Good/);
  });

  it("uses the current position immediately when opening the sheet", async () => {
    await mountViewer();

    globalThis.__geolocationTestUtil.emitWatchPosition(lastWatchId(), {
      latitude: 40.7128,
      longitude: -74.006,
      accuracy: 10,
    });
    await flushPromises();

    await openAddPointSheet();
    const here = screen.getByRole("button", { name: /I'm here/ });
    assert.equal(here.disabled, false);
    await screen.findByText(/40.712800/);
  });

  it("keeps updating the fix until I'm here is tapped", async () => {
    addReferencePoint.mockResolvedValue(10);
    await mountViewer();
    await openAddPointSheet();

    const watchId = lastWatchId();
    globalThis.__geolocationTestUtil.emitWatchPosition(watchId, {
      latitude: 40.7128,
      longitude: -74.006,
      accuracy: 10,
    });
    await flushPromises();
    await screen.findByText(/40.712800/);

    globalThis.__geolocationTestUtil.emitWatchPosition(watchId, {
      latitude: 40.7135,
      longitude: -74.0052,
      accuracy: 6,
    });
    await flushPromises();
    await screen.findByText(/40.713500/);
    await screen.findByText(/-74.005200/);
    await screen.findByText(/±6 m/);

    fireEvent.click(screen.getByRole("button", { name: /I'm here/ }));
    await flushPromises();

    const args = addReferencePoint.mock.calls[0][0];
    assert.equal(args.lat, 40.7135);
    assert.equal(args.lon, -74.0052);
    assert.equal(args.accuracy, 6);
  });

  it("clears the viewer's watch on destroy", async () => {
    const result = await mountViewer();
    assert.equal(globalThis.__geolocationTestUtil.getWatchers().size, 1);

    result.unmount();
    assert.equal(globalThis.__geolocationTestUtil.getWatchers().size, 0);
  });

  it("keeps one watch and closes the sheet without starting another", async () => {
    await mountViewer();
    assert.equal(globalThis.__geolocationTestUtil.getWatchers().size, 1);
    await openAddPointSheet();
    assert.equal(globalThis.__geolocationTestUtil.getWatchers().size, 1);

    globalThis.__geolocationTestUtil.emitWatchPosition(lastWatchId(), {
      latitude: 40.7128,
      longitude: -74.006,
      accuracy: 10,
    });
    await flushPromises();

    fireEvent.click(document.querySelector(".point-sheet-backdrop"));
    await flushPromises();

    assert.equal(globalThis.__geolocationTestUtil.getWatchers().size, 1);
    assert.equal(screen.queryByRole("button", { name: /I'm here/ }), null);
  });

  it("keeps the last fix visible if the GPS watch errors after a fix", async () => {
    await mountViewer();
    await openAddPointSheet();

    const watchId = lastWatchId();
    globalThis.__geolocationTestUtil.emitWatchPosition(watchId, {
      latitude: 40.7128,
      longitude: -74.006,
      accuracy: 10,
    });
    await flushPromises();
    await screen.findByText(/40.712800/);

    globalThis.__geolocationTestUtil.emitWatchError(watchId, "timeout");
    await flushPromises();

    await screen.findByText(/showing the last known location/);
    await screen.findByText(/GPS error: timeout/);
    await screen.findByText(/40.712800/);
    assert.equal(screen.getByRole("button", { name: /I'm here/ }).disabled, false);
  });

  it("shows a GPS error and retries via Try Again", async () => {
    await mountViewer();
    await openAddPointSheet();

    const firstId = lastWatchId();
    globalThis.__geolocationTestUtil.emitWatchError(firstId, "denied");
    await flushPromises();
    await screen.findByText("GPS error: denied");

    fireEvent.click(screen.getByRole("button", { name: /Try Again/ }));
    await flushPromises();

    const retryId = lastWatchId();
    assert.notEqual(retryId, firstId);
    globalThis.__geolocationTestUtil.emitWatchPosition(retryId, {
      latitude: 40.0,
      longitude: -74.0,
      accuracy: null,
    });
    await flushPromises();
    await screen.findByText(/40.000000/);
  });

  it("reports when geolocation is unsupported", async () => {
    const geo = navigator.geolocation;
    delete navigator.geolocation;

    try {
      await mountViewer();
      await openAddPointSheet();
      await screen.findByText("Geolocation not supported");
    } finally {
      navigator.geolocation = geo;
    }
  });

  it("accepts valid manual coordinates and enables Save", async () => {
    await mountViewer();
    await openManualEntry();

    const input = screen.getByLabelText("Coordinates");
    fireEvent.input(input, { target: { value: "40.7128, -74.0060" } });
    await flushPromises();

    const confirmation = screen.getByRole("status");
    assert.match(confirmation.textContent, /Latitude 40\.712800/);
    assert.match(confirmation.textContent, /Longitude -74\.006000/);
    assert.equal(screen.getByText("Save Point").disabled, false);
  });

  it("shows generic coordinate examples without a fix", async () => {
    await mountViewer();
    await openManualEntry();

    const input = screen.getByLabelText("Coordinates");
    const hint = screen.getByText(/Examples:/);
    assert.equal(input.placeholder, "e.g. 44.50417N 32.25833W");
    assert.match(hint.textContent, /44\.50417, -32\.25833/);
    assert.match(hint.textContent, /44 30 15 N 32 15 30 W/);
    assert.doesNotMatch(hint.textContent, /44\.50417N 32\.25833W/);

    fireEvent.input(input, { target: { value: "44.5N 32.25W" } });
    await flushPromises();

    assert.equal(screen.queryByText(/Examples:/), null);
  });

  it("uses the fix captured when manual entry opens for the examples", async () => {
    await mountViewer();

    globalThis.__geolocationTestUtil.emitWatchPosition(lastWatchId(), {
      latitude: 40.7128,
      longitude: -74.006,
      accuracy: 10,
    });
    await flushPromises();

    await openManualEntry();
    const input = screen.getByLabelText("Coordinates");
    const hint = screen.getByText(/Examples:/);
    assert.equal(input.placeholder, "e.g. 40.71280N 74.00600W");
    assert.match(hint.textContent, /40\.71280, -74\.00600/);
    assert.match(hint.textContent, /40 42 46\.08 N 74 00 21\.6 W/);

    globalThis.__geolocationTestUtil.emitWatchPosition(lastWatchId(), {
      latitude: 41.0,
      longitude: -75.0,
      accuracy: 5,
    });
    await flushPromises();

    assert.equal(input.placeholder, "e.g. 40.71280N 74.00600W");
    assert.match(hint.textContent, /40\.71280, -74\.00600/);
  });

  it("does not wait for a fix before opening manual entry", async () => {
    await mountViewer();
    await openManualEntry();

    const input = screen.getByLabelText("Coordinates");
    assert.equal(input.placeholder, "e.g. 44.50417N 32.25833W");

    globalThis.__geolocationTestUtil.emitWatchPosition(lastWatchId(), {
      latitude: 40.7128,
      longitude: -74.006,
      accuracy: 10,
    });
    await flushPromises();

    assert.equal(input.placeholder, "e.g. 44.50417N 32.25833W");
    assert.match(screen.getByText(/Examples:/).textContent, /44\.50417, -32\.25833/);
  });

  it("saves a point parsed from a cardinal coordinate", async () => {
    addReferencePoint.mockResolvedValue(10);
    await mountViewer();
    await openManualEntry();

    fireEvent.input(screen.getByLabelText("Coordinates"), {
      target: { value: "40.7128N 74.0060W" },
    });
    await flushPromises();

    const confirmation = screen.getByRole("status");
    assert.match(confirmation.textContent, /Latitude 40\.712800/);
    assert.match(confirmation.textContent, /Longitude -74\.006000/);

    fireEvent.click(screen.getByText("Save Point"));
    await flushPromises();

    assert.equal(addReferencePoint.mock.calls.length, 1);
    const args = addReferencePoint.mock.calls[0][0];
    assert.equal(args.lat, 40.7128);
    assert.equal(args.lon, -74.006);
    assert.equal(args.accuracy, null);
  });

  it("rejects non-numeric manual coordinates", async () => {
    await mountViewer();
    await openManualEntry();

    const input = screen.getByLabelText("Coordinates");
    fireEvent.input(input, { target: { value: "abc" } });
    await flushPromises();

    assert.match(screen.getByRole("alert").textContent, /Could not read those coordinates/);
    assert.equal(screen.getByText("Save Point").disabled, true);
    assert.equal(window.alert.mock.calls.length, 0);
  });

  it("rejects out-of-range latitude", async () => {
    await mountViewer();
    await openManualEntry();

    const input = screen.getByLabelText("Coordinates");
    fireEvent.input(input, { target: { value: "91, -74.0060" } });
    await flushPromises();

    assert.match(screen.getByRole("alert").textContent, /Latitude must be between -90 and 90/);
    assert.equal(screen.getByText("Save Point").disabled, true);
  });

  it("debug modal shows a no-GPS message without position", async () => {
    await mountViewerWithDebug();
    await screen.findByText("No GPS data available");
  });

  it("debug modal shows position data and computed image coordinates", async () => {
    getReferencePoints.mockResolvedValue(REF_POINTS);
    await mountViewerWithDebug();

    const id = firstWatchId();
    globalThis.__geolocationTestUtil.emitWatchPosition(id, {
      latitude: 40.5,
      longitude: -73.5,
      accuracy: 20,
    });
    await flushPromises();

    await screen.findByText(/40.500000/);
    await screen.findByText(/-73.500000/);
    await screen.findByText(/20m/);

    const { geoToUV, calculateTransform } = await import("../../lib/transforms.js");
    const transform = calculateTransform(REF_POINTS);
    const computed = geoToUV(-73.5, 40.5, transform);
    await screen.findByText(
      new RegExp(`${computed.u.toFixed(3)}, ${computed.v.toFixed(3)}`)
    );
  });

  it("saves the reference point with pending image coords and current GPS coords", async () => {
    addReferencePoint.mockResolvedValue(10);
    await mountViewer();
    await openAddPointSheet();

    globalThis.__geolocationTestUtil.emitWatchPosition(lastWatchId(), {
      latitude: 40.7128,
      longitude: -74.006,
      accuracy: 10,
    });
    await flushPromises();

    fireEvent.click(screen.getByRole("button", { name: /I'm here/ }));
    await flushPromises();

    assert.equal(addReferencePoint.mock.calls.length, 1);
    const args = addReferencePoint.mock.calls[0][0];
    assert.equal(args.mapId, 1);
    // The pending point was captured at the centre of the 800x600 image.
    assert.equal(args.u, 400 / IMAGE_DIVISOR);
    assert.equal(args.v, 300 / IMAGE_DIVISOR);
    assert.equal(args.lon, -74.006);
    assert.equal(args.lat, 40.7128);
    assert.equal(args.accuracy, 10);
    assert.ok(!screen.queryByText(/Add reference point/));
  });

  it("previews the new point with a dashed ghost flag", async () => {
    await mountViewer();
    await openAddPointSheet();

    const dashed = globalThis.__canvasTestUtil
      .getCtxCalls()
      .filter(([method, args]) => method === "setLineDash" && Array.isArray(args[0]) && args[0].length > 0);
    assert.ok(dashed.length > 0, "the pending flag is drawn dashed");
  });
});

describe("MapViewer center on user", () => {
  function centerButton() {
    return screen.getByRole("button", { name: /Center on me/ });
  }

  it("stays outside the menu as a standalone crosshair control", async () => {
    await mountViewer();

    const button = centerButton();
    assert.equal(button.classList.contains("center-user-btn"), true);
    assert.equal(button.closest(".menu-panel"), null);
    assert.equal(button.disabled, true);

    // Before the first fix the control shows a spinner, so waiting for a
    // position looks like work rather than an inert button.
    assert.equal(button.getAttribute("aria-busy"), "true");
    assert.ok(button.querySelector("svg.icon-spin"), "spinner svg should be present");
    assert.equal(button.querySelector("svg.center-user-icon").querySelector("circle"), null);

    globalThis.__geolocationTestUtil.emitWatchPosition(firstWatchId(), {
      latitude: 40.5,
      longitude: -73.5,
      accuracy: 10,
    });
    await flushPromises();

    // With a fix the control is a crosshair, not a target/emoji: circle plus
    // four arms. It stays disabled until the map has a georeference.
    assert.notEqual(button.getAttribute("aria-busy"), "true");
    assert.equal(button.querySelector("svg.icon-spin"), null);
    const svg = button.querySelector("svg.center-user-icon");
    assert.ok(svg, "crosshair svg should be present");
    assert.equal(svg.getAttribute("aria-hidden"), "true");
    assert.equal(svg.getAttribute("stroke"), "currentColor");
    assert.equal(svg.querySelector("circle").getAttribute("r"), "7");
    assert.equal(svg.querySelectorAll("line").length, 4);

    // Opening the menu must not absorb the locate control, and the old
    // centred control bar is gone.
    openMenu();
    assert.equal(button.closest(".menu-panel"), null);
    assert.equal(document.querySelector(".controls"), null);
  });

  function viewOffset() {
    const calls = globalThis.__canvasTestUtil
      .getCtxCalls()
      .filter(([method]) => method === "translate");
    return calls[calls.length - 2][1];
  }

  it("disables the button until a GPS position and a geo transform are available", async () => {
    await mountViewer();
    assert.equal(centerButton().disabled, true);

    const id = firstWatchId();
    globalThis.__geolocationTestUtil.emitWatchPosition(id, {
      latitude:  40.5,
      longitude: -73.5,
      accuracy:  10,
    });
    await flushPromises();
    // Reference points are empty, so GPS cannot be mapped onto the image.
    assert.equal(centerButton().disabled, true);
  });

  it("eases the pan toward the user instead of snapping", async () => {
    getReferencePoints.mockResolvedValue(REF_POINTS);
    await mountViewer();
    await settle();
    const start = viewOffset();

    const id = firstWatchId();
    // Off-centre on the image, so the transition has a real distance to cover.
    globalThis.__geolocationTestUtil.emitWatchPosition(id, {
      latitude:  40.25,
      longitude: -73.7,
      accuracy:  10,
    });
    await flushPromises();

    globalThis.__canvasTestUtil.reset();
    fireEvent.click(centerButton());
    await settle(2);
    const mid = viewOffset();

    // Wait until the transition stops moving rather than guessing its duration.
    let previous = null;
    await waitFor(() => {
      const current = viewOffset();
      const settled = previous !== null
        && current[0] === previous[0]
        && current[1] === previous[1];
      previous = current;
      assert.ok(settled, "still moving");
    });
    const end = viewOffset();

    // Partway through the transition the view has left its start but has not
    // reached the centred offset yet.
    assert.ok(Math.abs(mid[0] - start[0]) > 1, `mid x ${mid[0]} vs start ${start[0]}`);
    assert.ok(Math.abs(mid[1] - start[1]) > 1, `mid y ${mid[1]} vs start ${start[1]}`);
    assert.ok(Math.abs(mid[0] - end[0]) > 1, `mid x ${mid[0]} vs end ${end[0]}`);
    assert.ok(Math.abs(mid[1] - end[1]) > 1, `mid y ${mid[1]} vs end ${end[1]}`);
  });

  it("centers the view on the user's computed image location", async () => {
    const restoreReducedMotion = stubReducedMotion();
    try {
      getReferencePoints.mockResolvedValue(REF_POINTS);
      await mountViewer();
      await settle();

      const id = firstWatchId();
      globalThis.__geolocationTestUtil.emitWatchPosition(id, {
        latitude:  40.5,
        longitude: -73.5,
        accuracy:  10,
      });
      await flushPromises();

      const button = centerButton();
      assert.equal(button.disabled, false);
      fireEvent.click(button);
      await settle();

      const { geoToUV, calculateTransform } = await import("../../lib/transforms.js");
      const geoTransform = calculateTransform(REF_POINTS);
      const image = geoToUV(-73.5, 40.5, geoTransform);
      const imageX = image.u * IMAGE_DIVISOR;
      const imageY = image.v * IMAGE_DIVISOR;

      const canvasWidth = window.innerWidth;
      const canvasHeight = window.innerHeight;
      const scale = Math.min(canvasWidth / 800, canvasHeight / 600) * 0.9;
      const expectedX = canvasWidth / 2 - (imageX - 400) * scale;
      const expectedY = canvasHeight / 2 - (imageY - 300) * scale;

      const offset = viewOffset();
      assert.ok(Math.abs(offset[0] - expectedX) < 1e-6, `x ${offset[0]} vs ${expectedX}`);
      assert.ok(Math.abs(offset[1] - expectedY) < 1e-6, `y ${offset[1]} vs ${expectedY}`);
    } finally {
      restoreReducedMotion();
    }
  });

  it("centres on the off-map arrow when the fix is outside the image", async () => {
    const restoreReducedMotion = stubReducedMotion();
    try {
      getReferencePoints.mockResolvedValue(REF_POINTS);
      await mountViewer();
      await settle();

      const id = firstWatchId();
      // Well past the bottom-right of the 800x600 image.
      globalThis.__geolocationTestUtil.emitWatchPosition(id, {
        latitude:  41.8,
        longitude: -71.5,
        accuracy:  10,
      });
      await flushPromises();

      fireEvent.click(centerButton());
      await settle();

      const { geoToUV, calculateTransform } = await import("../../lib/transforms.js");
      const { projectToImageBorder } = await import("../../lib/viewport.js");
      const geoTransform = calculateTransform(REF_POINTS);
      const image = geoToUV(-71.5, 41.8, geoTransform);
      const rawX = image.u * IMAGE_DIVISOR;
      const rawY = image.v * IMAGE_DIVISOR;
      const border = projectToImageBorder(rawX, rawY, 800, 600);

      // The arrow sits on an edge, not the corner the raw fix would clamp to.
      assert.ok(border.y === 600 && border.x > 0 && border.x < 800);

      const canvasWidth = window.innerWidth;
      const canvasHeight = window.innerHeight;
      const scale = Math.min(canvasWidth / 800, canvasHeight / 600) * 0.9;
      const expectedX = canvasWidth / 2 - (border.x - 400) * scale;
      const expectedY = canvasHeight / 2 - (border.y - 300) * scale;

      const offset = viewOffset();
      assert.ok(Math.abs(offset[0] - expectedX) < 1e-6, `x ${offset[0]} vs ${expectedX}`);
      assert.ok(Math.abs(offset[1] - expectedY) < 1e-6, `y ${offset[1]} vs ${expectedY}`);
    } finally {
      restoreReducedMotion();
    }
  });
});

describe("MapViewer degenerate georeference", () => {
  // Two points with identical GPS coordinates but different image coordinates
  // have no valid similarity transform. That must not be treated as a map
  // load failure, or the map is permanently unopenable and the offending
  // points can never be fixed or deleted.
  const DUPLICATE_GPS_POINTS = [
    { id: 1, mapId: 1, u: 100 / IMAGE_DIVISOR, v: 100 / IMAGE_DIVISOR, lon: -74.0, lat: 40.0, accuracy: null },
    { id: 2, mapId: 1, u: 700 / IMAGE_DIVISOR, v: 500 / IMAGE_DIVISOR, lon: -74.0, lat: 40.0, accuracy: null },
  ];

  it("still opens the map and shows the georeference error", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getReferencePoints.mockResolvedValue(DUPLICATE_GPS_POINTS);

    await mountViewer();
    await settle();

    // The map itself loaded: no bail-out alert, no navigation away, canvas live.
    assert.equal(window.alert.mock.calls.length, 0);
    assert.ok(document.querySelector("canvas"));

    await screen.findByText(/Georeference unavailable/);
    await screen.findByText(/Reference points must be distinct/);

    errorSpy.mockRestore();
  });

  it("lets the user recover by editing a point to a distinct location", async () => {
    // Model the persistence round-trip: the edit lands in the "database", so
    // the reload that follows the save sees the corrected point set.
    const stored = DUPLICATE_GPS_POINTS.map((point) => ({ ...point }));
    getReferencePoints.mockImplementation(async () => stored.map((point) => ({ ...point })));
    updateReferencePoint.mockImplementation(async (id, changes) => {
      const target = stored.find((point) => point.id === id);
      Object.assign(target, changes);
    });

    await mountViewer();
    await settle();

    // Reveal and open the first point for editing.
    await enablePointsMode();
    await flushPromises();

    const canvasWidth = window.innerWidth;
    const canvasHeight = window.innerHeight;
    const scale = Math.min(canvasWidth / 800, canvasHeight / 600) * 0.9;
    const first = pointPixels(REF_POINTS[0]);
    clickCanvasAt(
      canvasWidth / 2 + (first.x - 400) * scale,
      canvasHeight / 2 + (first.y - 300) * scale,
    );
    await screen.findByText(/Edit reference point/);

    // Give it its own GPS coordinate; the set becomes valid again.
    fireEvent.click(screen.getByRole("button", { name: /Enter coordinates/ }));
    const input = await screen.findByLabelText("Coordinates");
    await fireEvent.input(input, { target: { value: "41.0, -74.0" } });
    await flushPromises();
    fireEvent.click(screen.getByText("Save Point"));
    await flushPromises();

    assert.equal(updateReferencePoint.mock.calls.length, 1);
    assert.equal(window.alert.mock.calls.length, 0);
  });

  it("refuses to add a point that would make the georeference invalid", async () => {
    getReferencePoints.mockResolvedValue([REF_POINTS[0]]);
    await mountViewer();

    // Second point at a different image location, but the same GPS coords.
    await openManualEntry();
    fireEvent.input(screen.getByLabelText("Coordinates"), { target: { value: "40.0, -74.0" } });
    await flushPromises();
    fireEvent.click(screen.getByText("Save Point"));
    await flushPromises();

    assert.equal(addReferencePoint.mock.calls.length, 0);
    assert.equal(window.alert.mock.calls.length, 0);
    const error = await screen.findByText(/Cannot add this point/);
    assert.match(error.textContent, /Reference points must be distinct/);
  });
});

describe("MapViewer folded map warning", () => {
  // Three points for an affine fit. In a north-up map latitude falls as image v
  // (downward) grows, so the "correct" set is orientation-preserving; the
  // "folded" set flips one latitude, which a swapped/misplaced point yields.
  const CORRECT = [
    { id: 1, mapId: 1, u: 100 / IMAGE_DIVISOR, v: 100 / IMAGE_DIVISOR, lon: -74.0, lat: 40.0, accuracy: null },
    { id: 2, mapId: 1, u: 700 / IMAGE_DIVISOR, v: 100 / IMAGE_DIVISOR, lon: -73.0, lat: 40.0, accuracy: null },
    { id: 3, mapId: 1, u: 100 / IMAGE_DIVISOR, v: 500 / IMAGE_DIVISOR, lon: -74.0, lat: 39.0, accuracy: null },
  ];
  const FOLDED = CORRECT.map((point, index) =>
    index === 2 ? { ...point, lat: 41.0 } : point);

  it("warns that a reference point is likely misplaced when the fit folds", async () => {
    getReferencePoints.mockResolvedValue(FOLDED);
    await mountViewer();
    await settle();

    // Warnings live in the reference-points view, not the normal map view.
    assert.equal(screen.queryByText(/Folded map/), null);
    await enablePointsMode();
    await flushPromises();

    await screen.findByText(/Folded map: a reference point is likely misplaced/);
    // The transform itself is still shown, not reported as unavailable.
    assert.equal(screen.queryByText(/Georeference unavailable/), null);
  });

  it("does not warn for a correctly oriented map", async () => {
    getReferencePoints.mockResolvedValue(CORRECT);
    await mountViewer();
    await settle();

    await enablePointsMode();
    await flushPromises();

    assert.equal(screen.queryByText(/Folded map/), null);
    // The model name is no longer repeated in the points panel.
    assert.equal(screen.queryByText(/Affine transform/), null);
  });
});

describe("MapViewer near-collinear reference points", () => {
  // The reported three-point layout: P2 sits only a few metres off the P1-P3
  // line, so the affine determinant flips and the old UI said "Folded map".
  // The layout is the real cause, so the layout warning must replace it.
  const NEAR_COLLINEAR = [
    { id: 1, mapId: 1, u: 0.492, v: 0.559, lon: 15.964918, lat: 43.801858, accuracy: 25 },
    { id: 2, mapId: 1, u: 0.444, v: 0.333, lon: 15.965960, lat: 43.803902, accuracy: 13 },
    { id: 3, mapId: 1, u: 0.408, v: 0.104, lon: 15.966470, lat: 43.805750, accuracy: 6 },
  ];
  const FOURTH = {
    id: 4, mapId: 1, u: 0.240, v: 0.228,
    lon: 15.964809, lat: 43.805505, accuracy: 9,
  };

  it("warns about near-collinear points instead of a folded map", async () => {
    getReferencePoints.mockResolvedValue(NEAR_COLLINEAR);
    await mountViewerWithDebug();
    await settle();

    // Warnings live in the reference-points view, not the normal map view.
    assert.equal(screen.queryByText(/Nearly collinear/), null);

    await enablePointsMode();
    await flushPromises();
    assert.equal(screen.queryByText(/Affine transform/), null);
    await screen.findByText(/Nearly collinear points: you should add a point off the line/);
    assert.equal(screen.queryByText(/Folded map/), null);

    // The debug modal still reports the raw fold state and the GPS margin.
    await screen.findByText(/Near-collinear:/);
    await screen.findByText(/1\.0σ/);
    await screen.findByText(/Folded:/);
  });

  it("clears the warning when a fourth point breaks the line", async () => {
    getReferencePoints.mockResolvedValue([...NEAR_COLLINEAR, FOURTH]);
    await mountViewer();
    await settle();

    assert.equal(screen.queryByText(/Nearly collinear/), null);
    assert.equal(screen.queryByText(/Folded map/), null);

    await enablePointsMode();
    await flushPromises();
    assert.equal(screen.queryByText(/Nearly collinear/), null);
    assert.equal(screen.queryByText(/Folded map/), null);
    assert.equal(screen.queryByText(/Moving-least-squares warp/), null);
  });
});

describe("MapViewer moving-least-squares warp", () => {
  // Five points take the MLS path. A uniform ground grid mapped to a
  // north-up image; swapping two ground positions folds the local warp.
  const MLS_POINTS = [
    { id: 1, mapId: 1, u: 100 / IMAGE_DIVISOR, v: 100 / IMAGE_DIVISOR, lon: -74.0, lat: 40.0, accuracy: null },
    { id: 2, mapId: 1, u: 700 / IMAGE_DIVISOR, v: 100 / IMAGE_DIVISOR, lon: -73.0, lat: 40.0, accuracy: null },
    { id: 3, mapId: 1, u: 100 / IMAGE_DIVISOR, v: 500 / IMAGE_DIVISOR, lon: -74.0, lat: 39.0, accuracy: null },
    { id: 4, mapId: 1, u: 700 / IMAGE_DIVISOR, v: 500 / IMAGE_DIVISOR, lon: -73.0, lat: 39.0, accuracy: null },
    { id: 5, mapId: 1, u: 400 / IMAGE_DIVISOR, v: 300 / IMAGE_DIVISOR, lon: -73.5, lat: 39.5, accuracy: null },
  ];
  const FOLDED = MLS_POINTS.map((point) =>
    point.id === 3 ? { ...point, lon: -74.0, lat: 40.5 } : point);

  it("does not repeat the transform model in the points panel", async () => {
    getReferencePoints.mockResolvedValue(MLS_POINTS.slice(0, 4));
    await mountViewer();
    await settle();

    await enablePointsMode();
    await flushPromises();

    assert.equal(screen.queryByText(/Moving-least-squares warp/), null);
    assert.equal(screen.queryByText(/Affine transform/), null);
  });

  it("warns that a reference point is likely misplaced when the warp folds", async () => {
    getReferencePoints.mockResolvedValue(FOLDED);
    await mountViewer();
    await settle();

    assert.equal(screen.queryByText(/Folded map/), null);
    await enablePointsMode();
    await flushPromises();

    await screen.findByText(/Folded map: a reference point is likely misplaced/);
    assert.equal(screen.queryByText(/Georeference unavailable/), null);
  });

  it("does not warn for a correctly mapped MLS warp", async () => {
    getReferencePoints.mockResolvedValue(MLS_POINTS);
    await mountViewer();
    await settle();

    await enablePointsMode();
    await flushPromises();

    assert.equal(screen.queryByText(/Folded map/), null);
  });
});

describe("MapViewer point editing", () => {
  // The component sizes the canvas to the viewport and fits the 800x600
  // image into it, so a point is not at its raw pixel position on screen.
  // Replicate that fit to find where to click.
  function pointScreen(point, offsetX = 0, offsetY = 0) {
    const canvasWidth = window.innerWidth;
    const canvasHeight = window.innerHeight;
    const scale = Math.min(canvasWidth / 800, canvasHeight / 600) * 0.9;
    const pixels = pointPixels(point);
    return {
      x: canvasWidth / 2 + (pixels.x - 400) * scale + offsetX,
      y: canvasHeight / 2 + (pixels.y - 300) * scale + offsetY,
    };
  }

  async function openEditSheet({ offsetX = 0, offsetY = 0 } = {}) {
    getReferencePoints.mockResolvedValue(REF_POINTS);
    await mountViewer();
    await enablePointsMode();
    await flushPromises();

    const { x, y } = pointScreen(REF_POINTS[0], offsetX, offsetY);
    clickCanvasAt(x, y);
    await flushPromises();
    await screen.findByText(/Edit reference point/);
  }

  async function enterMoveMode() {
    fireEvent.click(screen.getByRole("button", { name: /Move on image/ }));
    await screen.findByText(/Move point 1/);
  }

  async function emitFix(position) {
    globalThis.__geolocationTestUtil.emitWatchPosition(lastWatchId(), position);
    await flushPromises();
  }

  it("opens a point when its flag is tapped above the foot", async () => {
    // The flag flies up and to the right of the point it marks, so a tap on
    // the pennant must edit the point rather than start a new one. The offset
    // is beyond the 20 px foot radius, so only the flag body can account for it.
    await openEditSheet({ offsetX: 12, offsetY: -24 });
  });

  it("shows the point's current ground position", async () => {
    await openEditSheet();

    const [pointRow] = document.querySelectorAll(".point-sheet-fix");
    assert.match(pointRow.textContent, /40\.000000/);
    assert.match(pointRow.textContent, /-74\.000000/);
  });

  it("edits the ground position through the manual form", async () => {
    await openEditSheet();

    fireEvent.click(screen.getByRole("button", { name: /Enter coordinates/ }));
    const input = await screen.findByLabelText("Coordinates");
    // Prefilled with the point's own coordinates, so the edit starts from them.
    assert.equal(input.value, "40.000000, -74.000000");

    await fireEvent.input(input, { target: { value: "41.5, -72.25" } });
    await flushPromises();
    fireEvent.click(screen.getByText("Save Point"));
    await flushPromises();

    assert.equal(updateReferencePoint.mock.calls.length, 1);
    const [id, changes] = updateReferencePoint.mock.calls[0];
    assert.equal(id, 1);
    assert.equal(changes.lat, 41.5);
    assert.equal(changes.lon, -72.25);
    // A hand-entered position has no GPS accuracy behind it.
    assert.equal(changes.accuracy, null);
  });

  it("starts the online map at the point being edited", async () => {
    maplibreState.maps.length = 0;
    await openEditSheet();

    await openGroundingPanel();

    assert.equal(maplibreState.maps.length, 1);
    assert.deepEqual(maplibreState.maps[0].options.center, [-74.0, 40.0]);
    assert.equal(maplibreState.maps[0].options.zoom, 16);
  });

  it("saves a position picked on the online map", async () => {
    maplibreState.maps.length = 0;
    maplibreState.markers.length = 0;
    await openEditSheet();

    await openGroundingPanel();

    maplibreState.maps[0].handlers.click({ lngLat: { lng: -73.5, lat: 40.5 } });
    await flushPromises();
    fireEvent.click(screen.getByRole("button", { name: "Save point" }));
    await flushPromises();

    assert.equal(updateReferencePoint.mock.calls.length, 1);
    const [id, changes] = updateReferencePoint.mock.calls[0];
    assert.equal(id, 1);
    assert.equal(changes.lat, 40.5);
    assert.equal(changes.lon, -73.5);
    assert.equal(changes.accuracy, null);
  });

  it("uses the live fix for the point's ground position", async () => {
    await openEditSheet();
    await emitFix({ latitude: 41.25, longitude: -72.5, accuracy: 6 });

    fireEvent.click(screen.getByRole("button", { name: "I'm here" }));
    await flushPromises();

    assert.equal(updateReferencePoint.mock.calls.length, 1);
    const [id, changes] = updateReferencePoint.mock.calls[0];
    assert.equal(id, 1);
    assert.equal(changes.lat, 41.25);
    assert.equal(changes.lon, -72.5);
    assert.equal(changes.accuracy, 6);
  });

  it("moves the flag to a tapped image position", async () => {
    await openEditSheet();
    await enterMoveMode();

    clickCanvasAt(300, 200);
    await flushPromises();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await flushPromises();

    assert.equal(updateReferencePoint.mock.calls.length, 1);
    const [id, changes] = updateReferencePoint.mock.calls[0];
    assert.equal(id, 1);
    assert.ok(Number.isFinite(changes.u));
    assert.ok(Number.isFinite(changes.v));
    // The ground position is untouched by an image move.
    assert.equal("lat" in changes, false);
    assert.equal("lon" in changes, false);
    await screen.findByText(/Point 1 moved/);
  });

  it("undoes a move from the toast", async () => {
    await openEditSheet();
    await enterMoveMode();

    clickCanvasAt(300, 200);
    await flushPromises();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await screen.findByText(/Point 1 moved/);

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await flushPromises();

    assert.equal(updateReferencePoint.mock.calls.length, 2);
    const [, restored] = updateReferencePoint.mock.calls[1];
    assert.equal(restored.u, REF_POINTS[0].u);
    assert.equal(restored.v, REF_POINTS[0].v);
  });

  it("cancels a move and reopens the sheet", async () => {
    await openEditSheet();
    await enterMoveMode();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await flushPromises();

    assert.equal(updateReferencePoint.mock.calls.length, 0);
    await screen.findByText(/Edit reference point/);
  });

  it("refuses a move that would make the points indistinguishable", async () => {
    await openEditSheet();
    await enterMoveMode();

    // Drop point 1 exactly on point 2: the image positions coincide, so the
    // similarity fit no longer has a scale.
    const other = pointScreen(REF_POINTS[1]);
    clickCanvasAt(other.x, other.y);
    await flushPromises();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await flushPromises();

    assert.equal(updateReferencePoint.mock.calls.length, 0);
    await screen.findByText(/Cannot move this point/);
    // The bar stays open so the user can pick another spot.
    assert.ok(screen.getByText(/Move point 1/));
  });

  it("deletes the point without a confirmation and offers Undo", async () => {
    await openEditSheet();

    fireEvent.click(screen.getByRole("button", { name: /Delete point/ }));
    await flushPromises();

    assert.equal(deleteReferencePoint.mock.calls.length, 1);
    assert.equal(deleteReferencePoint.mock.calls[0][0], 1);
    assert.equal(window.confirm.mock.calls.length, 0);
    assert.equal(screen.queryByText(/Edit reference point/), null);
    await screen.findByText(/Point 1 deleted/);
  });

  it("puts the point back where it was from the delete toast", async () => {
    await openEditSheet();

    fireEvent.click(screen.getByRole("button", { name: /Delete point/ }));
    await flushPromises();
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));
    await flushPromises();

    assert.equal(restoreReferencePoint.mock.calls.length, 1);
    const restored = restoreReferencePoint.mock.calls[0][0];
    // The whole record, including the id, so the point numbers come back
    // unchanged rather than the point being appended as a new last point.
    assert.equal(restored.id, 1);
    assert.equal(restored.mapId, 1);
    assert.equal(restored.u, REF_POINTS[0].u);
    assert.equal(restored.v, REF_POINTS[0].v);
    assert.equal(restored.lon, REF_POINTS[0].lon);
    assert.equal(restored.lat, REF_POINTS[0].lat);
    // A plain snapshot: IndexedDB's structured clone rejects the reactive
    // proxy that referencePoints holds, which silently broke Undo.
    assert.doesNotThrow(() => structuredClone(restored));
    assert.equal(screen.queryByText(/Point 1 deleted/), null);
  });

  it("keeps the point deleted when the undo write fails", async () => {
    restoreReferencePoint.mockRejectedValue(new Error("nope"));
    await openEditSheet();

    fireEvent.click(screen.getByRole("button", { name: /Delete point/ }));
    await flushPromises();
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));
    await flushPromises();

    assert.equal(restoreReferencePoint.mock.calls.length, 1);
    expect(window.alert).toHaveBeenCalledWith("Failed to undo");
  });

  it("keeps the sheet open when the delete write fails", async () => {
    deleteReferencePoint.mockRejectedValue(new Error("nope"));
    await openEditSheet();

    fireEvent.click(screen.getByRole("button", { name: /Delete point/ }));
    await flushPromises();

    expect(window.alert).toHaveBeenCalledWith("Failed to delete point");
    assert.equal(screen.queryByText(/Point 1 deleted/), null);
  });

  it("refuses a ground edit that would duplicate another point", async () => {
    await openEditSheet();
    // Point 2's exact ground position would leave two points on top of each
    // other in metric space, so the fitter rejects the set.
    await emitFix({ latitude: 41, longitude: -73, accuracy: 8 });

    fireEvent.click(screen.getByRole("button", { name: "I'm here" }));
    await flushPromises();

    assert.equal(updateReferencePoint.mock.calls.length, 0);
    await screen.findByText(/Cannot save this point/);
    // The sheet stays open so another method can be tried.
    assert.ok(screen.getByText(/Edit reference point/));
  });

  it("reports a failed save without losing the edit", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    updateReferencePoint.mockRejectedValueOnce(new Error("nope"));
    await openEditSheet();
    await emitFix({ latitude: 41.25, longitude: -72.5, accuracy: 6 });

    fireEvent.click(screen.getByRole("button", { name: "I'm here" }));
    await flushPromises();

    await screen.findByText("Failed to save reference point.");
    assert.ok(screen.getByText(/Edit reference point/));
  });

  it("reports a failed save in the coordinate dialog", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    updateReferencePoint.mockRejectedValueOnce(new Error("nope"));
    await openEditSheet();

    fireEvent.click(screen.getByRole("button", { name: /Enter coordinates/ }));
    const input = await screen.findByLabelText("Coordinates");
    await fireEvent.input(input, { target: { value: "41.5, -72.25" } });
    await flushPromises();
    fireEvent.click(screen.getByText("Save Point"));
    await flushPromises();

    await screen.findByText("Failed to save reference point.");
    // The dialog stays open so the coordinates are not lost.
    assert.ok(screen.getByLabelText("Coordinates"));
  });

  it("asks for a tap on the image when moving off the photo", async () => {
    await openEditSheet();
    await enterMoveMode();

    // The canvas corner is outside the fitted image, so there is no image
    // position to stage.
    clickCanvasAt(5, 5);
    await flushPromises();

    await screen.findByText("Tap on the map image.");
    assert.equal(screen.getByRole("button", { name: "Done" }).disabled, true);
  });

  it("reports a failed move and keeps the staged spot", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    updateReferencePoint.mockRejectedValueOnce(new Error("nope"));
    await openEditSheet();
    await enterMoveMode();

    clickCanvasAt(300, 200);
    await flushPromises();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await flushPromises();

    await screen.findByText("Failed to save reference point.");
    assert.ok(screen.getByText(/Move point 1/));
  });
});

describe("MapViewer hints", () => {
  it("shows the add-points hint in points mode with fewer than two points", async () => {
    getReferencePoints.mockResolvedValue(REF_POINTS.slice(0, 1));
    await mountViewer();

    await screen.findByText(/point to edit/);
    await screen.findByText(/Add points: click on the map/);
  });

  it("hides the add-points hint once two points are placed", async () => {
    getReferencePoints.mockResolvedValue(REF_POINTS);
    await mountViewer();
    await settle();

    // A calibrated map opens in view mode, so there is no hint at all.
    assert.equal(screen.queryByText(/Add points:/), null);
    assert.equal(screen.queryByText(/Open Reference points/), null);

    await enablePointsMode();
    await screen.findByText(/point to edit/);
    assert.equal(screen.queryByText(/Add points:/), null);
  });

  it("asks the user to open points mode when view mode has no georeference", async () => {
    await mountViewer();

    fireEvent.click(pointsModeButton());
    await flushPromises();

    await screen.findByText(/Open Reference points to add them/);
    assert.equal(screen.queryByText(/Add points:/), null);
  });

  it("uses tap wording on a coarse pointer device", async () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn(() => ({ matches: true }));
    try {
      await mountViewer();
      await screen.findByText(/Add points: tap on the map/);
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });
});

describe("MapViewer points mode", () => {
  it("starts in points mode on a map without a georeference", async () => {
    getReferencePoints.mockResolvedValue(REF_POINTS.slice(0, 1));
    await mountViewer();

    assert.equal(pointsModeButton().getAttribute("aria-pressed"), "true");
  });

  it("starts in view mode on a calibrated map", async () => {
    getReferencePoints.mockResolvedValue(REF_POINTS);
    await mountViewer();
    await settle();

    assert.equal(pointsModeButton().getAttribute("aria-pressed"), "false");
  });

  it("does not add a point when the map is tapped in view mode", async () => {
    getReferencePoints.mockResolvedValue(REF_POINTS);
    await mountViewer();
    await settle();

    clickCanvasAt(512, 384);
    await settle();

    assert.equal(screen.queryByText(/Add reference point/), null);
    assert.equal(screen.queryByRole("button", { name: /I'm here/ }), null);
  });

  it("does not open a point for editing in view mode", async () => {
    getReferencePoints.mockResolvedValue(REF_POINTS);
    await mountViewer();
    await settle();

    const canvasWidth = window.innerWidth;
    const canvasHeight = window.innerHeight;
    const scale = Math.min(canvasWidth / 800, canvasHeight / 600) * 0.9;
    const first = pointPixels(REF_POINTS[0]);
    clickCanvasAt(
      canvasWidth / 2 + (first.x - 400) * scale,
      canvasHeight / 2 + (first.y - 300) * scale,
    );
    await settle();

    assert.equal(screen.queryByText(/Edit reference point/), null);
  });

  it("resets to the default mode when the map is reopened", async () => {
    getReferencePoints.mockResolvedValue(REF_POINTS);
    const { unmount } = await mountViewer();
    await settle();
    assert.equal(pointsModeButton().getAttribute("aria-pressed"), "false");

    fireEvent.click(pointsModeButton());
    await flushPromises();
    assert.equal(pointsModeButton().getAttribute("aria-pressed"), "true");

    unmount();
    await mountViewer();
    await settle();
    assert.equal(pointsModeButton().getAttribute("aria-pressed"), "false");
  });

  it("does not write the chosen mode to storage", async () => {
    localStorage.removeItem("muaps:points-mode:1");
    getReferencePoints.mockResolvedValue(REF_POINTS);
    await mountViewer();
    await settle();

    fireEvent.click(pointsModeButton());
    await flushPromises();

    expect(localStorage.getItem("muaps:points-mode:1")).toBeNull();
  });
});

describe("MapViewer add here", () => {
  function emitFix(fix = {}) {
    globalThis.__geolocationTestUtil.emitWatchPosition(lastWatchId(), {
      latitude: 40.7128,
      longitude: -74.006,
      accuracy: 10,
      ...fix,
    });
  }

  it("adds the point, confirms it and offers Undo", async () => {
    addReferencePoint.mockResolvedValue(10);
    await mountViewer();
    await openAddPointSheet();
    emitFix();
    await flushPromises();

    fireEvent.click(screen.getByRole("button", { name: /I'm here/ }));
    await flushPromises();

    await screen.findByText(/Point 1 added/);
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));
    await flushPromises();

    assert.equal(deleteReferencePoint.mock.calls.length, 1);
    assert.equal(deleteReferencePoint.mock.calls[0][0], 10);
    assert.equal(screen.queryByText(/Point 1 added/), null);
  });

  it("says the map is calibrated after the second point", async () => {
    getReferencePoints.mockResolvedValue([REF_POINTS[0]]);
    addReferencePoint.mockResolvedValue(10);
    await mountViewer();
    await openAddPointSheet();
    emitFix();
    await flushPromises();

    fireEvent.click(screen.getByRole("button", { name: /I'm here/ }));
    await flushPromises();

    await screen.findByText(/Point 2 added — map calibrated/);
  });

  it("warns when a third point has poor accuracy", async () => {
    getReferencePoints.mockResolvedValue(REF_POINTS);
    addReferencePoint.mockResolvedValue(10);
    await mountViewer();
    // Off the line through the first two points, so the affine fit is valid.
    await openAddPointSheet(300, 384);
    emitFix({ accuracy: 80 });
    await flushPromises();

    fireEvent.click(screen.getByRole("button", { name: /I'm here/ }));
    await flushPromises();

    await screen.findByText(/Point 3 added with poor accuracy/);
  });

  it("keeps the sheet open and explains a duplicate coordinate", async () => {
    getReferencePoints.mockResolvedValue([REF_POINTS[0]]);
    await mountViewer();
    await openAddPointSheet();
    emitFix({ latitude: 40, longitude: -74 });
    await flushPromises();

    fireEvent.click(screen.getByRole("button", { name: /I'm here/ }));
    await flushPromises();

    const alert = await screen.findByRole("alert");
    assert.match(alert.textContent, /distinct/);
    assert.equal(addReferencePoint.mock.calls.length, 0);
    assert.ok(screen.getByRole("button", { name: /I'm here/ }));
  });

  it("returns from manual entry to the add-point sheet", async () => {
    await mountViewer();
    await openManualEntry();

    fireEvent.click(screen.getByRole("button", { name: /^Back$/ }));
    await flushPromises();

    await screen.findByRole("button", { name: /I'm here/ });
    assert.equal(screen.queryByLabelText("Coordinates"), null);
  });

  it("returns from the grounding panel to the add-point sheet", async () => {
    await mountViewer();
    await openMapPicker();

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await flushPromises();

    await screen.findByRole("button", { name: /I'm here/ });
    assert.equal(screen.queryByLabelText(/Ground point/), null);
  });
});

describe("MapViewer grounding panel", () => {
  async function openEditSheetForGrounding() {
    getReferencePoints.mockResolvedValue(REF_POINTS);
    await mountViewer();
    await enablePointsMode();
    await flushPromises();

    const scale = Math.min(window.innerWidth / 800, window.innerHeight / 600) * 0.9;
    const pixels = pointPixels(REF_POINTS[0]);
    clickCanvasAt(
      window.innerWidth / 2 + (pixels.x - 400) * scale,
      window.innerHeight / 2 + (pixels.y - 300) * scale,
    );
    await flushPromises();
    await screen.findByText(/Edit reference point/);
  }

  it("adds a point from the photo and the map", async () => {
    addReferencePoint.mockResolvedValue(10);
    await mountViewer();
    await openMapPicker();

    clickCanvasAt(300, 300);
    await flushPromises();
    const imageHalf = groundingReadout()[0];

    maplibreState.maps[0].handlers.click({ lngLat: { lng: -74.25, lat: 40.25 } });
    await flushPromises();
    assert.equal(groundingReadout()[1], "40.250000, -74.250000");

    fireEvent.click(screen.getByRole("button", { name: "Save point" }));
    await flushPromises();

    assert.equal(addReferencePoint.mock.calls.length, 1);
    const args = addReferencePoint.mock.calls[0][0];
    assert.equal(args.lat, 40.25);
    assert.equal(args.lon, -74.25);
    assert.equal(args.accuracy, null);
    assert.equal(`${args.u.toFixed(3)}, ${args.v.toFixed(3)}`, imageHalf);
    assert.equal(screen.queryByLabelText(/Ground point/), null);
  });

  it("Save and next keeps the panel open for the next point", async () => {
    addReferencePoint.mockResolvedValue(10);
    await mountViewer();
    await openMapPicker();

    maplibreState.maps[0].handlers.click({ lngLat: { lng: -74.25, lat: 40.25 } });
    await flushPromises();
    fireEvent.click(screen.getByRole("button", { name: "Save and next" }));
    await flushPromises();

    assert.equal(addReferencePoint.mock.calls.length, 1);
    assert.ok(screen.getByLabelText(/Ground point/));
    assert.match(
      screen.getByText(/Tap the next point on the photo/).textContent,
      /Point 1 added/,
    );

    // The map half cannot be set before the photo half.
    maplibreState.maps[0].handlers.click({ lngLat: { lng: -74.5, lat: 40.5 } });
    await flushPromises();
    assert.ok(screen.getByText("Tap the point on the photo first."));

    clickCanvasAt(300, 300);
    await flushPromises();
    assert.notEqual(groundingReadout()[0], "—");
    assert.equal(groundingReadout()[1], "Tap the map");

    maplibreState.maps[0].handlers.click({ lngLat: { lng: -73.75, lat: 40.75 } });
    await flushPromises();
    fireEvent.click(screen.getByRole("button", { name: "Save point" }));
    await flushPromises();

    assert.equal(addReferencePoint.mock.calls.length, 2);
    assert.equal(addReferencePoint.mock.calls[1][0].lat, 40.75);
  });

  it("edits a point's image and ground halves together", async () => {
    await openEditSheetForGrounding();
    await openGroundingPanel();

    clickCanvasAt(260, 240);
    await flushPromises();
    const imageHalf = groundingReadout()[0];

    maplibreState.maps[0].handlers.click({ lngLat: { lng: -73.25, lat: 40.25 } });
    await flushPromises();
    fireEvent.click(screen.getByRole("button", { name: "Save point" }));
    await flushPromises();

    assert.equal(updateReferencePoint.mock.calls.length, 1);
    const [id, changes] = updateReferencePoint.mock.calls[0];
    assert.equal(id, 1);
    assert.equal(changes.lat, 40.25);
    assert.equal(changes.lon, -73.25);
    assert.equal(`${changes.u.toFixed(3)}, ${changes.v.toFixed(3)}`, imageHalf);
  });

  it("clears the dashed edit ghost after saving", async () => {
    await openEditSheetForGrounding();
    await openGroundingPanel();

    // The edit ghost is dashed while the panel is open.
    const dashedCalls = () => globalThis.__canvasTestUtil
      .getCtxCalls()
      .filter(([method, args]) => method === "setLineDash" && Array.isArray(args[0]) && args[0].length > 0);
    assert.ok(dashedCalls().length > 0);

    maplibreState.maps[0].handlers.click({ lngLat: { lng: -73.25, lat: 40.25 } });
    await flushPromises();
    fireEvent.click(screen.getByRole("button", { name: "Save point" }));
    await flushPromises();

    globalThis.__canvasTestUtil.reset();
    window.dispatchEvent(new Event("resize"));
    await settle();

    assert.equal(dashedCalls().length, 0);
  });

  it("shows the fitter's message when the edit would duplicate a point", async () => {
    await openEditSheetForGrounding();
    await openGroundingPanel();

    // Move the point onto the other point's ground position.
    maplibreState.maps[0].handlers.click({ lngLat: { lng: -73.0, lat: 41.0 } });
    await flushPromises();
    fireEvent.click(screen.getByRole("button", { name: "Save point" }));
    await flushPromises();

    assert.equal(updateReferencePoint.mock.calls.length, 0);
    assert.ok(screen.getByText(/Reference points must be distinct/));
    assert.ok(screen.getByLabelText(/Ground point/));
  });

  it("uses the live fix for the ground half", async () => {
    await mountViewer();
    await openMapPicker();

    globalThis.__geolocationTestUtil.emitWatchPosition(lastWatchId(), {
      latitude: 41.5,
      longitude: -72.5,
      accuracy: 8,
    });
    await flushPromises();

    fireEvent.click(screen.getByRole("button", { name: "Use my location" }));
    await flushPromises();

    assert.equal(groundingReadout()[1], "41.500000, -72.500000");
  });

  it("brings the map to the fix the location button wrote", async () => {
    await mountViewer();
    await openMapPicker();

    globalThis.__geolocationTestUtil.emitWatchPosition(lastWatchId(), {
      latitude: 41.5,
      longitude: -72.5,
      accuracy: 8,
    });
    await flushPromises();

    fireEvent.click(screen.getByRole("button", { name: "Use my location" }));
    await flushPromises();

    const map = maplibreState.maps[0];
    assert.equal(map.easeToCalls.length, 1);
    assert.deepEqual([...map.easeToCalls[0].center], [-72.5, 41.5]);
    // The panel opens on the footprint, which is far wider than a street.
    assert.ok(map.easeToCalls[0].zoom >= 16, "the camera must zoom in to the fix");
  });

  it("shows a failed write without closing the panel", async () => {
    addReferencePoint.mockRejectedValue(new Error("nope"));
    await mountViewer();
    await openMapPicker();

    maplibreState.maps[0].handlers.click({ lngLat: { lng: -74.25, lat: 40.25 } });
    await flushPromises();
    fireEvent.click(screen.getByRole("button", { name: "Save point" }));
    await flushPromises();

    assert.ok(screen.getByText("Failed to save reference point."));
    assert.ok(screen.getByLabelText(/Ground point/));
  });
});

describe("MapViewer graticule", () => {
  function bezierCount() {
    return globalThis.__canvasTestUtil
      .getCtxCalls()
      .filter(([method]) => method === "bezierCurveTo").length;
  }

  function gridButton() {
    if (!screen.queryByRole("button", { name: /^Grid$/ })) openMenu();
    return screen.getByRole("button", { name: /^Grid$/ });
  }

  it("does not draw the grid by default", async () => {
    getReferencePoints.mockResolvedValue(REF_POINTS);
    await mountViewer();
    await settle();

    assert.equal(bezierCount(), 0);
    assert.equal(gridButton().classList.contains("active"), false);
  });

  it("draws the graticule after toggling the Grid button", async () => {
    getReferencePoints.mockResolvedValue(REF_POINTS);
    await mountViewer();
    await settle();

    fireEvent.click(gridButton());
    await settle();

    assert.equal(gridButton().classList.contains("active"), true);
    assert.ok(bezierCount() > 0, "grid should stroke Bezier segments");
    // The grid is clipped to the image rectangle.
    const calls = globalThis.__canvasTestUtil.getCtxCalls();
    assert.ok(calls.some(([method]) => method === "clip"));
  });

  it("hides the graticule again when toggled off", async () => {
    getReferencePoints.mockResolvedValue(REF_POINTS);
    await mountViewer();
    await settle();

    fireEvent.click(gridButton());
    await settle();
    assert.ok(bezierCount() > 0);

    globalThis.__canvasTestUtil.reset();
    fireEvent.click(gridButton());
    await settle();

    assert.equal(gridButton().classList.contains("active"), false);
    assert.equal(bezierCount(), 0);
  });

  it("shows no grid when the map has no georeference", async () => {
    getReferencePoints.mockResolvedValue([]);
    await mountViewer();
    await settle();

    fireEvent.click(gridButton());
    await settle();

    assert.equal(bezierCount(), 0);
  });
});

describe("MapViewer export", () => {
  const exportButton = () => {
    if (!screen.queryByRole("button", { name: /^Export map$/ })) openMenu();
    return screen.getByRole("button", { name: /^Export map$/ });
  };

  // A real Blob, so the archive can actually be built; the default test map has
  // a placeholder imageBlob with no bytes.
  function stubExportableMap(name = "Old town plan") {
    getMap.mockResolvedValue({
      id: 1,
      name,
      imageBlob: new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }),
      imageWidth: 800,
      imageHeight: 600,
    });
  }

  it("exports the map as a .muap file through the native share sheet", async () => {
    const share = vi.fn(async () => {});
    const canShare = vi.fn(() => true);
    vi.stubGlobal("navigator", { ...navigator, share, canShare });

    stubExportableMap();
    getReferencePoints.mockResolvedValue(REF_POINTS);
    await mountViewer();
    await settle();

    fireEvent.click(exportButton());
    await settle();

    assert.equal(canShare.mock.calls.length, 1);
    assert.equal(share.mock.calls.length, 1);
    const shared = share.mock.calls[0][0];
    assert.equal(shared.files.length, 1);
    assert.ok(shared.files[0] instanceof File);
    assert.equal(shared.files[0].name, "Old town plan.muap");
    assert.equal(shared.files[0].type, "application/x-muap");
    // The file cannot carry a link, so the message text is the only thing that
    // tells the recipient where to open it. The base prefix comes from the
    // deployment, so only the route is asserted here.
    assert.ok(shared.text.includes("Open this map in Muaps:"));
    assert.match(shared.text, /#add-muap$/);
    // The sheet carries the message itself, so there is nothing to copy.
    assert.equal(screen.queryByRole("button", { name: "Copy message" }), null);
  });

  it("falls back to a download when the file type cannot be shared", async () => {
    const share = vi.fn(async () => {});
    vi.stubGlobal("navigator", { ...navigator, share, canShare: () => false });

    const clicks = [];
    const originalClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      clicks.push({ download: this.download, href: this.href });
    };

    stubExportableMap();
    getReferencePoints.mockResolvedValue(REF_POINTS);
    await mountViewer();
    await settle();

    fireEvent.click(exportButton());
    await settle();

    assert.equal(share.mock.calls.length, 0);
    assert.equal(clicks.length, 1);
    assert.equal(clicks[0].download, "Old town plan.muap");
    // The download says nothing on its own, so the dialog explains what landed
    // and how the file and its link travel together.
    await screen.findByRole("dialog", { name: "Map exported" });
    screen.getByText("Old town plan.muap");
    screen.getByText(/Open this map in Muaps: .*#add-muap$/);
    screen.getByText(/asks for the file, so the other person needs both/);
    screen.getByRole("button", { name: "Copy message" });
    screen.getByRole("button", { name: "Close" });

    HTMLAnchorElement.prototype.click = originalClick;
  });

  it("puts the message on the clipboard from the export dialog", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", {
      ...navigator,
      canShare: () => false,
      clipboard: { writeText },
    });

    const originalClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {};

    stubExportableMap();
    getReferencePoints.mockResolvedValue(REF_POINTS);
    await mountViewer();
    await settle();

    fireEvent.click(exportButton());
    await settle();
    fireEvent.click(await screen.findByRole("button", { name: "Copy message" }));
    await settle();

    // The same words the share sheet would have carried, so the two paths out
    // cannot drift apart.
    assert.equal(writeText.mock.calls.length, 1);
    assert.match(writeText.mock.calls[0][0], /^Open this map in Muaps: .*#add-muap$/);
    await screen.findByText("Message copied.");

    HTMLAnchorElement.prototype.click = originalClick;
  });

  it("shows the message when there is no clipboard to write to", async () => {
    // Explicitly absent: `stubGlobal` is not reset between tests, so a spread
    // would inherit the previous test's clipboard.
    vi.stubGlobal("navigator", { ...navigator, canShare: () => false, clipboard: undefined });

    const originalClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {};

    stubExportableMap();
    getReferencePoints.mockResolvedValue(REF_POINTS);
    await mountViewer();
    await settle();

    fireEvent.click(exportButton());
    await settle();
    // The message is on screen whether or not the copy can work, so the reader
    // can select it by hand.
    await screen.findByText(/Open this map in Muaps: .*#add-muap$/);
    fireEvent.click(await screen.findByRole("button", { name: "Copy message" }));
    await settle();

    await screen.findByText(/Select the message above and copy it/);

    HTMLAnchorElement.prototype.click = originalClick;
  });

  it("closes the export dialog from its button, the backdrop and Escape", async () => {
    vi.stubGlobal("navigator", { ...navigator, canShare: () => false });

    const originalClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {};

    stubExportableMap();
    getReferencePoints.mockResolvedValue(REF_POINTS);
    await mountViewer();
    await settle();

    fireEvent.click(exportButton());
    await settle();
    fireEvent.click(await screen.findByRole("button", { name: "Close" }));
    assert.equal(screen.queryByRole("dialog", { name: "Map exported" }), null);

    fireEvent.click(exportButton());
    await settle();
    // A click inside the dialog must not dismiss it.
    fireEvent.click(await screen.findByRole("dialog", { name: "Map exported" }));
    screen.getByRole("dialog", { name: "Map exported" });
    fireEvent.click(document.querySelector(".export-backdrop"));
    assert.equal(screen.queryByRole("dialog", { name: "Map exported" }), null);

    fireEvent.click(exportButton());
    await settle();
    fireEvent.keyDown(await screen.findByRole("dialog", { name: "Map exported" }), {
      key: "Escape",
    });
    assert.equal(screen.queryByRole("dialog", { name: "Map exported" }), null);

    HTMLAnchorElement.prototype.click = originalClick;
  });

  it("treats a cancelled share as a no-op", async () => {
    const abort = new Error("cancelled");
    abort.name = "AbortError";
    const share = vi.fn(async () => { throw abort; });
    vi.stubGlobal("navigator", { ...navigator, share, canShare: () => true });

    const clicks = [];
    const originalClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () { clicks.push(this.download); };

    const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => {});

    stubExportableMap();
    getReferencePoints.mockResolvedValue(REF_POINTS);
    await mountViewer();
    await settle();

    fireEvent.click(exportButton());
    await settle();

    // A cancel is neither an error nor a download.
    assert.equal(clicks.length, 0);
    assert.equal(alertSpy.mock.calls.length, 0);

    HTMLAnchorElement.prototype.click = originalClick;
    alertSpy.mockRestore();
  });

  it("alerts when building the archive fails", async () => {
    const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("navigator", { ...navigator, canShare: () => false });

    getMap.mockResolvedValue({ id: 1, name: "Broken", imageBlob: null });
    getReferencePoints.mockResolvedValue([]);
    await mountViewer();
    await settle();

    fireEvent.click(exportButton());
    await settle();

    assert.equal(alertSpy.mock.calls.length, 1);
    errorSpy.mockRestore();
    alertSpy.mockRestore();
  });
});

class DemoImage extends FakeImage {
  constructor() {
    super();
    this.width = 1200;
    this.height = 1200;
  }
}

async function mountDemo({ awaitImage = true } = {}) {
  vi.stubGlobal("Image", DemoImage);
  const result = render(MapViewer, { props: { demo: true } });
  if (awaitImage) await flushPromises();
  return result;
}

function demoButton(name) {
  return screen.getByRole("button", { name });
}

describe("MapViewer demo", () => {
  beforeEach(() => {
    window.location.hash = "";
  });

  async function startDemo() {
    await mountDemo();
    await flushPromises();
    fireEvent.click(demoButton(/Next/));
    await flushPromises();
  }

  async function giveFix(position = { latitude: 40, longitude: -74, accuracy: 10 }) {
    globalThis.__geolocationTestUtil.emitWatchPosition(lastWatchId(), position);
    await flushPromises();
  }

  async function savePendingPoint() {
    fireEvent.click(await screen.findByRole("button", { name: /I'm here/ }));
    await flushPromises();
  }

  async function placeOnRing() {
    fireEvent.click(screen.getByRole("button", { name: /Mark my position on the ring/ }));
    await screen.findByText(/Add reference point/);
    await savePendingPoint();
  }

  function dotCalls() {
    return globalThis.__canvasTestUtil
      .getCtxCalls()
      .filter(([method, args]) => method === "arc" && args[2] === 6);
  }

  it("renders the intro, one known point and starts the watch", async () => {
    await mountDemo();
    await settle();

    await screen.findByText(/See your position on any picture/);
    expect(screen.getByRole("button", { name: /Next/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Show my position/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Mark my position on the ring/ })).toBeNull();
    // The watch starts with the intro, so the browser may already have a fix.
    expect(globalThis.__geolocationTestUtil.getWatchers().size).toBe(1);
    expect(getMap).not.toHaveBeenCalled();
    expect(getReferencePoints).not.toHaveBeenCalled();

    // Points mode is the viewer's own top-left button, disabled in the demo.
    const demoPoints = screen.getByRole("button", { name: /Reference points \(1\)/ });
    expect(demoPoints.disabled).toBe(true);
    expect(demoPoints.getAttribute("aria-pressed")).toBe("true");

    // The viewer's own menu is reused. Color and Grid act on the drawing, so
    // they work in the demo; Rename and Export need a saved map. Report a bug
    // is the app's own, not the map's, so it stays: the demo is where a new
    // user meets the app.
    fireEvent.click(screen.getByRole("button", { name: /Open menu/ }));
    expect(screen.getByText("Color")).toBeTruthy();
    expect(screen.getByText("Grid")).toBeTruthy();
    expect(screen.getByText("Report a bug")).toBeTruthy();
    expect(screen.getByText("Exit")).toBeTruthy();
    expect(screen.queryByText("Rename")).toBeNull();
    expect(screen.queryByText("Export map")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Close menu/ }));

    // The known flag stays hidden until the "Add a reference point" step.
    const calls = globalThis.__canvasTestUtil.getCtxCalls();
    expect(calls.some(([method]) => method === "quadraticCurveTo")).toBe(false);
  });

  it("suggests a phone when the demo runs on a desktop pointer", async () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn(() => ({ matches: false }));
    try {
      await mountDemo();
      await flushPromises();
      await screen.findByText(/See your position on any picture/);
      expect(screen.getByText(/made for mobile GPS/i)).toBeTruthy();
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it("hides the desktop suggestion on a coarse pointer", async () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn(() => ({ matches: true }));
    try {
      await mountDemo();
      await flushPromises();
      await screen.findByText(/See your position on any picture/);
      expect(screen.queryByText(/made for mobile GPS/i)).toBeNull();
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it("skips the waiting step when a fix arrives before the intro ends", async () => {
    await mountDemo();
    await flushPromises();
    await screen.findByText(/See your position on any picture/);

    await giveFix();
    expect(screen.getByText(/See your position on any picture/)).toBeTruthy();

    fireEvent.click(demoButton(/Next/));
    await flushPromises();

    await screen.findByText(/Add a reference point/);
    expect(screen.queryByText(/Getting your position/)).toBeNull();
    expect(screen.getByRole("button", { name: /Mark my position on the ring/ })).toBeTruthy();
    // The known flag appears with the place step.
    await settle();
    expect(globalThis.__canvasTestUtil.getCtxCalls().some(([method]) => method === "quadraticCurveTo")).toBe(true);
    // One point has no georeference, so there is no dot yet.
    expect(dotCalls().length).toBe(0);
    expect(getMap).not.toHaveBeenCalled();
    expect(addReferencePoint).not.toHaveBeenCalled();
  });

  it("shows the waiting step when Next is tapped before a fix", async () => {
    await mountDemo();
    await flushPromises();
    fireEvent.click(demoButton(/Next/));
    await flushPromises();

    await screen.findByText(/Getting your position/);

    await giveFix();
    await screen.findByText(/Add a reference point/);
  });

  it("completes the fit through the real add-point dialog", async () => {
    await startDemo();
    await giveFix();

    await screen.findByText(/Add a reference point/);
    expect(screen.getByRole("button", { name: /Mark my position on the ring/ })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Mark my position on the ring/ }));
    await screen.findByText(/Add reference point/);
    expect(screen.queryByText(/That's you/)).toBeNull();
    // The first demo point only offers the GPS method; manual entry and the map
    // picker would let the user set coordinates unrelated to their fix.
    expect(screen.getByRole("button", { name: /I'm here/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Enter coordinates/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Use online map/ })).toBeNull();

    await savePendingPoint();

    await screen.findByText(/Try taking a few steps/);
    await settle();
    // The dot sits exactly on the ring, the point the user set.
    expect(dotCalls().some(([, args]) =>
      Math.abs(args[0] - 600) < 0.001 && Math.abs(args[1] - 600) < 0.001
    )).toBe(true);
    expect(addReferencePoint).not.toHaveBeenCalled();
  });

  it("keeps the initial whole-drawing fit when the fix arrives and the fit completes", async () => {
    await mountDemo();
    await flushPromises();
    await settle();
    fireEvent.click(demoButton(/Next/));
    await flushPromises();

    const fit = Math.min(window.innerWidth / 1200, window.innerHeight / 1200) * 0.9;
    const firstScale = () => {
      const scale = globalThis.__canvasTestUtil
        .getCtxCalls()
        .find(([method]) => method === "scale");
      return scale ? scale[1][0] : null;
    };

    globalThis.__canvasTestUtil.reset();
    await giveFix();
    await screen.findByText(/Add a reference point/);
    await settle();
    assert.ok(Math.abs(firstScale() - fit) < 1e-9, "the fix must not zoom the demo");

    globalThis.__canvasTestUtil.reset();
    await placeOnRing();
    await screen.findByText(/Try taking a few steps/);
    await settle();
    assert.ok(Math.abs(firstScale() - fit) < 1e-9, "the fit must not zoom the demo");
  });

  it("places the point when the ring itself is tapped on the canvas", async () => {
    await startDemo();
    await giveFix();
    await screen.findByText(/Add a reference point/);

    clickCanvasAt(window.innerWidth / 2, window.innerHeight / 2);
    await screen.findByText(/Add reference point/);
    await savePendingPoint();

    await screen.findByText(/Try taking a few steps/);
  });

  it("nudges instead of placing when the canvas is tapped away from the ring", async () => {
    await startDemo();
    await giveFix();
    await screen.findByText(/Add a reference point/);

    clickCanvasAt(250, 250);
    await flushPromises();

    await screen.findByText("Tap the ring on the map.");
    expect(screen.queryByText(/Add reference point/)).toBeNull();
    expect(screen.getByText(/Add a reference point/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Mark my position on the ring/ })).toBeTruthy();
  });

  it("cancels the pending point and returns to the ring", async () => {
    await startDemo();
    await giveFix();
    await screen.findByText(/Add a reference point/);

    fireEvent.click(screen.getByRole("button", { name: /Mark my position on the ring/ }));
    await screen.findByText(/Add reference point/);
    // The sheet has no Cancel button; a tap outside it dismisses the point.
    fireEvent.click(document.querySelector(".point-sheet-backdrop"));
    await flushPromises();

    expect(screen.queryByText(/Add reference point/)).toBeNull();
    expect(screen.getByText(/Add a reference point/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Mark my position on the ring/ })).toBeTruthy();
    expect(screen.queryByText(/That's you/)).toBeNull();
    expect(addReferencePoint).not.toHaveBeenCalled();
  });

  it("walks through the demo messages and opens the guide overlay", async () => {
    await startDemo();
    await giveFix();
    await screen.findByText(/Add a reference point/);
    expect(screen.queryByRole("button", { name: /Add a real map/ })).toBeNull();

    await placeOnRing();
    await screen.findByText(/Try taking a few steps/);
    expect(screen.queryByRole("button", { name: /Add a real map/ })).toBeNull();

    fireEvent.click(demoButton(/Next/));
    await screen.findByText(/Points mode and view mode/);
    expect(screen.queryByRole("button", { name: /Add a real map/ })).toBeNull();

    fireEvent.click(demoButton(/Next/));
    await screen.findByText(/That's all you need/);
    expect(screen.getByText(/opens the photo and OpenStreetMap side by side/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Add a real map/ })).toBeNull();

    fireEvent.click(demoButton(/Next/));
    await screen.findByText(/You can keep playing with this map/);
    expect(screen.getByRole("button", { name: /Add a real map/ })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /here$/ }));
    await screen.findByRole("dialog", { name: /Getting the best from Muaps/ });
    expect(screen.getByText(/Two points: place, scale and rotate/)).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    await flushPromises();
    expect(screen.queryByRole("dialog", { name: /Getting the best from Muaps/ })).toBeNull();
  });

  it("does not advance on movement; Next moves to the modes message", async () => {
    await startDemo();
    await giveFix();
    await placeOnRing();
    await screen.findByText(/Try taking a few steps/);

    await giveFix({ latitude: 40.00002, longitude: -74, accuracy: 10 });
    await screen.findByText(/Try taking a few steps/);
    expect(screen.queryByText(/Points mode and view mode/)).toBeNull();

    fireEvent.click(demoButton(/Next/));
    await screen.findByText(/Points mode and view mode/);

    fireEvent.click(demoButton(/Next/));
    await screen.findByText(/That's all you need/);
  });

  it("uses the viewer's center-on-me button instead of a demo recenter", async () => {
    await startDemo();
    await giveFix();
    await screen.findByText(/Add a reference point/);

    const button = screen.getByRole("button", { name: /Center on me/ });
    expect(button.disabled).toBe(true);
    expect(screen.queryByRole("button", { name: /Recenter/ })).toBeNull();

    await placeOnRing();
    await screen.findByText(/Try taking a few steps/);
    expect(screen.getByRole("button", { name: /Center on me/ }).disabled).toBe(false);
  });

  it("uses the normal add and edit flow after the demo fit", async () => {
    await startDemo();
    await giveFix();
    await placeOnRing();
    await screen.findByText(/Try taking a few steps/);

    // A tap away from the flags starts the viewer's normal add-point flow.
    clickCanvasAt(250, 250);
    await screen.findByText(/Add reference point/);
    expect(screen.getByRole("button", { name: /Enter coordinates/ })).toBeTruthy();
    fireEvent.click(document.querySelector(".point-sheet-backdrop"));
    await flushPromises();

    // A tap on a flag opens the viewer's normal edit sheet.
    clickCanvasAt(window.innerWidth / 2, window.innerHeight / 2);
    await screen.findByText(/Edit reference point/);
    fireEvent.click(document.querySelector(".point-sheet-backdrop"));
    await flushPromises();
  });

  it("teaches points mode and view mode, unlocking the toggle after the fit", async () => {
    await startDemo();
    await giveFix();
    await screen.findByText(/Add a reference point/);

    // The demo cannot complete its fit outside points mode.
    let button = pointsModeButton();
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-pressed")).toBe("true");

    await placeOnRing();
    await screen.findByText(/Try taking a few steps/);
    fireEvent.click(demoButton(/Next/));
    await screen.findByText(/Points mode and view mode/);

    button = pointsModeButton();
    expect(button.disabled).toBe(false);
    expect(button.classList.contains("demo-attention")).toBe(true);
    expect(screen.getByText(/You are in points mode/)).toBeTruthy();

    // View mode hides the flags and the panel follows the toggle.
    globalThis.__canvasTestUtil.reset();
    fireEvent.click(button);
    await flushPromises();
    await settle();

    button = pointsModeButton();
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(button.classList.contains("active")).toBe(false);
    expect(screen.getByText(/You are in view mode/)).toBeTruthy();
    expect(
      globalThis.__canvasTestUtil.getCtxCalls().some(([method]) => method === "quadraticCurveTo"),
    ).toBe(false);

    // The demo writes nothing.
    expect(localStorage.getItem("muaps:points-mode:demo")).toBeNull();

    // The wrap-up step does not assume points mode.
    fireEvent.click(demoButton(/Next/));
    await screen.findByText(/That's all you need/);
    expect(screen.getByText(/Switch back to points mode/)).toBeTruthy();

    globalThis.__canvasTestUtil.reset();
    fireEvent.click(pointsModeButton());
    await flushPromises();
    await settle();

    expect(pointsModeButton().getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(/Tap the map to add a point/)).toBeTruthy();
    expect(
      globalThis.__canvasTestUtil.getCtxCalls().some(([method]) => method === "quadraticCurveTo"),
    ).toBe(true);
  });

  it("offers Color in the demo menu and keeps the change in memory", async () => {
    await startDemo();
    await giveFix();
    await placeOnRing();
    await screen.findByText(/Try taking a few steps/);

    clickMenuItem(/^Color$/);
    await screen.findByRole("dialog");

    await fireEvent.input(screen.getByLabelText("Color"), { target: { value: "0" } });
    await fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));
    await flushPromises();

    expect(setMapOverlayColor).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();

    openMenu();
    const swatch = document.querySelector(".menu-swatch");
    expect(swatch.style.backgroundColor).toBe(rgbCss(spectrumColor(0)));
  });

  it("deletes a demo point in memory and restores it with Undo", async () => {
    await startDemo();
    await giveFix();
    await placeOnRing();
    await screen.findByText(/Try taking a few steps/);

    clickCanvasAt(window.innerWidth / 2, window.innerHeight / 2);
    await screen.findByText(/Edit reference point/);
    fireEvent.click(screen.getByRole("button", { name: /Delete point/ }));
    await flushPromises();

    await screen.findByText(/Point \d deleted/);
    // The demo writes nothing, so neither the delete nor its undo reaches the
    // database.
    expect(deleteReferencePoint).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Reference points \(1\)/ })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));
    await flushPromises();

    expect(restoreReferencePoint).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Reference points \(2\)/ })).toBeTruthy();
    expect(screen.queryByText(/Point \d deleted/)).toBeNull();
  });

  it("adds a third point in memory after the demo fit", async () => {
    await startDemo();
    await giveFix();
    await placeOnRing();
    await screen.findByText(/Try taking a few steps/);

    clickCanvasAt(250, 250);
    await screen.findByText(/Add reference point/);
    fireEvent.click(screen.getByRole("button", { name: /Enter coordinates/ }));
    fireEvent.input(screen.getByLabelText("Coordinates"), { target: { value: "40.0005, -74.0005" } });
    await flushPromises();
    fireEvent.click(screen.getByText("Save Point"));
    await flushPromises();

    expect(screen.getByRole("button", { name: /Reference points \(3\)/ })).toBeTruthy();
    expect(addReferencePoint).not.toHaveBeenCalled();
  });

  it("explains a denied permission, offers Quit and retries with a fresh watch", async () => {
    await mountDemo();
    await flushPromises();
    fireEvent.click(demoButton(/Next/));
    const firstId = lastWatchId();
    globalThis.__geolocationTestUtil.emitWatchError(firstId, "denied", 1);
    await flushPromises();

    await screen.findByText(/Location is off/);
    expect(screen.getByRole("button", { name: /Quit/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Add a real map/ })).toBeNull();

    fireEvent.click(demoButton(/Try again/));
    await flushPromises();

    expect(lastWatchId()).not.toBe(firstId);
  });

  it("quits the demo from the error state", async () => {
    window.location.hash = "#demo";
    await mountDemo();
    await flushPromises();
    fireEvent.click(demoButton(/Next/));
    globalThis.__geolocationTestUtil.emitWatchError(lastWatchId(), "denied", 1);
    await flushPromises();
    await screen.findByText(/Location is off/);

    fireEvent.click(demoButton(/Quit/));
    expect(window.location.hash).toBe("");
  });

  it("distinguishes timeout and unavailable errors", async () => {
    await mountDemo();
    await flushPromises();
    fireEvent.click(demoButton(/Next/));
    globalThis.__geolocationTestUtil.emitWatchError(lastWatchId(), "timeout", 3);
    await flushPromises();
    await screen.findByText(/GPS timed out/);

    fireEvent.click(demoButton(/Try again/));
    await flushPromises();
    globalThis.__geolocationTestUtil.emitWatchError(lastWatchId(), "unavailable", 2);
    await flushPromises();
    await screen.findByText(/No GPS fix yet/);
  });

  it("keeps the last fix when the signal drops after the point is placed", async () => {
    await startDemo();
    const watchId = lastWatchId();
    await giveFix();
    await placeOnRing();
    await screen.findByText(/Try taking a few steps/);

    globalThis.__geolocationTestUtil.emitWatchError(watchId, "denied", 1);
    await flushPromises();

    await screen.findByText(/GPS signal lost/);
    expect(screen.getByText(/Try taking a few steps/)).toBeTruthy();
  });

  it("reports an unsupported browser", async () => {
    const geo = navigator.geolocation;
    delete navigator.geolocation;

    try {
      await mountDemo();
      await flushPromises();
      fireEvent.click(demoButton(/Next/));
      await screen.findByText(/This browser does not support location/);
    } finally {
      navigator.geolocation = geo;
    }
  });

  it("does not make the demo's known flag look editable before the fit", async () => {
    await mountDemo();
    const canvas = document.querySelector("canvas");

    fireEvent.mouseMove(canvas, { clientX: 200, clientY: 200 });
    await settle();

    expect(canvas.style.cursor).not.toBe("pointer");
  });

  it("anchors the demo when the fix arrives before the drawing has loaded", async () => {
    await mountDemo({ awaitImage: false });
    await flushPromises();

    fireEvent.click(demoButton(/Next/));
    await giveFix();

    await screen.findByText(/Add a reference point/);
  });

  it("keeps the demo view across a resize", async () => {
    await startDemo();
    await giveFix();
    await placeOnRing();

    window.dispatchEvent(new Event("resize"));
    await flushPromises();

    expect(screen.getByText(/Try taking a few steps/)).toBeTruthy();
  });

  it("leaves the demo from the final Add a real map button", async () => {
    await startDemo();
    await giveFix();
    await placeOnRing();
    fireEvent.click(demoButton(/Next/));
    await screen.findByText(/Points mode and view mode/);
    fireEvent.click(demoButton(/Next/));
    await screen.findByText(/That's all you need/);
    fireEvent.click(demoButton(/Next/));
    await screen.findByText(/You can keep playing with this map/);

    fireEvent.click(demoButton(/Add a real map/));
    expect(window.location.hash).toBe("");
  });

  it("leaves the demo for the map list from the menu", async () => {
    window.location.hash = "#demo";
    await mountDemo();

    fireEvent.click(screen.getByRole("button", { name: /Open menu/ }));
    fireEvent.click(screen.getByRole("button", { name: "Exit" }));
    expect(window.location.hash).toBe("");
  });
});
