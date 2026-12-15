<script>
  import { tick } from 'svelte';
  import { getMap, getReferencePoints, renameMap, setMapOverlayColor } from './lib/db.js';
  import { createGeoreference, geoToUV, imageDivisor } from './lib/transforms.js';
  import { screenToImage, imageToScreen, getPointAtScreen, pinchZoomTransform, centerOnImagePoint, projectToImageBorder } from './lib/viewport.js';
  import { buildGraticule } from './lib/grid.js';
  import { drawGraticule, drawPendingPoint, drawReferencePoints } from './lib/draw.js';
  import { buildMapArchive, suggestedArchiveName, ARCHIVE_MIME } from './lib/mapArchive.js';
  import { createPositionWatch } from './lib/geolocation.js';
  import { DEFAULT_OVERLAY_COLOR, normalizeOverlayColor } from './lib/overlayColor.js';
  import { defaultPointsMode, readPointsMode, writePointsMode } from './lib/mapMode.js';
  import { formatCoordinateExamples, parseCoordinatePair } from './lib/coordinates.js';
  import {
    DEMO_EXTENT_M,
    DEMO_RING_FRACTION,
    createDemoKnownPoint,
    createDemoMapUrl,
    createDemoUserPoint,
    isOnDemoRing,
  } from './lib/demo.js';
  import UserPositionMarker from './components/UserPositionMarker.svelte';
  import MapNameDialog from './components/MapNameDialog.svelte';
  import MapColorDialog from './components/MapColorDialog.svelte';
  import AddPointSheet from './components/AddPointSheet.svelte';
  import GuideOverlay from './components/GuideOverlay.svelte';
  import Icon from './lib/Icon.svelte';
  import './styles/MapViewer.css';

  let { mapId = null, demo = false } = $props();

  let map = $state(null);
  let imageUrl = $state(null);
  let referencePoints = $state([]);
  let canvas = $state(null);
  let ctx = $state(null);
  let imageElement = $state(null);
  let imageReady = false;

  // Transform state
  let transform = $state({
    scale: 1,
    translateX: 0,
    translateY: 0,
    rotation: 0,
  });

  // Image dimensions
  let imageWidth = $state(0);
  let imageHeight = $state(0);

  // Canvas dimensions
  let canvasWidth = $state(0);
  let canvasHeight = $state(0);

  // Touch/gesture state
  let isPanning = $state(false);
  let lastTouchDistance = $state(0);
  let lastTouchAngle = $state(0);
  let lastTouchCenter = $state({ x: 0, y: 0 });
  let touchStartCenter = $state({ x: 0, y: 0 });
  let touchStartTransform = $state(null);

  // Mouse interaction state
  let isMouseDown = $state(false);
  let mouseStartPos = $state(null);
  let mouseStartTransform = $state(null);
  let mouseDragged = $state(false);

  // Transform state for GPS
  let geoTransform = $state(null);
  let geoTransformError = $state(null);
  let userPositionMarker = $state(null);


  // UI state
  let menuOpen = $state(false);
  // Points mode shows the reference flags and allows adding/editing them. In
  // view mode the map is only panned and zoomed, so a tap cannot add a point by
  // accident. The choice is remembered per map (not in the map record/export).
  let pointsMode = $state(false);
  let modeInitializedFor = null;
  let editingPoint = $state(null);
  let hoverPointIndex = $state(-1);
  let showingDebug = $state(false);
  let showingGrid = $state(false);
  let exporting = $state(false);
  let renaming = $state(false);
  let editingColor = $state(false);
  let overlayColor = $state(DEFAULT_OVERLAY_COLOR);
  let colorBeforeEdit = DEFAULT_OVERLAY_COLOR;
  let pendingReferencePoint = $state(null);
  let showingAddPointSheet = $state(false);
  let addPointError = $state('');
  let showingCoordinateSelection = $state(false);
  let coordinateMethod = $state(null);
  let manualInput = $state('');
  let manualParse = $derived(parseCoordinatePair(manualInput));
  let manualExamples = $state(formatCoordinateExamples());
  let userPosition = $state(null);
  let userPositionError = $state(null);
  let userPositionWatch = null;
  let toastMessage = $state(null);
  let toastActionLabel = $state(null);
  let toastAction = null;
  let toastTimer = null;

  // Demo-only state. The demo never writes to IndexedDB: the drawing and its
  // reference points live in memory for the life of the route.
  let gpsState = $state('idle'); // idle | waiting | granted | denied | unavailable | timeout | unsupported
  let demoAnchored = $state(false);
  // The user completes the two-point fit by tapping the ring; until then the
  // demo holds only the one known point and no georeference.
  let demoPlaced = $state(false);
  let demoHint = $state('');
  // The walkthrough the bottom panel shows: intro -> place -> move -> done -> info.
  let demoStep = $state('intro');
  // The intro is its own step: the watch starts with it, and Next skips the
  // waiting step when a fix is already available.
  let demoIntroDone = $state(false);
  let demoPointSeq = 0;
  let guideOpen = $state(false);
  let selectedLon = $state(null);
  let selectedLat = $state(null);
  let selectedAccuracy = $state(null);
  let mapContainer = $state(null);
  let osmMap = $state(null);
  let osmMapMarker = $state(null);

  // Rendering state
  let animationFrameId = $state(null);
  let needsRender = $state(false);

  // Re-runs when `mapId` changes, so a deep-link from one map to another reloads
  // the viewer instead of keeping the previous map. The read of mapId must sit
  // in the tracked part of the effect: reads after the `await` are untracked, so
  // the async body cannot supply the dependency.
  $effect(() => {
    const id = mapId;
    const isDemo = demo;
    // A new map gets its own remembered mode; reloads of the same map keep the
    // current one so adding a point never flips the viewer to view mode.
    modeInitializedFor = null;

    if (isDemo) {
      // The demo starts the viewer's watch with the intro, so a fix may already
      // be waiting when the user taps Next. Yield before loading so the reads
      // inside loadDemoData/updateGeoTransform are untracked; writing
      // referencePoints from the tracked part would re-run this effect forever.
      (async () => {
        await Promise.resolve();
        await loadDemoData();
        setupCanvas();
        startUserPositionWatch();
      })();
    } else {
      startUserPositionWatch();
      (async () => {
        // setupCanvas reads imageUrl, which loadMapData resolves asynchronously;
        // awaiting here keeps the image source from being set to null.
        await loadMapData(id);
        setupCanvas();
      })();
    }
    window.addEventListener('resize', handleResize);

    return () => {
      stopUserPositionWatch();
      if (imageUrl) {
        URL.revokeObjectURL(imageUrl);
      }
      if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
      }
      clearToastTimer();
      window.removeEventListener('resize', handleResize);
    };
  });

  async function loadMapData(id = mapId) {
    try {
      map = await getMap(parseInt(id));
      if (!map) {
        alert('Map not found');
        goBack();
        return;
      }
      overlayColor = normalizeOverlayColor(map.overlayColor);

      // Convert blob to URL
      imageUrl = URL.createObjectURL(map.imageBlob);

      // Load reference points
      referencePoints = await getReferencePoints(parseInt(id));
      updateGeoTransform();

      // Open in the mode the user last chose for this map, or a sensible
      // default on first open. Only the first load of a map initializes it, so
      // the reload after adding a point keeps points mode on.
      if (modeInitializedFor !== id) {
        const stored = readPointsMode(id);
        pointsMode = stored === null ? defaultPointsMode(Boolean(geoTransform)) === 'points' : stored === 'points';
        modeInitializedFor = id;
      }

    } catch (error) {
      console.error('Error loading map:', error);
      alert('Failed to load map');
      goBack();
    }
  }

  async function loadDemoData() {
    map = { id: 'demo', name: 'Demo map', overlayColor: DEFAULT_OVERLAY_COLOR };
    imageUrl = createDemoMapUrl();
    overlayColor = DEFAULT_OVERLAY_COLOR;
    // One known point is visible before the first fix. Its ground coordinate is
    // re-anchored to the user's real position when that fix arrives, and the
    // user completes the fit by marking their own location on the ring.
    referencePoints = [createDemoKnownPoint(0, 0, DEMO_EXTENT_M)];
    demoPlaced = false;
    demoHint = '';
    demoStep = 'intro';
    demoIntroDone = false;
    demoPointSeq = 0;
    guideOpen = false;
    pointsMode = true;
    modeInitializedFor = 'demo';
    updateGeoTransform();
  }

  function setupCanvas() {
    if (!canvas || !imageUrl) return;

    ctx = canvas.getContext('2d');
    handleResize();

    // Load image
    imageReady = false;
    imageElement = new Image();
    imageElement.onload = () => {
      imageWidth = imageElement.width;
      imageHeight = imageElement.height;
      imageReady = true;
      fitImageToCanvas();
      scheduleRender();
    };
    imageElement.onerror = () => {
      imageReady = false;
      console.error('Failed to load map image:', imageUrl);
    };
    imageElement.src = imageUrl;
  }

  function handleResize() {
    if (!canvas) return;
    canvasWidth = window.innerWidth;
    canvasHeight = window.innerHeight;
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;

    if (imageWidth > 0) {
      scheduleRender();
    }
  }

  function fitImageToCanvas() {
    const scaleX = canvasWidth / imageWidth;
    const scaleY = canvasHeight / imageHeight;
    transform.scale = Math.min(scaleX, scaleY) * 0.9;
    transform.translateX = canvasWidth / 2;
    transform.translateY = canvasHeight / 2;
  }

  /** Pixels -> [0,1] fractions using the single divisor D = max(width, height). */
  function pixelsToUV(x, y) {
    const divisor = imageDivisor(imageWidth, imageHeight);
    return { u: x / divisor, v: y / divisor };
  }

  /** [0,1] fractions -> pixels, for the pixel-space rendering/viewport edges. */
  function uvToPixels(point) {
    const divisor = imageDivisor(imageWidth, imageHeight);
    return { ...point, imageX: point.u * divisor, imageY: point.v * divisor };
  }

  function scheduleRender() {
    if (needsRender) return;
    needsRender = true;
    if (animationFrameId) cancelAnimationFrame(animationFrameId);
    animationFrameId = requestAnimationFrame(render);
  }

  function render() {
    needsRender = false;
    // drawImage throws InvalidStateError on a broken or not-yet-loaded image,
    // so skip until the source has decoded.
    if (!ctx || !imageElement || !imageReady) return;

    ctx.clearRect(0, 0, canvasWidth, canvasHeight);
    ctx.save();

    // Apply transformations
    ctx.translate(transform.translateX, transform.translateY);
    ctx.rotate(transform.rotation);
    ctx.scale(transform.scale, transform.scale);
    ctx.translate(-imageWidth / 2, -imageHeight / 2);

    // Draw image
    ctx.drawImage(imageElement, 0, 0, imageWidth, imageHeight);

    // Draw the graticule over the image but under the reference points, so the
    // points stay readable on top of it.
    if (showingGrid && grid) {
      drawGraticule(ctx, grid, transform, imageWidth, imageHeight, { labels: true, color: overlayColor });
    }

    ctx.restore();

    // Draw reference points
    ctx.save();
    ctx.translate(transform.translateX, transform.translateY);
    ctx.rotate(transform.rotation);
    ctx.scale(transform.scale, transform.scale);
    ctx.translate(-imageWidth / 2, -imageHeight / 2);

    drawReferencePoints(ctx, referencePoints, transform, imageWidth, imageHeight, {
      showingPoints: (pointsMode || editingColor) && demoPointsVisible,
      editingPointId: editingPoint ? editingPoint.id : null,
      hoverPointIndex,
      geoTransform,
      color: overlayColor,
    });

    // Draw pending reference point, with the number it will get when saved.
    if (pendingReferencePoint) {
      drawPendingPoint(ctx, pendingReferencePoint, transform, imageWidth, imageHeight, {
        label: referencePoints.length + 1,
        color: overlayColor,
      });
    }

    ctx.restore();

    // Draw user position marker
    if (userPositionMarker) {
      userPositionMarker.drawUserPosition(ctx);
    }
  }

  function updateGeoTransform() {
    try {
      geoTransform = createGeoreference(referencePoints);
      geoTransformError = null;
    } catch (error) {
      // A degenerate point set (e.g. two points sharing GPS coordinates but
      // not image coordinates) has no valid georeference. That is a property
      // of the stored points, not a load failure: keep the map usable so the
      // offending points can be edited or deleted.
      console.error('Error computing georeference:', error);
      geoTransform = null;
      geoTransformError = error.message;
    }
  }


  // Touch event handlers
  function handleTouchStart(e) {
    if (e.touches.length === 1) {
      isPanning = true;
      lastTouchCenter = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      touchStartTransform = { ...transform };
    } else if (e.touches.length === 2) {
      isPanning = false;
      const touch1 = e.touches[0];
      const touch2 = e.touches[1];
      
      lastTouchDistance = Math.hypot(
        touch2.clientX - touch1.clientX,
        touch2.clientY - touch1.clientY
      );
      
      lastTouchAngle = Math.atan2(
        touch2.clientY - touch1.clientY,
        touch2.clientX - touch1.clientX
      );
      
      lastTouchCenter = {
        x: (touch1.clientX + touch2.clientX) / 2,
        y: (touch1.clientY + touch2.clientY) / 2,
      };
      touchStartCenter = { ...lastTouchCenter };

      touchStartTransform = { ...transform };
    }
  }

  function handleTouchMove(e) {
    if (e.touches.length === 1 && isPanning) {
      const touch = e.touches[0];
      const dx = touch.clientX - lastTouchCenter.x;
      const dy = touch.clientY - lastTouchCenter.y;
      
      transform.translateX = touchStartTransform.translateX + dx;
      transform.translateY = touchStartTransform.translateY + dy;
      scheduleRender();
    } else if (e.touches.length === 2) {
      const touch1 = e.touches[0];
      const touch2 = e.touches[1];
      
      const distance = Math.hypot(
        touch2.clientX - touch1.clientX,
        touch2.clientY - touch1.clientY
      );
      
      const angle = Math.atan2(
        touch2.clientY - touch1.clientY,
        touch2.clientX - touch1.clientX
      );
      
      const center = {
        x: (touch1.clientX + touch2.clientX) / 2,
        y: (touch1.clientY + touch2.clientY) / 2,
      };
      
      // Scale
      const scaleFactor = distance / lastTouchDistance;
      const newScale = touchStartTransform.scale * scaleFactor;
      const clampedScale = Math.max(0.1, Math.min(10, newScale));

      // Zoom to the gesture scale and pan so the image point that was under
      // the starting pinch center follows the (moving) current center.
      const zoomed = pinchZoomTransform(center, touchStartTransform, clampedScale, touchStartCenter);
      transform.translateX = zoomed.translateX;
      transform.translateY = zoomed.translateY;
      transform.scale = zoomed.scale;

      // Rotation disabled for the moment 
      // const rotationDelta = angle - lastTouchAngle;
      // transform.rotation = touchStartTransform.rotation + rotationDelta;
      
      scheduleRender();
    }
  }

  function handleTouchEnd() {
    isPanning = false;
  }

  function startNewPoint(screenX, screenY) {
    // Convert screen coordinates to image coordinates
    const imageCoords = screenToImage(screenX, screenY, transform, imageWidth, imageHeight);
    
    if (imageCoords) {
      const { u, v } = pixelsToUV(imageCoords.x, imageCoords.y);
      pendingReferencePoint = {
        u,
        v,
        screenX: screenX,
        screenY: screenY
      };
      
      scheduleRender();
      openAddPointSheet();
    }
  }

  /**
   * Start the demo's reference point the same way the viewer does: place a
   * pending point, then let the user confirm its real-world coordinates in the
   * add-point sheet. The point snaps to the ring rather than the raw tap, so
   * the two-point fit always has the intended scale.
   */
  function startDemoPoint() {
    if (!demoIntroDone || !userPosition || demoPlaced || showingAddPointSheet || showingCoordinateSelection) return;

    pendingReferencePoint = {
      u: DEMO_RING_FRACTION.u,
      v: DEMO_RING_FRACTION.v,
    };
    demoHint = '';
    scheduleRender();
    openAddPointSheet();
  }

  function handleDemoTap(screenX, screenY) {
    if (!demoIntroDone || !userPosition || demoPlaced || showingAddPointSheet || showingCoordinateSelection) return;

    const imageCoords = screenToImage(screenX, screenY, transform, imageWidth, imageHeight);
    if (!imageCoords) return;

    const { u, v } = pixelsToUV(imageCoords.x, imageCoords.y);
    if (isOnDemoRing(u, v)) {
      startDemoPoint();
    } else {
      demoHint = 'Tap the ring on the map.';
      scheduleRender();
    }
  }

  /** @returns {boolean} whether an existing point was hit and opened for editing */
  function handlePointEditing(screenX, screenY) {
    if (!pointsMode) return false;
    
    const pointIndex = getPointAtScreen(screenX, screenY, referencePoints.map(uvToPixels), transform, imageWidth, imageHeight);

    if (pointIndex < 0) return false;
    
    editingPoint = { ...referencePoints[pointIndex], index: pointIndex };
    scheduleRender();
    return true;
  }

  function handleCanvasClick(e) {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    
    // A mouse drag to pan still emits a trailing click; ignore it so panning
    // never adds a point. Touch drags emit no click at all.
    if (mouseDragged) {
      mouseDragged = false;
      return;
    }

    // Until the demo's two-point fit is complete, tapping the ring is the only
    // way to add a point; other taps just nudge. After the fit, the demo uses
    // the viewer's normal add/edit behaviour.
    if (demo && !demoPlaced) {
      handleDemoTap(x, y);
      return;
    }

    // View mode is for panning and zooming only: a tap must never add or edit
    // a point there.
    if (!pointsMode) return;

    // A tap on an existing point edits it; any other tap starts a new point.
    if (!handlePointEditing(x, y)) {
      startNewPoint(x, y);
    }
  }

  function handleCanvasMouseMove(e) {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    
    // Handle hover effects for points. Before the demo's fit is complete the
    // flags are fixed, so they must not look editable.
    if (demo && !demoPlaced) {
      if (hoverPointIndex !== -1) {
        hoverPointIndex = -1;
        canvas.style.cursor = 'default';
        scheduleRender();
      }
    } else if (pointsMode) {
      const pointIndex = getPointAtScreen(x, y, referencePoints.map(uvToPixels), transform, imageWidth, imageHeight);
      
      if (pointIndex !== hoverPointIndex) {
        hoverPointIndex = pointIndex;
        canvas.style.cursor = pointIndex >= 0 ? 'pointer' : 'default';
        scheduleRender();
      }
    } else {
      if (hoverPointIndex !== -1) {
        hoverPointIndex = -1;
        canvas.style.cursor = 'default';
        scheduleRender();
      }
    }
    
    // Handle panning with mouse drag
    if (isMouseDown && mouseStartPos) {
      const dx = x - mouseStartPos.x;
      const dy = y - mouseStartPos.y;

      if (Math.abs(dx) > 5 || Math.abs(dy) > 5) mouseDragged = true;

      transform.translateX = mouseStartTransform.translateX + dx;
      transform.translateY = mouseStartTransform.translateY + dy;
      scheduleRender();
    }
  }

  function handleWheel(e) {
    e.preventDefault();
    const scaleFactor = e.deltaY > 0 ? 0.9 : 1.1;
    transform.scale *= scaleFactor;
    transform.scale = Math.max(0.1, Math.min(10, transform.scale));
    scheduleRender();
  }

  function handleMouseDown(e) {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    
    isMouseDown = true;
    mouseDragged = false;
    mouseStartPos = { x, y };
    mouseStartTransform = { ...transform };
  }

  function handleMouseUp(e) {
    isMouseDown = false;
    mouseStartPos = null;
    mouseStartTransform = null;
  }

  function goBack() {
    window.location.hash = '';
  }

  // Export the map as a `.byom` archive. The native share sheet is only offered
  // where the platform accepts this file type (iOS Safari); Chrome's Web Share
  // implementation permits a fixed list of extensions and MIME types, and
  // `.byom` is not on it, so Chrome downloads instead.
  async function exportMap() {
    if (!map || exporting) return;
    exporting = true;
    try {
      const archive = await buildMapArchive({ map, referencePoints, imageBlob: map.imageBlob });
      const file = new File([archive], suggestedArchiveName(map.name), { type: ARCHIVE_MIME });

      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: map.name });
          return;
        } catch (error) {
          // A user who cancels the sheet is not an error worth reporting; only
          // a genuine failure falls through to the download.
          if (error?.name === 'AbortError') return;
        }
      }

      downloadBlob(archive, file.name);
    } catch (error) {
      console.error('Error exporting map:', error);
      alert('Failed to export map');
    } finally {
      exporting = false;
    }
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    // Revoke on a later tick: revoking synchronously can cancel the download in
    // some browsers before it has started.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  function centerOnUser() {
    const position = userPosition;
    if (!position || !geoTransform) return;

    let imageX;
    let imageY;
    try {
      const { u, v } = geoToUV(position.longitude, position.latitude, geoTransform);
      const divisor = imageDivisor(imageWidth, imageHeight);
      imageX = u * divisor;
      imageY = v * divisor;
    } catch (error) {
      console.error('Error centering on user position:', error);
      return;
    }

    // Off the map, the marker is an arrow on the border; centre on that rather
    // than on the unreachable ground position, which would pan the map away.
    if (imageX < 0 || imageX > imageWidth || imageY < 0 || imageY > imageHeight) {
      ({ x: imageX, y: imageY } = projectToImageBorder(imageX, imageY, imageWidth, imageHeight));
    }

    transform = centerOnImagePoint(
      imageX,
      imageY,
      transform,
      imageWidth,
      imageHeight,
      { x: canvasWidth / 2, y: canvasHeight / 2 },
    );
    scheduleRender();
  }

  function togglePointsMode() {
    if (demo) return;
    pointsMode = !pointsMode;
    if (map?.id != null) {
      writePointsMode(map.id, pointsMode ? 'points' : 'view');
    }
    if (!pointsMode) {
      editingPoint = null;
      hoverPointIndex = -1;
      closeAddPointSheet();
    }
    scheduleRender();
  }

  function startRename() {
    if (!map) return;
    renaming = true;
  }

  function startColorChange() {
    if (!map) return;
    colorBeforeEdit = overlayColor;
    editingColor = true;
  }

  function previewOverlayColor(color) {
    overlayColor = normalizeOverlayColor(color);
    scheduleRender();
  }

  function cancelColorChange() {
    overlayColor = colorBeforeEdit;
    editingColor = false;
    scheduleRender();
  }

  async function saveOverlayColor(color) {
    const next = normalizeOverlayColor(color);
    editingColor = false;

    if (!map || next === colorBeforeEdit) {
      overlayColor = colorBeforeEdit;
      scheduleRender();
      return;
    }

    try {
      map = await setMapOverlayColor(map.id, next);
      overlayColor = normalizeOverlayColor(map.overlayColor);
    } catch (error) {
      overlayColor = colorBeforeEdit;
      console.error('Error changing map color:', error);
      alert('Failed to change map color');
    }

    scheduleRender();
  }

  function cancelRename() {
    renaming = false;
  }

  async function saveRename(name) {
    renaming = false;
    if (!map || name === map.name) return;

    try {
      map = await renameMap(map.id, name);
    } catch (error) {
      console.error('Error renaming map:', error);
      alert('Failed to rename map');
    }
  }

  function toggleMenu() {
    menuOpen = !menuOpen;
  }

  function closeMenu() {
    menuOpen = false;
  }

  function handleMenuKeydown(event) {
    if (event.key === 'Escape' && menuOpen) closeMenu();
  }

  function runMenuAction(action) {
    menuOpen = false;
    action();
  }

  function isValidCoordinate(lat, lon) {
    return Number.isFinite(lat) && Number.isFinite(lon) &&
      lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
  }

  /**
   * Return the fitter's error message for a candidate point set, or null when
   * it georeferences cleanly. Reusing createGeoreference's own validation
   * catches every degenerate case (duplicate GPS coordinates, collinear
   * points, ...), not just the ones enumerated here.
   */
  function transformErrorFor(points) {
    try {
      createGeoreference(points);
      return null;
    } catch (error) {
      return error.message;
    }
  }

  async function saveEditedPoint() {
    if (!editingPoint) return;

    // An emptied numeric field binds to null/undefined; persisting that would
    // leave the map unloadable once the fitters reject the point.
    if (!isValidCoordinate(editingPoint.lat, editingPoint.lon)) {
      alert('Latitude must be between -90 and 90 and longitude between -180 and 180');
      return;
    }

    // Guard the edited set too, so a correction cannot itself brick the map.
    // This is also the recovery path: an edit that makes the points distinct
    // validates cleanly and is allowed through.
    const candidate = referencePoints.map((point) =>
      point.id === editingPoint.id
        ? { ...point, lon: editingPoint.lon, lat: editingPoint.lat }
        : point,
    );
    const transformError = transformErrorFor(candidate);
    if (transformError) {
      alert(`Cannot save this point: ${transformError}`);
      return;
    }

    if (demo) {
      referencePoints = referencePoints.map((point) =>
        point.id === editingPoint.id
          ? { ...point, lon: editingPoint.lon, lat: editingPoint.lat }
          : point,
      );
      editingPoint = null;
      updateGeoTransform();
      scheduleRender();
      return;
    }

    try {
      const { updateReferencePoint } = await import('./lib/db.js');
      await updateReferencePoint(editingPoint.id, {
        lon: editingPoint.lon,
        lat: editingPoint.lat,
      });
      
      editingPoint = null;
      await loadMapData();
      scheduleRender();
    } catch (error) {
      console.error('Error updating point:', error);
      alert('Failed to update point');
    }
  }

  async function deleteEditingPoint() {
    if (!editingPoint || !confirm('Delete this reference point?')) return;
    
    if (demo) {
      referencePoints = referencePoints.filter((point) => point.id !== editingPoint.id);
      editingPoint = null;
      updateGeoTransform();
      scheduleRender();
      return;
    }

    try {
      const { deleteReferencePoint } = await import('./lib/db.js');
      await deleteReferencePoint(editingPoint.id);
      
      editingPoint = null;
      await loadMapData();
      scheduleRender();
    } catch (error) {
      console.error('Error deleting point:', error);
      alert('Failed to delete point');
    }
  }

  function cancelEdit() {
    editingPoint = null;
    scheduleRender();
  }

  function toggleDebug() {
    showingDebug = !showingDebug;
  }

  function toggleGrid() {
    showingGrid = !showingGrid;
    scheduleRender();
  }

  function resetCoordinateSelection() {
    selectedLat = null;
    selectedLon = null;
    selectedAccuracy = null;
    manualInput = '';
  }

  async function openAddPointSheet() {
    if (!pendingReferencePoint) return;
    hideToast();
    addPointError = '';
    manualInput = '';
    showingAddPointSheet = true;
    scheduleRender();

    // The sheet covers the bottom of the map; if the tapped spot is under it,
    // shift the map up so the pending flag stays visible.
    await tick();
    nudgeMapForSheet();
  }

  function nudgeMapForSheet() {
    if (!pendingReferencePoint || !imageWidth || !imageHeight) return;
    const sheet = document.querySelector('.add-point-sheet');
    if (!sheet) return;

    const divisor = imageDivisor(imageWidth, imageHeight);
    const screen = imageToScreen(
      pendingReferencePoint.u * divisor,
      pendingReferencePoint.v * divisor,
      transform,
      imageWidth,
      imageHeight,
    );
    const visibleBottom = Math.max(16, canvasHeight - sheet.getBoundingClientRect().height - 16);

    if (screen.y > visibleBottom) {
      transform.translateY -= screen.y - visibleBottom;
      scheduleRender();
    }
  }

  function closeAddPointSheet() {
    showingAddPointSheet = false;
    pendingReferencePoint = null;
    addPointError = '';
    scheduleRender();
  }

  function hideCoordinateSelection() {
    showingCoordinateSelection = false;
    showingAddPointSheet = false;
    coordinateMethod = null;
    pendingReferencePoint = null;
    addPointError = '';
    resetCoordinateSelection();
    scheduleRender();
  }

  function backToAddSheet() {
    showingCoordinateSelection = false;
    coordinateMethod = null;
    resetCoordinateSelection();
    openAddPointSheet();
  }

  function selectCoordinateMethod(method) {
    showingAddPointSheet = false;
    coordinateMethod = method;
    resetCoordinateSelection();
    if (method === 'manual') {
      // Capture the fix once, when the form opens: a live hint would jitter,
      // and manual entry is often for a point away from the current fix.
      manualExamples = formatCoordinateExamples(userPosition?.latitude, userPosition?.longitude);
    }
    showingCoordinateSelection = true;

    if (method === 'map') {
      setTimeout(() => initMap(), 100);
    }
    scheduleRender();
  }

  async function addPointHere() {
    if (!pendingReferencePoint || !userPosition) return;

    // Capture the fix at the moment of the tap; the watch may deliver another
    // one while the save is in flight.
    const lon = userPosition.longitude;
    const lat = userPosition.latitude;
    const accuracy = userPosition.accuracy;
    const u = pendingReferencePoint.u;
    const v = pendingReferencePoint.v;
    const previousCount = referencePoints.length;

    const candidate = [...referencePoints, { u, v, lon, lat }];
    const transformError = transformErrorFor(candidate);
    if (transformError) {
      addPointError = `Cannot add this point: ${transformError}`;
      return;
    }

    addPointError = '';

    if (demo) {
      showingAddPointSheet = false;
      pendingReferencePoint = null;
      if (!demoPlaced) {
        applyDemoFit(lat, lon, accuracy);
      } else {
        referencePoints = [
          ...referencePoints,
          { id: `demo-added-${++demoPointSeq}`, u, v, lon, lat, accuracy },
        ];
        updateGeoTransform();
        scheduleRender();
      }
      return;
    }

    try {
      const { addReferencePoint } = await import('./lib/db.js');
      const id = await addReferencePoint({
        mapId: parseInt(mapId),
        u,
        v,
        lon,
        lat,
        accuracy,
      });

      showingAddPointSheet = false;
      pendingReferencePoint = null;
      await loadMapData();
      scheduleRender();

      const pointNumber = previousCount + 1;
      const accuracyText = Number.isFinite(accuracy) && accuracy > 0
        ? `±${Math.round(accuracy)} m`
        : null;
      let message;
      if (previousCount === 0) {
        message = 'Point 1 added — add one more to calibrate.';
      } else if (previousCount === 1) {
        message = 'Point 2 added — map calibrated.';
      } else if (accuracyText && accuracy > 30) {
        message = `Point ${pointNumber} added with poor accuracy (${accuracyText}).`;
      } else {
        message = `Point ${pointNumber} added${accuracyText ? ` · ${accuracyText}` : ''}.`;
      }

      showToast(message, { actionLabel: 'Undo', onAction: () => undoAddedPoint(id) });
    } catch (error) {
      console.error('Error saving reference point:', error);
      addPointError = 'Failed to save reference point.';
    }
  }

  async function undoAddedPoint(id) {
    hideToast();
    try {
      const { deleteReferencePoint } = await import('./lib/db.js');
      await deleteReferencePoint(id);
      await loadMapData();
      scheduleRender();
    } catch (error) {
      console.error('Error undoing point:', error);
      alert('Failed to undo');
    }
  }

  function showToast(message, { actionLabel = null, onAction = null } = {}) {
    clearToastTimer();
    toastMessage = message;
    toastActionLabel = actionLabel;
    toastAction = onAction;
    toastTimer = setTimeout(() => {
      toastTimer = null;
      toastMessage = null;
      toastActionLabel = null;
      toastAction = null;
    }, 6000);
  }

  function hideToast() {
    clearToastTimer();
    toastMessage = null;
    toastActionLabel = null;
    toastAction = null;
  }

  function clearToastTimer() {
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
  }

  function runToastAction() {
    const action = toastAction;
    hideToast();
    action?.();
  }

  function stopUserPositionWatch() {
    if (userPositionWatch) {
      userPositionWatch.stop();
      userPositionWatch = null;
    }
  }

  function startUserPositionWatch() {
    stopUserPositionWatch();
    userPositionError = null;

    if (!navigator.geolocation) {
      userPositionError = 'Geolocation not supported';
      gpsState = 'unsupported';
      return;
    }

    gpsState = 'waiting';
    userPositionWatch = createPositionWatch({
      onChange: (position) => {
        userPosition = position;
        userPositionError = null;
        gpsState = 'granted';
        if (demo && !demoAnchored && demoIntroDone) {
          anchorDemo(position);
        }
        scheduleRender();
      },
      onError: (error) => {
        userPositionError = `GPS error: ${error.message}`;
        gpsState = error.code === 1 ? 'denied' : error.code === 3 ? 'timeout' : 'unavailable';
        scheduleRender();
      },
    });
  }

  function anchorDemo(position) {
    referencePoints = [createDemoKnownPoint(position.latitude, position.longitude, DEMO_EXTENT_M)];
    updateGeoTransform();
    demoAnchored = true;
    demoPlaced = false;
    demoHint = '';
    demoStep = 'place';
    scheduleRender();
  }

  function finishDemoIntro() {
    demoIntroDone = true;
    if (userPosition && !demoAnchored) {
      anchorDemo(userPosition);
    }
    scheduleRender();
  }

  /**
   * Complete the demo's two-point fit. Both points are rebuilt from the same
   * fix so the known point and the user's point always describe one moment.
   * @param {number} lat
   * @param {number} lon
   * @param {number|null} accuracy
   */
  function applyDemoFit(lat, lon, accuracy) {
    referencePoints = [
      createDemoKnownPoint(lat, lon, DEMO_EXTENT_M),
      createDemoUserPoint(lat, lon, accuracy),
    ];
    demoPlaced = true;
    demoHint = '';
    demoStep = 'move';
    updateGeoTransform();
    scheduleRender();
  }

  function leaveDemo() {
    window.location.hash = '';
  }

  async function initMap() {
    if (!mapContainer) return;

    // Dynamically import MapLibre
    const maplibregl = await import('maplibre-gl');

    // Calculate initial center and zoom
    let initialCenter = [0, 0];
    let initialZoom = 2;

    if (referencePoints.length > 0) {
      // Calculate bounds of existing reference points
      let minLat = Infinity, maxLat = -Infinity;
      let minLon = Infinity, maxLon = -Infinity;
      
      referencePoints.forEach(point => {
        minLat = Math.min(minLat, point.lat);
        maxLat = Math.max(maxLat, point.lat);
        minLon = Math.min(minLon, point.lon);
        maxLon = Math.max(maxLon, point.lon);
      });
      
      // Calculate center
      const avgLat = (minLat + maxLat) / 2;
      const avgLon = (minLon + maxLon) / 2;
      initialCenter = [avgLon, avgLat];
      
      // Calculate zoom to fit all points with padding
      const latDiff = maxLat - minLat;
      const lonDiff = maxLon - minLon;
      const maxDiff = Math.max(latDiff, lonDiff);
      
      // Adjust zoom based on the spread of points
      if (maxDiff > 10) {
        initialZoom = 4; // Very large area (country/continental)
      } else if (maxDiff > 5) {
        initialZoom = 6; // Large area (state/province)
      } else if (maxDiff > 1) {
        initialZoom = 8; // Medium area (city/region)
      } else if (maxDiff > 0.1) {
        initialZoom = 10; // Small area (neighborhood)
      } else if (maxDiff > 0.01) {
        initialZoom = 12; // Very small area (street level)
      } else {
        initialZoom = 14; // Tiny area (building level)
      }
    } else if (userPosition) {
      // Use current GPS location
      initialCenter = [userPosition.longitude, userPosition.latitude];
      initialZoom = 14; // Street level zoom for GPS location
    }

    osmMap = new maplibregl.Map({
      container: mapContainer,
      style: {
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
        layers: [
          {
            id: 'osm',
            type: 'raster',
            source: 'osm',
          },
        ],
      },
      center: initialCenter,
      zoom: initialZoom,
    });

    osmMap.on('click', (e) => {
      const { lng, lat } = e.lngLat;
      selectedLon = lng;
      selectedLat = lat;
      selectedAccuracy = null;

      // Add/update marker
      if (osmMapMarker) {
        osmMapMarker.setLngLat([lng, lat]);
      } else {
        osmMapMarker = new maplibregl.Marker({ color: '#2196F3' })
          .setLngLat([lng, lat])
          .addTo(osmMap);
      }
    });

    // Fallback: try to get user's location if we still don't have a good center
    if (referencePoints.length === 0 && !userPosition && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          osmMap.setCenter([position.coords.longitude, position.coords.latitude]);
          osmMap.setZoom(14); // Street level zoom
        },
        () => {
          // Ignore error, keep default center
        }
      );
    }
  }

  async function saveReferencePoint() {
    if (!pendingReferencePoint) return;

    // Capture the coordinates shown when Save was tapped: the GPS watch or the
    // map picker may change while the async save is in flight.
    let lat;
    let lon;
    let accuracy;
    if (coordinateMethod === 'manual') {
      const parsed = parseCoordinatePair(manualInput);
      if (!parsed.ok) return;
      lat = parsed.lat;
      lon = parsed.lon;
      accuracy = null;
    } else {
      if (selectedLon === null || selectedLat === null) return;
      lat = selectedLat;
      lon = selectedLon;
      accuracy = selectedAccuracy;
    }

    const u = pendingReferencePoint.u;
    const v = pendingReferencePoint.v;

    // Refuse a point that would leave the map without a valid georeference,
    // rather than persisting a set that renders the map unusable.
    const candidate = [
      ...referencePoints,
      { u, v, lon, lat },
    ];
    const transformError = transformErrorFor(candidate);
    if (transformError) {
      alert(`Cannot add this point: ${transformError}`);
      return;
    }

    if (demo) {
      hideCoordinateSelection();
      if (!demoPlaced) {
        // The demo's first point rebuilds both points from the confirmed fix.
        applyDemoFit(lat, lon, accuracy);
      } else {
        // After the fit the demo keeps the viewer's normal add behaviour, just
        // in memory: append the point and refit.
        referencePoints = [
          ...referencePoints,
          { id: `demo-added-${++demoPointSeq}`, u, v, lon, lat, accuracy },
        ];
        updateGeoTransform();
        scheduleRender();
      }
      return;
    }

    try {
      const { addReferencePoint } = await import('./lib/db.js');
      await addReferencePoint({
        mapId: parseInt(mapId),
        u: pendingReferencePoint.u,
        v: pendingReferencePoint.v,
        lon,
        lat,
        accuracy,
      });

      hideCoordinateSelection();
      await loadMapData();
      scheduleRender();
    } catch (error) {
      console.error('Error saving reference point:', error);
      alert('Failed to save reference point');
    }
  }

  let canSavePoint = $derived(
    pendingReferencePoint &&
    (coordinateMethod === 'manual'
      ? manualParse.ok
      : selectedLon !== null && selectedLat !== null),
  );
  // Two points are enough to fit the similarity model, so the add-point hint
  // stops there rather than at the three-point affine threshold.
  let needsMorePoints = $derived(referencePoints.length < 2);
  // Input wording follows the primary pointer: a coarse pointer means touch.
  const isTouchInput = (() => {
    if (typeof window === 'undefined') return false;
    if (typeof window.matchMedia === 'function') {
      return window.matchMedia('(pointer: coarse)').matches;
    }
    return typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0;
  })();
  const pointerVerb = isTouchInput ? 'Tap' : 'Click';
  const pointerVerbLower = pointerVerb.toLowerCase();
  // A fine primary pointer means a desktop-class device. The demo says so
  // because a computer's location is often coarse and does not move.
  const isDesktop = !isTouchInput;
  let canCenterOnUser = $derived(Boolean(userPosition && geoTransform));
  // A fitted map should not fold; if it does, a reference point is almost
  // certainly misplaced, so surface it as a likely error rather than rendering
  // a silently distorted map. The matrix models (2–4 points) and the MLS warp
  // (5+) share this one test, and the same wording.
  let geoTransformFolded = $derived(Boolean(geoTransform?.isFolded()));
  // A near-collinear layout can flip the affine determinant on a few metres of
  // GPS or click error, so the fold message would blame a point when the
  // layout is the real cause. Prefer the layout diagnosis when both apply.
  let geoTransformNearCollinear = $derived(Boolean(geoTransform?.isNearCollinear?.()));

  // The fine graticule is derived from the georeference and the image
  // dimensions, so it is rebuilt only when those change (loading a map, editing
  // a reference point) - never on a GPS fix or a pan/zoom. The render path only
  // selects a display level from `transform.scale`.
  let grid = $derived(buildGraticule(geoTransform, imageWidth, imageHeight));

  // A fix can drop after it arrived; keep the last one on screen and say so.
  let demoGpsLost = $derived(gpsState === 'denied' || gpsState === 'timeout' || gpsState === 'unavailable');

  // The demo hides its known flag until the "Add a reference point" step, when
  // the intro is over and a fix exists. Real maps always show their points.
  let demoPointsVisible = $derived(!demo || (demoIntroDone && Boolean(userPosition)));

  // Where the demo's ring sits on screen, for its tap target. Null until the
  // intro ends and a fix exists, and after the point is placed.
  let demoRingScreen = $derived.by(() => {
    if (!demo || !demoPointsVisible || demoPlaced || showingAddPointSheet || showingCoordinateSelection || !imageWidth || !imageHeight) return null;
    const divisor = imageDivisor(imageWidth, imageHeight);
    return imageToScreen(
      DEMO_RING_FRACTION.u * divisor,
      DEMO_RING_FRACTION.v * divisor,
      transform,
      imageWidth,
      imageHeight,
    );
  });
