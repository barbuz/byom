<script>
  import { onMount } from 'svelte';
  import { groundingInitialView } from '../lib/grounding.js';
  import { imageCornersToGeo } from '../lib/mapMatch.js';
  import { DEFAULT_OVERLAY_COLOR } from '../lib/overlayColor.js';
  import Icon from '../lib/Icon.svelte';

  let {
    referencePoints = [],
    activePoint = null,
    draft = null,
    pendingGround = null,
    geoTransform = null,
    imageWidth = 0,
    imageHeight = 0,
    userPosition = null,
    overlayColor = DEFAULT_OVERLAY_COLOR,
    onpick,
  } = $props();

  const FOOTPRINT_SOURCE = 'grounding-footprint';
  const FOOTPRINT_FILL = 'grounding-footprint-fill';
  const FOOTPRINT_LINE = 'grounding-footprint-line';

  function rasterStyle() {
    return {
      version: 8,
      sources: {
        osm: {
          type: 'raster',
          tiles: [
            'https://a.tile.openstreetmap.org/{z}/{x}/{y}.png',
            'https://b.tile.openstreetmap.org/{z}/{x}/{y}.png',
            'https://c.tile.openstreetmap.org/{z}/{x}/{y}.png',
          ],
          tileSize: 256,
          attribution: '© OpenStreetMap contributors',
        },
      },
      layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
    };
  }

  let container = $state(null);
  let target = $state(null);
  let map = null;
  let maplibregl = null;
  let disposed = false;
  let styleReady = false;
  let mapFailed = $state(false);
  let mapReady = $state(false);
  let pointMarkers = [];
  let pendingMarker = null;
  let chosenMarker = null;
  let initialView = null;

  // A custom pin, not MapLibre's default marker: the default SVG's pin tip
  // sits above the bottom of its 41px element, so `anchor: 'bottom'` leaves
  // the tip a few pixels above the tapped coordinate. This path ends at the
  // viewBox's bottom edge, so the tip is exactly on the ground point.
  function chosenPin(color) {
    const element = document.createElement('div');
    element.className = 'grounding-chosen-marker';
    element.style.color = color;
    element.innerHTML = '<svg viewBox="0 0 22 30" width="22" height="30" aria-hidden="true"><path d="M11 1C5.5 1 1 5.5 1 11c0 7.5 10 18 10 18s10-10.5 10-18c0-5.5-4.5-10-10-10Z" fill="currentColor" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>';
    return element;
  }

  onMount(() => {
    let resizeObserver = null;

    (async () => {
      try {
        const module = await import('maplibre-gl');
        // The controls and attribution need MapLibre's stylesheet; load it with
        // the map rather than in the initial shell.
        await import('maplibre-gl/dist/maplibre-gl.css');
        if (disposed || !target) return;
        maplibregl = module.default ?? module;
        createMap();
      } catch {
        // The online map needs a connection the first time; say so rather
        // than leaving an unexplained blank pane.
        mapFailed = true;
        return;
      }

      if (typeof ResizeObserver === 'function') {
        resizeObserver = new ResizeObserver(() => map?.resize());
        resizeObserver.observe(container);
      }
    })();

    return () => {
      disposed = true;
      resizeObserver?.disconnect();
      clearMarkers();
      map?.remove();
      map = null;
    };
  });

  function createMap() {
    const view = groundingInitialView({
      geoTransform,
      referencePoints,
      activePoint,
      userPosition,
      imageWidth,
      imageHeight,
    });
    initialView = view;

    map = new maplibregl.Map({
      container: target,
      style: rasterStyle(),
      ...(view.bounds
        ? { bounds: view.bounds, fitBoundsOptions: { padding: 48, maxZoom: 17 } }
        : { center: view.center, zoom: view.zoom }),
    });
    mapReady = true;

    if (maplibregl.NavigationControl) {
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    }

    map.on('click', (event) => {
      // A click outside the map canvas (a photo-pane tap can arrive here)
      // produces coordinates outside it; it is not a ground observation.
      const mapCanvas = map.getCanvas?.();
      const width = mapCanvas?.clientWidth || target?.clientWidth || 0;
      const height = mapCanvas?.clientHeight || target?.clientHeight || 0;
      const { x, y } = event.point;
      if (x < 0 || y < 0 || (width > 0 && x > width) || (height > 0 && y > height)) return;
      onpick?.({ lat: event.lngLat.lat, lon: event.lngLat.lng });
    });

    map.on('load', () => {
      styleReady = true;
      map.resize();
      updateFootprint();
      updateMarkers();
    });

    updateMarkers();
  }

  /** Put the camera back where the panel opened it, including north-up. */
  function resetView() {
    if (!map || !initialView) return;
    if (initialView.bounds) {
      map.fitBounds(initialView.bounds, {
        padding: 48,
        maxZoom: 17,
        bearing: 0,
        pitch: 0,
      });
    } else {
      map.easeTo({
        center: initialView.center,
        zoom: initialView.zoom,
        bearing: 0,
        pitch: 0,
      });
    }
  }

  function clearMarkers() {
    for (const marker of pointMarkers) marker.remove();
    pointMarkers = [];
    pendingMarker?.remove();
    pendingMarker = null;
    chosenMarker?.remove();
    chosenMarker = null;
  }

  function updateMarkers(
    points = referencePoints,
    chosen = draft,
    pending = pendingGround,
    color = overlayColor,
  ) {
    if (!map || !maplibregl) return;
    clearMarkers();

    points.forEach((point, index) => {
      if (!Number.isFinite(point.lat) || !Number.isFinite(point.lon)) return;

      const element = document.createElement('div');
      element.className = 'grounding-point-marker';
      element.style.background = color;
      element.textContent = String(index + 1);

      pointMarkers.push(
        new maplibregl.Marker({ element, anchor: 'bottom' })
          .setLngLat([point.lon, point.lat])
          .addTo(map),
      );
    });

    if (pending && Number.isFinite(pending.lat) && Number.isFinite(pending.lon)) {
      const element = document.createElement('div');
      element.className = 'grounding-pending-marker';
      element.style.color = color;

      pendingMarker = new maplibregl.Marker({ element, anchor: 'center' })
        .setLngLat([pending.lon, pending.lat])
        .addTo(map);
    }

    if (chosen && Number.isFinite(chosen.lat) && Number.isFinite(chosen.lon)) {
      chosenMarker = new maplibregl.Marker({ element: chosenPin(color), anchor: 'bottom' })
        .setLngLat([chosen.lon, chosen.lat])
        .addTo(map);
    }
  }

  function updateFootprint(
    transform = geoTransform,
    width = imageWidth,
    height = imageHeight,
    color = overlayColor,
  ) {
    if (!map || !styleReady) return;

    const corners = imageCornersToGeo(transform, width, height);
    if (!corners) {
      removeFootprint();
      return;
    }

    const ring = [...corners, corners[0]];
    const data = {
      type: 'Feature',
      properties: {},
      geometry: { type: 'Polygon', coordinates: [ring] },
    };

    const source = map.getSource(FOOTPRINT_SOURCE);
    if (source) {
      source.setData(data);
    } else {
      map.addSource(FOOTPRINT_SOURCE, { type: 'geojson', data });
      map.addLayer({
        id: FOOTPRINT_FILL,
        type: 'fill',
        source: FOOTPRINT_SOURCE,
        paint: { 'fill-color': color, 'fill-opacity': 0.08 },
      });
      map.addLayer({
        id: FOOTPRINT_LINE,
        type: 'line',
        source: FOOTPRINT_SOURCE,
        paint: {
          'line-color': color,
          'line-width': 2,
          'line-dasharray': [2, 2],
          'line-opacity': 0.7,
        },
      });
    }

    if (map.getLayer(FOOTPRINT_FILL)) {
      map.setPaintProperty(FOOTPRINT_FILL, 'fill-color', color);
    }
    if (map.getLayer(FOOTPRINT_LINE)) {
      map.setPaintProperty(FOOTPRINT_LINE, 'line-color', color);
    }
  }

  function removeFootprint() {
    if (!map) return;
    if (map.getLayer(FOOTPRINT_LINE)) map.removeLayer(FOOTPRINT_LINE);
    if (map.getLayer(FOOTPRINT_FILL)) map.removeLayer(FOOTPRINT_FILL);
    if (map.getSource(FOOTPRINT_SOURCE)) map.removeSource(FOOTPRINT_SOURCE);
  }

  // Props change when the draft moves, a point is saved, or the fit updates.
  // Markers and the footprint are imperative MapLibre objects, so this is the
  // one place that syncs them to reactive state.
  $effect(() => {
    const points = referencePoints;
    const chosen = draft;
    const pending = pendingGround;
    const color = overlayColor;
    const transform = geoTransform;
    const width = imageWidth;
    const height = imageHeight;

    if (!map) return;
    updateMarkers(points, chosen, pending, color);
    updateFootprint(transform, width, height, color);
  });
</script>

<div class="grounding-map-canvas" bind:this={container}>
  <div class="grounding-map-target" bind:this={target}></div>
  {#if !mapFailed}
    <button
      type="button"
      class="grounding-map-reset"
      aria-label="Reset map view"
      title="Reset map view"
      onclick={resetView}
      disabled={!mapReady}
    >
      <Icon name="reset" size={18} />
    </button>
  {/if}
  {#if mapFailed}
    <p class="grounding-map-error">
      The online map needs a connection the first time. Go back to use your location or enter
      coordinates instead.
    </p>
  {/if}
</div>
