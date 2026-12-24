<script>
  import { onMount } from 'svelte';
  import { GROUNDING_LOCATE_ZOOM, groundingInitialView } from '../lib/grounding.js';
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
    canLocate = false,
    focus = null,
    onpick,
    onlocate,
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
  let mapLoaded = $state(false);
  let mapCreated = $state(false);
  let tilesUnavailable = $state(false);
  let pointMarkers = [];
  let pendingMarker = null;
  let chosenMarker = null;
  let initialView = null;
  let tilesLoaded = false;
  let tileErrors = 0;

  // The chosen ground marker is the brand mark's location pin (the logo's
  // silhouette and hole), not MapLibre's default marker. Its tip is the
  // viewBox's bottom edge, so `anchor: 'bottom'` puts it exactly on the tapped
  // coordinate; the default 41px element leaves its tip above its bottom,
  // which is what this avoids.
  function chosenPin(color) {
    const element = document.createElement('div');
    element.className = 'grounding-chosen-marker';
    element.style.color = color;
    element.innerHTML = '<svg viewBox="-40 -112 80 112" width="26" height="36.4" aria-hidden="true"><path d="M0,0C-7,-26 -40,-46 -40,-72A40,40 0 1 1 40,-72C40,-46 7,-26 0,0Z" fill="currentColor"/><circle cx="0" cy="-72" r="13" fill="#fff"/></svg>';
    return element;
  }

  onMount(() => {
    let resizeObserver = null;

    // The library is cached after its first download, but the OSM tiles are
    // cross-origin and never enter the app's caches: they need a connection
    // every time.
    const handleOffline = () => {
      if (!tilesLoaded) tilesUnavailable = true;
    };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      tilesUnavailable = true;
    }
    window.addEventListener('offline', handleOffline);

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
        // The library could not be fetched; say so rather than leaving an
        // unexplained blank pane.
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
      window.removeEventListener('offline', handleOffline);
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
      mapLoaded = true;
      map.resize();
      updateFootprint();
      updateMarkers();
    });

    // A tile error carries the failed tile; other map errors (style, controls)
    // do not. Only conclude the tiles are unreachable when none has arrived.
    map.on('error', (event) => {
      if (!event?.tile) return;
      tileErrors += 1;
      if (tileErrors >= 2 && !tilesLoaded) tilesUnavailable = true;
    });

    map.on('sourcedata', (event) => {
      if (event?.sourceId !== 'osm' || event?.sourceDataType !== 'content') return;
      tilesLoaded = true;
      tilesUnavailable = false;
    });

    updateMarkers();
    mapCreated = true;
  }

  // Use my location writes the fix, so the camera follows it: a position the
  // user cannot see on the map is not an answer to "where am I". `mapCreated`
  // is tracked so a press that lands while the map is still loading is applied
  // as soon as there is a camera to move.
  $effect(() => {
    const request = focus;
    const created = mapCreated;
    if (!request || !created || !map) return;

    map.easeTo({
      center: [request.lon, request.lat],
      zoom: Math.max(map.getZoom(), GROUNDING_LOCATE_ZOOM),
      duration: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 800,
    });
  });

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
  <div class="grounding-map-controls">
    {#if !mapFailed && !tilesUnavailable}
      <button
        type="button"
        class="grounding-map-reset"
        aria-label="Reset map view"
        title="Reset map view"
        onclick={resetView}
        disabled={!mapLoaded}
      >
        <Icon name="reset" size={18} />
      </button>
    {/if}
    {#if canLocate}
      <button
        type="button"
        class="grounding-map-locate"
        aria-label="Use my location"
        title="Use your current position for this point"
        onclick={onlocate}
      >
        <Icon name="crosshair" size={18} />
      </button>
    {/if}
  </div>
  {#if mapFailed}
    <p class="grounding-map-error">
      Couldn't load the online map. Reconnect and try again, or go back to use your location or
      enter coordinates instead.
    </p>
  {:else if tilesUnavailable}
    <p class="grounding-map-error">
      The online map needs a connection for its tiles. Reconnect and try again, or go back to use
      your location or enter coordinates instead.
    </p>
  {:else if !mapLoaded}
    <div class="grounding-map-loading" role="status">
      <Icon name="loader" size={22} className="grounding-map-loading-icon" />
      <span>Loading online map…</span>
    </div>
  {/if}
</div>