</script>

<svelte:window onkeydown={handleMenuKeydown} />

<div class="viewer-container">
  <UserPositionMarker
    bind:this={userPositionMarker}
    position={userPosition}
    {geoTransform}
    {transform}
    {imageWidth}
    {imageHeight}
    color={overlayColor}
  />
  
  <canvas
    bind:this={canvas}
    ontouchstart={handleTouchStart}
    ontouchmove={handleTouchMove}
    ontouchend={handleTouchEnd}
    onwheel={handleWheel}
    onclick={handleCanvasClick}
    onmousemove={handleCanvasMouseMove}
    onmousedown={handleMouseDown}
    onmouseup={handleMouseUp}
    onmouseleave={handleMouseUp}
  ></canvas>

  {#if demo}
    {#if demoRingScreen}
      <button
        class="demo-ring-target"
        style="left: {demoRingScreen.x}px; top: {demoRingScreen.y}px;"
        onclick={startDemoPoint}
        aria-label="Mark my position on the ring"
      >
        <span class="demo-ring-target-label">Tap here</span>
      </button>
    {/if}

    <div class="demo-panel" role="region" aria-label="Demo">
      {#if !demoIntroDone}
        <p class="demo-title">See your position on any picture</p>
        <p class="demo-text">
          Let's say this is a map you took a photo of. Maybe from a trailhead sign, a
          festival plan, or a ski resort map. We are going to place your location on the
          map.
        </p>
        {#if isDesktop}
          <p class="demo-text demo-text-note">
            <Icon name="lightbulb" size={14} className="icon-inline" />
            BYOM is made for mobile GPS. On a computer, your location is approximate and
            may not move.
          </p>
        {/if}
        <div class="demo-actions">
          <button class="demo-btn demo-btn-primary" onclick={finishDemoIntro}>
            Next
          </button>
        </div>
      {:else if !userPosition && (gpsState === 'waiting' || gpsState === 'idle')}
        <p class="demo-title">
          <Icon name="loader" size={16} className="icon-inline" /> Getting your position…
        </p>
        <p class="demo-text">GPS is better outdoors. Your location stays on this device.</p>
      {:else if userPosition}
        {#if !demoPlaced}
          <p class="demo-title">Add a reference point</p>
          <p class="demo-text">
            The flag is a reference point we have already set for you. Tap the ring on the
            map and choose <strong>I'm here</strong> to add another one.
          </p>
          {#if demoHint}
            <p class="demo-text demo-text-warn">{demoHint}</p>
          {/if}
        {:else if demoStep === 'move'}
          <p class="demo-title">That's you</p>
          <p class="demo-text">
            The dot is your location and moves when you do. The ring is GPS accuracy.
            Try taking a few steps and see it in action.
          </p>
          {#if isDesktop}
            <p class="demo-text demo-text-note">
              <Icon name="lightbulb" size={14} className="icon-inline" />
              On a computer, your location is approximate and may not move.
            </p>
          {/if}
          <div class="demo-actions">
            <button class="demo-btn demo-btn-primary" onclick={() => (demoStep = 'done')}>
              Next
            </button>
          </div>
        {:else if demoStep === 'done'}
          <p class="demo-title">That's all you need</p>
          <p class="demo-text">
            If the position looks off, you can always add another point or fix a
            previous one by tapping on it.
          </p>
          <div class="demo-actions">
            <button class="demo-btn demo-btn-primary" onclick={() => (demoStep = 'info')}>
              Next
            </button>
          </div>
        {:else}
          <p class="demo-title">You're all set</p>
          <p class="demo-text">
            You can keep playing with this map or add a real one. If you want more
            information, <button class="demo-link" onclick={() => (guideOpen = true)}>{pointerVerbLower} here</button>.
          </p>
          <div class="demo-actions">
            <button class="demo-btn demo-btn-primary" onclick={leaveDemo}>
              Add a real map
            </button>
          </div>
        {/if}
        {#if demoGpsLost}
          <p class="demo-text demo-text-warn">GPS signal lost — showing your last fix.</p>
        {/if}
      {:else}
        <p class="demo-title">Can't show your position</p>
        <p class="demo-text">
          {gpsState === 'denied'
            ? 'Location is off. Allow location for this site in your browser settings, then try again.'
            : gpsState === 'timeout'
              ? 'GPS timed out. Step outside for a better fix, then try again.'
              : gpsState === 'unsupported'
                ? 'This browser does not support location.'
                : 'No GPS fix yet. Step outside for a better fix, then try again.'}
        </p>
        {#if isDesktop}
          <p class="demo-text demo-text-note">
            <Icon name="lightbulb" size={14} className="icon-inline" />
            BYOM is made for mobile GPS. On a computer, your location is approximate and
            may not move.
          </p>
        {/if}
        <div class="demo-actions">
          <button class="demo-btn demo-btn-primary" onclick={startUserPositionWatch}>Try again</button>
          <button class="demo-btn" onclick={leaveDemo}>Quit</button>
        </div>
      {/if}
    </div>
  {/if}

  {#if guideOpen}
    <GuideOverlay onclose={() => (guideOpen = false)} />
  {/if}

  <div class="points-mode-container">
    <button
      class="points-mode-btn {pointsMode ? 'active' : ''}"
      onclick={togglePointsMode}
      aria-label={referencePoints.length > 0
        ? `Reference points (${referencePoints.length})`
        : 'Reference points'}
      aria-pressed={pointsMode}
      disabled={demo}
      title={demo
        ? 'Reference points (demo)'
        : pointsMode
          ? 'Hide reference points'
          : 'Show reference points'}
    >
      <Icon name="flag" size={20} />
      {#if referencePoints.length > 0}
        <span class="points-badge" aria-hidden="true">{referencePoints.length}</span>
      {/if}
    </button>
  </div>

  {#if menuOpen}
    <div class="menu-backdrop" onclick={closeMenu} aria-hidden="true"></div>
  {/if}

  <div class="menu-container">
    <button
      class="menu-btn {menuOpen ? 'active' : ''}"
      onclick={toggleMenu}
      aria-label={menuOpen ? 'Close menu' : 'Open menu'}
      aria-expanded={menuOpen}
      title="Menu"
    >
      <Icon name={menuOpen ? 'x' : 'menu'} size={20} />
    </button>

    {#if menuOpen}
      <div class="menu-panel">
        {#if !demo}
          <button class="menu-item" onclick={() => runMenuAction(startRename)}>
            <Icon name="tag" size={16} />
            <span>Rename</span>
          </button>

          <button class="menu-item" onclick={() => runMenuAction(startColorChange)}>
            <Icon name="palette" size={16} />
            <span>Color</span>
            <span class="menu-swatch" style="background: {overlayColor}" aria-hidden="true"></span>
          </button>
        {/if}

        <button
          class="menu-item {showingGrid ? 'active' : ''}"
          onclick={() => runMenuAction(toggleGrid)}
        >
          <Icon name="grid" size={16} />
          <span>Grid</span>
        </button>

        {#if !demo}
          <button
            class="menu-item {showingDebug ? 'active' : ''}"
            onclick={() => runMenuAction(toggleDebug)}
          >
            <Icon name="bug" size={16} />
            <span>Debug</span>
          </button>

          <button
            class="menu-item"
            onclick={() => runMenuAction(exportMap)}
            disabled={exporting}
          >
            <Icon name="share" size={16} />
            <span>Export map</span>
          </button>
        {/if}

        <div class="menu-divider"></div>

        <button class="menu-item" onclick={() => runMenuAction(demo ? leaveDemo : goBack)}>
          <Icon name="arrow-left" size={16} />
          <span>Exit</span>
        </button>
      </div>
    {/if}
  </div>

  <button
    class="center-user-btn"
    onclick={centerOnUser}
    disabled={!canCenterOnUser}
    aria-label="Center on me"
    title="Center the map on your current location"
  >
    <!-- Crosshair: circle plus four arms. Drawn inline so the control keeps a
         crisp look independent of emoji font support. -->
    <svg
      class="center-user-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="12" r="7" />
      <line x1="12" y1="1" x2="12" y2="5" />
      <line x1="12" y1="19" x2="12" y2="23" />
      <line x1="1" y1="12" x2="5" y2="12" />
      <line x1="19" y1="12" x2="23" y2="12" />
    </svg>
  </button>

  {#if !demo && pointsMode}
    <div class="points-info">
      {#if referencePoints.length > 0}
        <div class="points-hint">
          <Icon name="lightbulb" size={14} className="icon-inline" /> {pointerVerb} a point to edit
        </div>
      {/if}
      {#if needsMorePoints}
        <div class="points-hint">
          <Icon name="map-pin" size={14} className="icon-inline" /> Add points: {pointerVerbLower} on the map
        </div>
      {/if}
      {#if geoTransformError}
        <div class="transform-status transform-error">
          <Icon name="alert" size={14} className="icon-inline" /> Georeference unavailable: {geoTransformError}
        </div>
      {:else if geoTransformNearCollinear}
        <div class="transform-status transform-error">
          <Icon name="alert" size={14} className="icon-inline" /> Nearly collinear points: you should add a point off the line
        </div>
      {:else if geoTransformFolded}
        <div class="transform-status transform-error">
          <Icon name="alert" size={14} className="icon-inline" /> Folded map: a reference point is likely misplaced
        </div>
      {/if}
    </div>

  {:else if !demo && !pointsMode}
    {#if geoTransformError || needsMorePoints}
      <div class="points-info">
        {#if geoTransformError}
          <div class="points-hint hint-error">
            <Icon name="alert" size={14} className="icon-inline" /> Georeference unavailable: {geoTransformError}
          </div>
        {:else}
          <div class="points-hint">
            <Icon name="flag" size={14} className="icon-inline" /> Open Reference points to add them
          </div>
        {/if}
      </div>
    {/if}
  {/if}

  {#if showingAddPointSheet}
    <AddPointSheet
      position={userPosition}
      gpsState={gpsState}
      error={userPositionError}
      pointNumber={referencePoints.length + 1}
      showMethods={!demo || demoPlaced}
      actionError={addPointError}
      onhere={addPointHere}
      onmap={() => selectCoordinateMethod('map')}
      onmanual={() => selectCoordinateMethod('manual')}
      onretry={startUserPositionWatch}
      onclose={closeAddPointSheet}
    />
  {/if}

  {#if toastMessage}
    <div class="toast" role="status" aria-live="polite">
      <span class="toast-message">{toastMessage}</span>
      {#if toastActionLabel}
        <button type="button" class="toast-action" onclick={runToastAction}>{toastActionLabel}</button>
      {/if}
    </div>
  {/if}

  {#if editingColor}
    <MapColorDialog
      initialColor={overlayColor}
      onpreview={previewOverlayColor}
      onconfirm={saveOverlayColor}
      oncancel={cancelColorChange}
    />
  {/if}

  {#if renaming}
    <MapNameDialog
      title="Rename map"
      initialName={map?.name ?? ''}
      confirmLabel="Save"
      cancelLabel="Cancel"
      onconfirm={saveRename}
      oncancel={cancelRename}
    />
  {/if}

  {#if editingPoint}
    <div class="modal-overlay" role="dialog" aria-modal="true" tabindex="-1" onclick={(e) => { if (e.target === e.currentTarget) cancelEdit(); }} onkeydown={(e) => { if (e.key === 'Escape') cancelEdit(); }}>
      <div class="modal-content">
        <h2>Edit Point #{editingPoint.index + 1}</h2>
        
        <div class="point-edit-info">
          <div class="info-row">
            <strong>Image coordinates:</strong>
            <span>({editingPoint.u.toFixed(3)}, {editingPoint.v.toFixed(3)})</span>
          </div>
        </div>
        
        <div class="input-group">
          <label for="edit-lat">Latitude</label>
          <input 
            id="edit-lat"
            type="number" 
            step="any"
            bind:value={editingPoint.lat}
          />
        </div>
        
        <div class="input-group">
          <label for="edit-lon">Longitude</label>
          <input 
            id="edit-lon"
            type="number" 
            step="any"
            bind:value={editingPoint.lon}
          />
        </div>
        
        <div class="button-group">
          <button class="btn btn-danger" onclick={deleteEditingPoint}>
            <Icon name="trash" size={14} />
            Delete
          </button>
          <button class="btn btn-secondary" onclick={cancelEdit}>
            Cancel
          </button>
          <button class="btn btn-primary" onclick={saveEditedPoint}>
            Save
          </button>
        </div>
      </div>
    </div>
  {/if}

  {#if showingDebug}
    <div class="modal-overlay" role="dialog" aria-modal="true" tabindex="-1" onclick={(e) => { if (e.target === e.currentTarget) toggleDebug(); }} onkeydown={(e) => { if (e.key === 'Escape') toggleDebug(); }}>
      <div class="modal-content debug-modal">
        <h2><Icon name="bug" size={20} className="icon-inline" /> Debug Information</h2>
        
        <div class="debug-section">
          <h3>Current GPS Position</h3>
          {#if userPosition}
            <div class="debug-info">
              <div class="info-row">
                <strong>Latitude:</strong>
                <span>{userPosition.latitude.toFixed(6)}</span>
              </div>
              <div class="info-row">
                <strong>Longitude:</strong>
                <span>{userPosition.longitude.toFixed(6)}</span>
              </div>
              <div class="info-row">
                <strong>Accuracy:</strong>
                <span>{userPosition.accuracy?.toFixed(0)}m</span>
              </div>
              {#if geoTransform}
                {@const imgCoords = geoToUV(userPosition.longitude, userPosition.latitude, geoTransform)}
                <div class="info-row">
                  <strong>Image Coordinates:</strong>
                  <span>({imgCoords.u.toFixed(3)}, {imgCoords.v.toFixed(3)})</span>
                </div>
              {/if}
            </div>
          {:else}
            <div class="debug-info">
              <em>No GPS data available</em>
            </div>
          {/if}
        </div>

        <div class="debug-section">
          <h3>Transform Information</h3>
          <div class="debug-info">
            <div class="info-row">
              <strong>Transform Type:</strong>
              <span>{geoTransform?.type || 'None'}</span>
            </div>
            {#if geoTransform}
              <div class="info-row">
                <strong>Near-collinear:</strong>
                <span>
                  {#if geoTransformNearCollinear}
                    <Icon name="alert" size={14} className="icon-inline" /> Yes (spread reference points out)
                  {:else}
                    No
                  {/if}
                </span>
              </div>
              <div class="info-row">
                <strong>Layout margin:</strong>
                <span>
                  {#if geoTransform.layout?.groundMarginSigma != null}
                    {geoTransform.layout.groundMarginSigma.toFixed(1)}σ (GPS)
                  {:else}
                    n/a
                  {/if}
                </span>
              </div>
              <div class="info-row">
                <strong>Folded:</strong>
                <span>
                  {#if geoTransformFolded}
                    <Icon name="alert" size={14} className="icon-inline" /> Yes (check reference points)
                  {:else}
                    No
                  {/if}
                </span>
              </div>
              <div class="info-row">
                <strong>Transform Data:</strong>
                <pre>{JSON.stringify(geoTransform, null, 2)}</pre>
              </div>
            {/if}
          </div>
        </div>

        <div class="debug-section">
          <h3>Reference Points ({referencePoints.length})</h3>
          {#if referencePoints.length > 0}
            <div class="debug-info">
              {#each referencePoints as point, index}
                <div class="point-debug">
                  <div class="point-header">Point {index + 1}</div>
                  <div class="info-row">
                    <strong>GPS:</strong>
                    <span>({point.lat.toFixed(6)}, {point.lon.toFixed(6)})</span>
                  </div>
                  <div class="info-row">
                    <strong>Image:</strong>
                    <span>({point.u.toFixed(3)}, {point.v.toFixed(3)})</span>
                  </div>
                  {#if point.accuracy}
                    <div class="info-row">
                      <strong>Accuracy:</strong>
                      <span>±{point.accuracy.toFixed(0)}m</span>
                    </div>
                  {/if}
                </div>
              {/each}
            </div>
          {:else}
            <div class="debug-info">
              <em>No reference points defined</em>
            </div>
          {/if}
        </div>

        <div class="debug-section">
          <h3>Image Information</h3>
          <div class="debug-info">
            <div class="info-row">
              <strong>Dimensions:</strong>
              <span>{imageWidth} × {imageHeight}</span>
            </div>
            <div class="info-row">
              <strong>Canvas:</strong>
              <span>{canvasWidth} × {canvasHeight}</span>
            </div>
            <div class="info-row">
              <strong>Scale:</strong>
              <span>{transform.scale.toFixed(3)}</span>
            </div>
            <div class="info-row">
              <strong>Translation:</strong>
              <span>({transform.translateX.toFixed(1)}, {transform.translateY.toFixed(1)})</span>
            </div>
            <div class="info-row">
              <strong>Rotation:</strong>
              <span>{(transform.rotation * 180 / Math.PI).toFixed(1)}°</span>
            </div>
          </div>
        </div>
        
        <div class="button-group">
          <button class="btn btn-secondary" onclick={toggleDebug}>
            Close
          </button>
        </div>
      </div>
    </div>
  {/if}

  {#if showingCoordinateSelection}
    <div class="modal-overlay" role="dialog" aria-modal="true" tabindex="-1" onclick={(e) => { if (e.target === e.currentTarget) hideCoordinateSelection(); }} onkeydown={(e) => { if (e.key === 'Escape') hideCoordinateSelection(); }}>
      <div class="modal-content">
        <h2><Icon name="map-pin" size={20} className="icon-inline" /> Add Reference Point</h2>
        
        <div class="point-edit-info">
          <div class="info-row">
            <strong>Image coordinates:</strong>
            <span>({pendingReferencePoint.u.toFixed(3)}, {pendingReferencePoint.v.toFixed(3)})</span>
          </div>
        </div>

        <p class="instruction">Select the real-world coordinates for this point</p>
        
        {#if coordinateMethod === 'manual'}
          <div class="coordinate-input">
            <div class="input-group">
              <label for="manual-coords">Coordinates</label>
              <input
                id="manual-coords"
                type="text"
                inputmode="text"
                autocomplete="off"
                autocapitalize="characters"
                spellcheck="false"
                aria-invalid={manualInput.trim() !== '' && !manualParse.ok}
                bind:value={manualInput}
                placeholder="e.g. {manualExamples.placeholder}"
              />
            </div>
            {#if manualInput.trim() === ''}
              <p class="coordinate-hint">
                Examples: {manualExamples.signed} · {manualExamples.dms}
              </p>
            {:else if manualParse.ok}
              <p class="coordinate-ok" role="status">
                <Icon name="check" size={14} className="icon-inline" />
                Latitude {manualParse.lat.toFixed(6)} · Longitude {manualParse.lon.toFixed(6)}
              </p>
            {:else}
              <p class="coordinate-error" role="alert">{manualParse.error}</p>
            {/if}
          </div>
        {:else if coordinateMethod === 'map'}
          <div class="map-input">
            <p class="map-instruction">Click on the map to select coordinates</p>
            <div class="map-container" bind:this={mapContainer}></div>
            {#if selectedLon !== null && selectedLat !== null}
              <div class="coords-display">
                Selected: {selectedLat.toFixed(6)}, {selectedLon.toFixed(6)}
              </div>
            {/if}
          </div>
        {/if}

        <div class="button-group">
          <button class="btn btn-secondary" onclick={backToAddSheet}>
            Back
          </button>
          <button
            class="btn btn-primary"
            disabled={!canSavePoint}
            onclick={saveReferencePoint}
          >
            Save Point
          </button>
        </div>
      </div>
    </div>
  {/if}
</div>
