import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/svelte";
import { flushPromises } from "../../../tests/setup.js";
import GroundingPanel from "../GroundingPanel.svelte";
import { createGeoreference } from "../../lib/transforms.js";

const maplibreState = vi.hoisted(() => ({ maps: [], markers: [] }));

vi.mock("maplibre-gl", () => {
  const classes = {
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
      addControl(control) { this.controls.push(control); return this; }
      addSource(id, source) {
        this.sources[id] = { ...source, data: source.data, setData: (data) => { this.sources[id].data = data; } };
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
      fitBounds(bounds, options) {
        this.fitBoundsCalls = [...(this.fitBoundsCalls || []), { bounds, options }];
        return this;
      }
      easeTo(options) {
        this.easeToCalls = [...(this.easeToCalls || []), options];
        return this;
      }
      getZoom() { return this.zoom ?? 12; }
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
      setLngLat(lngLat) { this.lngLat = lngLat; return this; }
      addTo() { return this; }
      remove() { this.removed = true; }
      getElement() { return this.options.element; }
    },
    NavigationControl: class {
      constructor(options) { this.options = options; }
    },
  };
  return { ...classes, default: classes };
});

const W = 800;
const H = 600;
const POINTS = [
  { id: 1, u: 0.125, v: 0.125, lon: -74.0, lat: 40.0 },
  { id: 2, u: 0.875, v: 0.625, lon: -73.0, lat: 41.0 },
];
const GEOREFERENCE = createGeoreference(POINTS);
const DRAFT = { u: 0.5, v: 0.5, lat: 40.5, lon: -73.5 };
const ACTIVE_ADD = { mode: "add", index: 2, u: 0.5, v: 0.5 };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function renderPanel(overrides = {}) {
  const handlers = {
    onpick: vi.fn(),
    onlocate: vi.fn(),
    onsave: vi.fn(),
    onsavenext: vi.fn(),
    onback: vi.fn(),
  };
  const props = {
    activePoint: ACTIVE_ADD,
    referencePoints: POINTS,
    draft: DRAFT,
    pendingGround: { lat: 40.5, lon: -73.5 },
    geoTransform: GEOREFERENCE,
    imageWidth: W,
    imageHeight: H,
    userPosition: { latitude: 40.7, longitude: -74.0 },
    layout: "side",
    canSave: true,
    ...handlers,
    ...overrides,
  };
  const result = render(GroundingPanel, { props });
  await flushPromises();
  await sleep(20);
  return { ...result, ...handlers, props };
}

function readout() {
  return [...document.querySelectorAll(".grounding-readout-value")]
    .map((element) => element.textContent.trim());
}

beforeEach(() => {
  maplibreState.maps.length = 0;
  maplibreState.markers.length = 0;
});

describe("GroundingPanel", () => {
  it("shows the point, both observations, and the online map", async () => {
    const { unmount } = await renderPanel();

    expect(screen.getByText("Ground point 3")).toBeTruthy();
    expect(readout()).toEqual(["0.500, 0.500", "40.500000, -73.500000"]);
    expect(maplibreState.maps).toHaveLength(1);
    expect(maplibreState.maps[0].options.bounds).toBeTruthy();
    expect(maplibreState.maps[0].controls).toHaveLength(1);

    // Two stored points, the low-emphasis prediction, and the chosen pin.
    expect(maplibreState.markers).toHaveLength(4);

    unmount();
  });

  it("plants the chosen pin's tip on the tapped ground", async () => {
    const { unmount } = await renderPanel();
    const chosen = maplibreState.markers.find((marker) =>
      marker.options.element?.classList.contains("grounding-chosen-marker"));

    expect(chosen).toBeTruthy();
    expect(chosen.options.anchor).toBe("bottom");
    expect(chosen.lngLat).toEqual([DRAFT.lon, DRAFT.lat]);

    unmount();
  });

  it("uses the brand mark's location pin", async () => {
    const { unmount } = await renderPanel();
    const chosen = maplibreState.markers.find((marker) =>
      marker.options.element?.classList.contains("grounding-chosen-marker"));

    expect(chosen.options.element.innerHTML).toContain(
      "M0,0C-7,-26 -40,-46 -40,-72A40,40 0 1 1 40,-72C40,-46 7,-26 0,0Z",
    );
    expect(chosen.options.element.innerHTML).toContain('r="13"');

    unmount();
  });

  it("shows a loading state until the map is ready", async () => {
    const { unmount } = await renderPanel();
    expect(screen.getByText("Loading online map…")).toBeTruthy();

    maplibreState.maps[0].handlers.load();
    await flushPromises();

    expect(screen.queryByText("Loading online map…")).toBeNull();
    unmount();
  });

  it("says the tiles need a connection when they fail", async () => {
    const { unmount } = await renderPanel();
    const map = maplibreState.maps[0];

    map.handlers.error({ tile: {} });
    await flushPromises();
    expect(screen.queryByText(/needs a connection for its tiles/)).toBeNull();

    map.handlers.error({ tile: {} });
    await flushPromises();
    expect(screen.getByText(/needs a connection for its tiles/)).toBeTruthy();

    map.handlers.sourcedata({ sourceId: "osm", sourceDataType: "content" });
    await flushPromises();
    expect(screen.queryByText(/needs a connection for its tiles/)).toBeNull();

    unmount();
  });

  it("says the tiles need a connection when offline", async () => {
    const { unmount } = await renderPanel();

    window.dispatchEvent(new Event("offline"));
    await flushPromises();

    expect(screen.getByText(/needs a connection for its tiles/)).toBeTruthy();
    unmount();
  });

  it("resets the map to the bounds it opened with", async () => {
    const { unmount } = await renderPanel();
    const map = maplibreState.maps[0];
    map.handlers.load();
    await flushPromises();

    fireEvent.click(screen.getByRole("button", { name: "Reset map view" }));

    expect(map.fitBoundsCalls).toHaveLength(1);
    expect(map.fitBoundsCalls[0].bounds).toEqual(map.options.bounds);
    expect(map.fitBoundsCalls[0].options).toMatchObject({ bearing: 0, pitch: 0 });

    unmount();
  });

  it("resets an edit's map to the point", async () => {
    const editPoint = { mode: "edit", id: 1, u: 0.125, v: 0.125, lon: -74, lat: 40 };
    const { unmount } = await renderPanel({ activePoint: editPoint });
    const map = maplibreState.maps[0];
    map.handlers.load();
    await flushPromises();

    fireEvent.click(screen.getByRole("button", { name: "Reset map view" }));

    expect(map.easeToCalls).toHaveLength(1);
    expect(map.easeToCalls[0]).toMatchObject({
      center: [-74, 40],
      zoom: 16,
      bearing: 0,
      pitch: 0,
    });

    unmount();
  });

  it("reports a map tap as the ground observation", async () => {
    const { onpick } = await renderPanel();
    maplibreState.maps[0].handlers.click({ lngLat: { lng: -72.5, lat: 42.25 } });
    expect(onpick).toHaveBeenCalledWith({ lat: 42.25, lon: -72.5 });
  });

  it("ignores a click outside the map canvas", async () => {
    const { onpick } = await renderPanel();
    maplibreState.maps[0].handlers.click({
      point: { x: -10, y: -10 },
      lngLat: { lng: -72.5, lat: 42.25 },
    });
    expect(onpick).not.toHaveBeenCalled();
  });

  it("adds the footprint outline once the map style is ready", async () => {
    const { unmount } = await renderPanel();
    const map = maplibreState.maps[0];

    map.handlers.load();

    expect(map.getSource("grounding-footprint")).toBeTruthy();
    expect(map.getLayer("grounding-footprint-fill")).toBeTruthy();
    expect(map.getLayer("grounding-footprint-line")).toBeTruthy();
    expect(map.getSource("grounding-footprint").data.geometry.type).toBe("Polygon");

    unmount();
  });

  it("saves and saves-and-nexts the draft", async () => {
    const { onsave, onsavenext } = await renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Save point" }));
    expect(onsave).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Save and next" }));
    expect(onsavenext).toHaveBeenCalledTimes(1);
  });

  it("puts Use my location on the map and keeps one labelled way back", async () => {
    const { onlocate, onback } = await renderPanel();

    const locate = screen.getByRole("button", { name: "Use my location" });
    expect(locate.closest(".grounding-map-canvas")).toBeTruthy();
    fireEvent.click(locate);
    expect(onlocate).toHaveBeenCalledTimes(1);

    // One Back in either layout: the header's here, the footer's on a phone.
    const back = screen.getAllByRole("button", { name: "Back" });
    expect(back).toHaveLength(1);
    expect(back[0].closest(".grounding-header")).toBeTruthy();
    fireEvent.click(back[0]);
    expect(onback).toHaveBeenCalledTimes(1);
  });

  it("moves the map to the fix Use my location wrote", async () => {
    const { props, rerender, unmount } = await renderPanel({
      focus: { lon: -74.25, lat: 40.25, nonce: 1 },
    });
    const map = maplibreState.maps[0];

    expect(map.easeToCalls).toHaveLength(1);
    expect(map.easeToCalls[0]).toMatchObject({ center: [-74.25, 40.25], zoom: 16 });

    // Pressing again on the same fix recentres; a closer camera is left alone.
    map.zoom = 18;
    await rerender({ ...props, focus: { lon: -74.25, lat: 40.25, nonce: 2 } });
    await flushPromises();

    expect(map.easeToCalls).toHaveLength(2);
    expect(map.easeToCalls[1]).toMatchObject({ center: [-74.25, 40.25], zoom: 18 });

    unmount();
  });

  it("does not move the camera without a request", async () => {
    const { unmount } = await renderPanel();

    expect(maplibreState.maps[0].easeToCalls).toBeUndefined();

    unmount();
  });

  it("hides Use my location without a fix", async () => {
    await renderPanel({ userPosition: null });

    expect(screen.queryByRole("button", { name: "Use my location" })).toBeNull();
  });

  it("gives the row to Save point and leaves Save and next its label", async () => {
    await renderPanel();

    const save = screen.getByRole("button", { name: "Save point" });
    const next = screen.getByRole("button", { name: "Save and next" });

    expect(save.classList.contains("grounding-btn-primary")).toBe(true);
    expect(next.classList.contains("grounding-btn-compact")).toBe(true);
    expect(document.querySelectorAll(".grounding-actions .grounding-btn")).toHaveLength(2);
  });

  it("drops the header on the stacked layout and puts back beside the coordinates", async () => {
    const { onback } = await renderPanel({ layout: "stacked" });

    expect(document.querySelector(".grounding-header")).toBeNull();
    expect(screen.queryByText("Ground point 3")).toBeNull();
    // The point number still names the region for a screen reader.
    expect(screen.getByLabelText("Ground point 3")).toBeTruthy();

    const row = document.querySelector(".grounding-topline");
    const back = row.querySelector(".grounding-back");
    expect(back).toBeTruthy();
    // Right end of the row, after the coordinates.
    expect(row.lastElementChild).toBe(back);
    expect(back.textContent.trim()).toBe("Back");
    expect(back.querySelector("svg")).toBeTruthy();
    fireEvent.click(back);
    expect(onback).toHaveBeenCalledTimes(1);
  });

  it("keeps the header's hint off the stacked layout but shows its status", async () => {
    await renderPanel({ layout: "stacked", status: "Point 3 added. Tap the next point on the photo." });

    expect(screen.queryByText(/Tap the map where this point is/)).toBeNull();
    expect(document.querySelector(".grounding-status").textContent.trim())
      .toBe("Point 3 added. Tap the next point on the photo.");
  });

  it("disables saving until a ground observation exists", async () => {
    await renderPanel({
      draft: { u: 0.5, v: 0.5, lat: null, lon: null },
      pendingGround: null,
      canSave: false,
    });

    expect(screen.getByRole("button", { name: "Save point" }).disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Save and next" }).disabled).toBe(true);
    expect(readout()[1]).toBe("Tap the map");
  });

  it("asks for the photo tap when there is no draft", async () => {
    await renderPanel({ activePoint: null, draft: null, pendingGround: null, canSave: false });

    expect(readout()[0]).toBe("Tap the photo");
  });

  it("hides Save and next when editing", async () => {
    await renderPanel({
      activePoint: { mode: "edit", id: 1, index: 0, u: 0.125, v: 0.125, lat: 40, lon: -74 },
    });

    expect(screen.queryByRole("button", { name: "Save and next" })).toBeNull();
    expect(screen.getByRole("button", { name: "Save point" })).toBeTruthy();
  });

  it("prompts for the next photo tap in batch mode", async () => {
    await renderPanel({
      activePoint: null,
      draft: null,
      pendingGround: null,
      batch: true,
      canSave: false,
    });

    expect(screen.getByText("Tap the next point on the photo.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Use my location" })).toBeNull();
    expect(screen.getByRole("button", { name: "Save point" }).disabled).toBe(true);
  });

  it("removes the map and its markers on unmount", async () => {
    const { unmount } = await renderPanel();
    const map = maplibreState.maps[0];
    const markers = [...maplibreState.markers];

    unmount();

    expect(map.removed).toBe(true);
    expect(markers.every((marker) => marker.removed)).toBe(true);
  });
});
