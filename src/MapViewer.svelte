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
  import { isStandalone } from './lib/install.js';
  import { writeFeedbackAttachment } from './lib/feedback.js';
  import { defaultPointsMode, readPointsMode, writePointsMode } from './lib/mapMode.js';
  import { formatCoordinateExamples, formatCoordinatePair, parseCoordinatePair } from './lib/coordinates.js';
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
  import PointSheet from './components/PointSheet.svelte';
  import PointMoveBar from './components/PointMoveBar.svelte';
  import GroundingPanel from './components/GroundingPanel.svelte';
  import GuideOverlay from './components/GuideOverlay.svelte';
  import Icon from './lib/Icon.svelte';
  import {
    GROUNDING_STACK_BREAKPOINT,
    draftCandidatePoints,
    groundingViewport,
    predictedGround,
  } from './lib/grounding.js';
  import './styles/MapViewer.css';

  const MIN_SCALE = 0.1;
  const MAX_SCALE = 10;
  // A tap counts as part of a double tap when it lands near the previous one
  // and soon after it. Movement beyond TAP_SLOP makes a touch a drag, not a tap.
  const DOUBLE_TAP_MS = 300;
  const DOUBLE_TAP_SLOP = 30;
  const DOUBLE_TAP_ZOOM = 2;
  const TAP_SLOP = 5;
  const ZOOM_ANIMATION_MS = 220;

  // A received `.muap` arrives as a bare file, and nothing inside a ZIP is
  // visible on a phone, so the way in can only travel in the message the sender
  // writes. The link opens the app already asking for the file — one tap from the
  // picker — because an explainer page would be one detour further. Derived from
  // the deployment base, so it follows the app.
  const sharedMapOpenUrl = () =>
    `${new URL(import.meta.env.BASE_URL, location.origin).href}#add-muap`;

  // One message for both ways out: the share sheet carries it as the sheet's
  // text, and the download fallback puts the same words on the clipboard, since
  // Chrome refuses to share the archive and leaves the sender to attach the file
  // by hand. Identical wording on both paths, so what a recipient reads does not
  // depend on which browser the sender happened to use.
  const sharedMapMessage = () => `Open this map in Muaps: ${sharedMapOpenUrl()}`;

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
  // The previous clean tap, so a second nearby tap becomes a double-tap zoom.
  let lastTap = null;
  let touchMoved = false;
  let zoomAnimationFrame = null;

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
  let hoverPointIndex = $state(-1);
  // The debug overlay is a dev tool now: `?debug` opens it, the menu does not.
  // Its numbers are what a bug report carries, so the two stay in step.
  let showingDebug = $state(debugRequested());

  function debugRequested() {
    try {
      return typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug');
    } catch {
      return false;
    }
  }
  let showingGrid = $state(false);
  let exporting = $state(false);
  let renaming = $state(false);
  let editingColor = $state(false);
  let overlayColor = $state(DEFAULT_OVERLAY_COLOR);
  let colorBeforeEdit = DEFAULT_OVERLAY_COLOR;
  // The point being added or edited. `mode` selects the sheet's actions; u/v
  // are its image position, lon/lat/accuracy its ground position (null for a
  // new point until a method supplies one).
  let activePoint = $state(null);
  let pointSheetOpen = $state(false);
  let pointSheetError = $state('');
  // Tapping "Move on image" hides the sheet and stages a new u/v until Done.
  let moveMode = $state(false);
  let moveDraft = $state(null);
  let moveError = $state('');
  // Done stays disabled until the ghost has actually moved.
  let moveChanged = $derived(
    Boolean(moveMode && moveDraft && activePoint &&
      (moveDraft.u !== activePoint.u || moveDraft.v !== activePoint.v)),
  );
  let showingCoordinateSelection = $state(false);
  let coordinateError = $state('');
  let coordinateMethod = $state(null);
  let manualInput = $state('');
  let manualParse = $derived(parseCoordinatePair(manualInput));
  let manualExamples = $state(formatCoordinateExamples());
  // The grounding panel keeps the photo and the online map on screen together.
  // Its draft holds the two independent observations: u/v from the photo and
  // lat/lon from the map. A prediction from the current fit is shown on the
  // map but is never written into the draft.
  let groundingOpen = $state(false);
  let groundingBatch = $state(false);
  let groundDraft = $state(null);
  let groundingStatus = $state('');
  let groundingSaveError = $state('');
  let groundingSaving = $state(false);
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
      cancelZoomAnimation();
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
      if (groundingOpen) {
        fitImageToGroundingView();
      } else {
        fitImageToCanvas();
      }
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
    cancelZoomAnimation();
    canvasWidth = window.innerWidth;
    canvasHeight = window.innerHeight;
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;

    if (imageWidth > 0) {
      if (groundingOpen) fitImageToGroundingView();
      scheduleRender();
    }
  }

  function fitImageToViewport({ x, y, width, height }) {
    if (!(imageWidth > 0) || !(imageHeight > 0)) return;
    const scaleX = width / imageWidth;
    const scaleY = height / imageHeight;
    transform.scale = Math.min(scaleX, scaleY) * 0.9;
    transform.translateX = x + width / 2;
    transform.translateY = y + height / 2;
  }

  function fitImageToCanvas() {
    fitImageToViewport({ x: 0, y: 0, width: canvasWidth, height: canvasHeight });
  }

  function groundingLayout() {
    return canvasWidth > 0 && canvasWidth < GROUNDING_STACK_BREAKPOINT ? 'stacked' : 'side';
  }

  function fitImageToGroundingView() {
    fitImageToViewport(groundingViewport({
      canvasWidth,
      canvasHeight,
      layout: groundingLayout(),
    }));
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

    // While grounding an edit, the draft ghost is the point's flag; hide the
    // stored flag so the old and new image positions are not both on screen.
    const groundingEditing = groundingOpen && activePoint?.mode === 'edit';
    const pointsForDraw = groundingEditing
      ? referencePoints.filter((point) => point.id !== activePoint.id)
      : referencePoints;

    drawReferencePoints(ctx, pointsForDraw, transform, imageWidth, imageHeight, {
      showingPoints: (pointsMode || editingColor) && demoPointsVisible,
      editingPointId: activePoint?.mode === 'edit' && !groundingOpen ? activePoint.id : null,
      hoverPointIndex,
      geoTransform,
      color: overlayColor,
    });

    // The dashed ghost previews where a point will land: the tapped spot for a
    // new point, the draft while the grounding panel is open, or the staged
    // spot while an existing point is being moved.
    if (groundingOpen && groundDraft) {
      drawPendingPoint(ctx, { u: groundDraft.u, v: groundDraft.v }, transform, imageWidth, imageHeight, {
        label: activePoint ? activePoint.index + 1 : referencePoints.length + 1,
        color: overlayColor,
      });
    } else if (activePoint?.mode === 'add') {
      drawPendingPoint(ctx, activePoint, transform, imageWidth, imageHeight, {
        label: referencePoints.length + 1,
        color: overlayColor,
      });
    } else if (moveMode && moveDraft) {
      drawPendingPoint(ctx, moveDraft, transform, imageWidth, imageHeight, {
        label: (activePoint?.index ?? 0) + 1,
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
    cancelZoomAnimation();

    if (e.touches.length === 1) {
      touchMoved = false;
      isPanning = true;
      lastTouchCenter = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      touchStartTransform = { ...transform };
    } else if (e.touches.length === 2) {
      lastTap = null;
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

      if (Math.abs(dx) > TAP_SLOP || Math.abs(dy) > TAP_SLOP) touchMoved = true;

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
      const clampedScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, newScale));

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

  function handleTouchEnd(e) {
    const wasTap = isPanning && !touchMoved;
    isPanning = false;

    const touch = e.changedTouches?.[0];
    if (!wasTap || !touch || !canDoubleTapZoom()) {
      lastTap = null;
      return;
    }

    // A second tap near the previous one zooms in about it. Detecting this on
    // touchend means a drag that happens to start where the last tap landed is
    // still a drag, not half of a double tap.
    if (
      lastTap &&
      Date.now() - lastTap.time <= DOUBLE_TAP_MS &&
      Math.hypot(touch.clientX - lastTap.x, touch.clientY - lastTap.y) <= DOUBLE_TAP_SLOP
    ) {
      lastTap = null;
      zoomInAtScreenPoint(touch.clientX, touch.clientY);
      return;
    }

    lastTap = { time: Date.now(), x: touch.clientX, y: touch.clientY };
  }

  // Double-tap zoom is a view gesture. While taps place or edit reference
  // points the first tap opens the point sheet, so there is no second tap on
  // the canvas to complete the gesture (the demo stays in points mode too).
  function canDoubleTapZoom() {
    return !moveMode && !pointsMode && !groundingOpen;
  }

  function zoomInAtScreenPoint(screenX, screenY) {
    const start = { ...transform };
    const targetScale = Math.min(MAX_SCALE, start.scale * DOUBLE_TAP_ZOOM);
    if (targetScale <= start.scale) {
      cancelZoomAnimation();
      return;
    }

    const center = { x: screenX, y: screenY };
    // Interpolate the scale geometrically (constant perceived zoom speed) and
    // derive the translate from it, so the tapped point stays put throughout.
    animateView((eased, t) => {
      // Snap to the target on the last frame so float error cannot leave the
      // scale a hair past the clamp.
      const scale = t < 1 ? start.scale * Math.pow(targetScale / start.scale, eased) : targetScale;
      const zoomed = pinchZoomTransform(center, start, scale, center);
      transform.scale = zoomed.scale;
      transform.translateX = zoomed.translateX;
      transform.translateY = zoomed.translateY;
      scheduleRender();
    });
  }

  // One eased transition for every view move the app animates (double-tap zoom,
  // Center on me). `apply` receives the eased progress and the raw progress, so
  // a caller can snap on the final frame.
  function animateView(apply) {
    cancelZoomAnimation();

    if (prefersReducedMotion()) {
      apply(1, 1);
      return;
    }

    const startedAt = performance.now();
    const step = () => {
      const t = Math.min(1, (performance.now() - startedAt) / ZOOM_ANIMATION_MS);
      apply(1 - Math.pow(1 - t, 3), t);
      zoomAnimationFrame = t < 1 ? requestAnimationFrame(step) : null;
    };
    zoomAnimationFrame = requestAnimationFrame(step);
  }

  function cancelZoomAnimation() {
    if (zoomAnimationFrame) {
      cancelAnimationFrame(zoomAnimationFrame);
      zoomAnimationFrame = null;
    }
  }

  function prefersReducedMotion() {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function startNewPoint(screenX, screenY) {
    const imageCoords = screenToImage(screenX, screenY, transform, imageWidth, imageHeight);
    if (!imageCoords) return;

    const { u, v } = pixelsToUV(imageCoords.x, imageCoords.y);
    activePoint = {
      mode: 'add',
      index: referencePoints.length,
      u,
      v,
      lon: null,
      lat: null,
      accuracy: null,
    };

    scheduleRender();
    openPointSheet();
  }

  /**
   * Start the demo's reference point the same way the viewer does: place a
   * pending point, then let the user confirm its real-world coordinates in the
   * point sheet. The point snaps to the ring rather than the raw tap, so the
   * two-point fit always has the intended scale.
   */
  function startDemoPoint() {
    if (!demoIntroDone || !userPosition || demoPlaced || pointSheetOpen || showingCoordinateSelection || groundingOpen) return;

    activePoint = {
      mode: 'add',
      index: referencePoints.length,
      u: DEMO_RING_FRACTION.u,
      v: DEMO_RING_FRACTION.v,
      lon: null,
      lat: null,
      accuracy: null,
    };
    demoHint = '';
    scheduleRender();
    openPointSheet();
  }

  function handleDemoTap(screenX, screenY) {
    if (!demoIntroDone || !userPosition || demoPlaced || pointSheetOpen || showingCoordinateSelection || groundingOpen) return;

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

    const point = referencePoints[pointIndex];
    activePoint = {
      mode: 'edit',
      id: point.id,
      index: pointIndex,
      u: point.u,
      v: point.v,
      lon: point.lon,
      lat: point.lat,
      accuracy: point.accuracy ?? null,
    };
    scheduleRender();
    openPointSheet();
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

    // While grounding, a photo tap moves the image half of the draft and never
    // opens the point sheet. The map half is set on the online map.
    if (groundingOpen) {
      handleGroundingPhotoTap(x, y);
      return;
    }

    // While moving a point every tap places it; panning still works because a
    // drag never reaches this handler (see above).
    if (moveMode) {
      placeMovingPoint(x, y);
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
    if (groundingOpen) {
      if (hoverPointIndex !== -1) {
        hoverPointIndex = -1;
        scheduleRender();
      }
      canvas.style.cursor = 'crosshair';
    } else if (moveMode) {
      if (hoverPointIndex !== -1) {
        hoverPointIndex = -1;
        scheduleRender();
      }
      canvas.style.cursor = 'crosshair';
    } else if (demo && !demoPlaced) {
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
    cancelZoomAnimation();
    const scaleFactor = e.deltaY > 0 ? 0.9 : 1.1;
    transform.scale *= scaleFactor;
    transform.scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, transform.scale));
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

  // Export the map as a `.muap` archive. The native share sheet is only offered
  // where the platform accepts this file type (iOS Safari); Chrome's Web Share
  // implementation permits a fixed list of extensions and MIME types, and
  // `.muap` is not on it, so Chrome downloads instead.
  async function exportMap() {
    if (!map || exporting) return;
    exporting = true;
    try {
      const archive = await buildMapArchive({ map, referencePoints, imageBlob: map.imageBlob });
      const file = new File([archive], suggestedArchiveName(map.name), { type: ARCHIVE_MIME });

      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({
            files: [file],
            title: map.name,
            text: sharedMapMessage(),
          });
          return;
        } catch (error) {
          // A user who cancels the sheet is not an error worth reporting; only
          // a genuine failure falls through to the download.
          if (error?.name === 'AbortError') return;
        }
      }

      downloadBlob(archive, file.name);
      // The download is silent: the file lands in Downloads with nothing said,
      // and the message the recipient needs is not in it. Offer the words the
      // share sheet would have carried.
      showToast(`Saved ${file.name}`, {
        actionLabel: 'Copy message',
        onAction: copySharedMapMessage,
      });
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

  // The clipboard needs a user gesture, and the toast action is one. Where it is
  // missing (a non-secure origin, an older browser) the message is short enough
  // to read, so it goes in the toast rather than failing without a word.
  async function copySharedMapMessage() {
    const message = sharedMapMessage();
    try {
      await navigator.clipboard.writeText(message);
      showToast('Message copied');
    } catch {
      showToast(message);
    }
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

    const start = { ...transform };
    const target = centerOnImagePoint(
      imageX,
      imageY,
      start,
      imageWidth,
      imageHeight,
      { x: canvasWidth / 2, y: canvasHeight / 2 },
    );

    // Ease the pan like the double-tap zoom rather than snapping, so the marker
    // stays trackable on the way to the centre.
    animateView((eased) => {
      transform.translateX = start.translateX + (target.translateX - start.translateX) * eased;
      transform.translateY = start.translateY + (target.translateY - start.translateY) * eased;
      scheduleRender();
    });
  }

  function togglePointsMode() {
    // The demo needs points mode until its fit is complete, then it uses the
    // toggle like the real viewer. Nothing is persisted: the demo is in memory.
    if (demo && !demoPlaced) return;
    pointsMode = !pointsMode;
    if (!demo && map?.id != null) {
      writePointsMode(map.id, pointsMode ? 'points' : 'view');
    }
    if (!pointsMode) {
      hoverPointIndex = -1;
      exitMoveMode();
      closePointSheet();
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

    // The demo has no stored map, so the colour stays in memory for the route.
    if (demo) {
      overlayColor = next;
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
    if (event.key !== 'Escape') return;
    if (moveMode) {
      cancelMove();
    } else if (menuOpen) {
      closeMenu();
    }
  }

  function runMenuAction(action) {
    menuOpen = false;
    action();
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

  /** The stored set with one point's ground position replaced. */
  function pointsWithGroundPosition(point, { lon, lat, accuracy }) {
    return referencePoints.map((candidate) =>
      candidate.id === point.id ? { ...candidate, lon, lat, accuracy } : candidate,
    );
  }

  /** The stored set with one point's image position replaced. */
  function pointsWithImagePosition(point, { u, v }) {
    return referencePoints.map((candidate) =>
      candidate.id === point.id ? { ...candidate, u, v } : candidate,
    );
  }

  /**
   * Add a point with the given ground position. Throws a user-facing message
   * when the fitter rejects the candidate set or the write fails.
   * @returns {Promise<{ id: number|string|null }>} the stored id, or null in the demo
   */
  async function addPointAt(point, { lon, lat, accuracy }) {
    const candidate = [...referencePoints, { u: point.u, v: point.v, lon, lat }];
    const transformError = transformErrorFor(candidate);
    if (transformError) throw new Error(`Cannot add this point: ${transformError}`);

    if (demo) {
      if (!demoPlaced) {
        applyDemoFit(lat, lon, accuracy);
      } else {
        referencePoints = [
          ...referencePoints,
          { id: `demo-added-${++demoPointSeq}`, u: point.u, v: point.v, lon, lat, accuracy },
        ];
        updateGeoTransform();
        scheduleRender();
      }
      return { id: null };
    }

    try {
      const { addReferencePoint } = await import('./lib/db.js');
      const id = await addReferencePoint({
        mapId: parseInt(mapId),
        u: point.u,
        v: point.v,
        lon,
        lat,
        accuracy,
      });
      await loadMapData();
      scheduleRender();
      return { id };
    } catch (error) {
      console.error('Error saving reference point:', error);
      throw new Error('Failed to save reference point.');
    }
  }

  /**
   * Persist a change to the point being edited and report it with an Undo
   * action. The demo keeps the change in memory only. Throws a user-facing
   * message when the write fails.
   */
  async function commitPointEdit(point, changes, message) {
    const previous = {};
    for (const key of Object.keys(changes)) previous[key] = point[key];

    if (demo) {
      referencePoints = referencePoints.map((candidate) =>
        candidate.id === point.id ? { ...candidate, ...changes } : candidate,
      );
      updateGeoTransform();
      scheduleRender();
    } else {
      try {
        const { updateReferencePoint } = await import('./lib/db.js');
        await updateReferencePoint(point.id, changes);
        await loadMapData();
        scheduleRender();
      } catch (error) {
        console.error('Error updating point:', error);
        throw new Error('Failed to save reference point.');
      }
    }

    showToast(message, {
      actionLabel: 'Undo',
      onAction: () => undoPointEdit(point.id, previous),
    });
  }

  async function undoPointEdit(id, previous) {
    hideToast();

    if (demo) {
      referencePoints = referencePoints.map((point) =>
        point.id === id ? { ...point, ...previous } : point,
      );
      updateGeoTransform();
      scheduleRender();
      return;
    }

    try {
      const { updateReferencePoint } = await import('./lib/db.js');
      await updateReferencePoint(id, previous);
      await loadMapData();
      scheduleRender();
    } catch (error) {
      console.error('Error undoing point edit:', error);
      alert('Failed to undo');
    }
  }

  async function deleteActivePoint() {
    if (!activePoint || activePoint.mode !== 'edit') return;
    const { index } = activePoint;
    const found = referencePoints.find((point) => point.id === activePoint.id);
    if (!found) return;
    // A plain snapshot, not the reactive proxy: IndexedDB's structured clone
    // rejects a proxy, so Undo would fail to write the record back.
    const removed = { ...found };

    closePointSheet();

    if (demo) {
      referencePoints = referencePoints.filter((point) => point.id !== removed.id);
      updateGeoTransform();
      scheduleRender();
    } else {
      try {
        const { deleteReferencePoint } = await import('./lib/db.js');
        await deleteReferencePoint(removed.id);
        await loadMapData();
        scheduleRender();
      } catch (error) {
        console.error('Error deleting point:', error);
        alert('Failed to delete point');
        return;
      }
    }

    showToast(`Point ${index + 1} deleted`, {
      actionLabel: 'Undo',
      onAction: () => restoreDeletedPoint(removed, index),
    });
  }

  async function restoreDeletedPoint(point, index) {
    hideToast();

    if (demo) {
      referencePoints = [
        ...referencePoints.slice(0, index),
        point,
        ...referencePoints.slice(index),
      ];
      updateGeoTransform();
      scheduleRender();
      return;
    }

    try {
      const { restoreReferencePoint } = await import('./lib/db.js');
      await restoreReferencePoint(point);
      await loadMapData();
      scheduleRender();
    } catch (error) {
      console.error('Error restoring point:', error);
      alert('Failed to undo');
    }
  }

  function toggleDebug() {
    showingDebug = !showingDebug;
  }

  /**
   * Hand the debug screen's own numbers to the feedback page, then go. The log
   * carries the coordinates too: the page shows it in full and drops it in one
   * click, so what to send is the reader's call.
   */
  async function reportBug() {
    const fixUV = userPosition && geoTransform
      ? geoToUV(userPosition.longitude, userPosition.latitude, geoTransform)
      : null;
    // The georeference wraps the model; `extentTransform` is the matrix itself.
    const m = geoTransform?.extentTransform?.m;

    const url = await writeFeedbackAttachment({
      version: __APP_VERSION__,
      demo,
      standalone: isStandalone(),
      position: userPosition,
      positionUV: fixUV,
      transformType: geoTransform?.type ?? null,
      nearCollinear: geoTransformNearCollinear,
      folded: geoTransformFolded,
      groundMarginSigma: geoTransform?.layout?.groundMarginSigma ?? null,
      matrix: m ? [m[0], m[1], m[2], m[3], m[4], m[5]] : null,
      originLat: geoTransform?.extentTransform?.lat0 ?? null,
      originLon: geoTransform?.extentTransform?.lon0 ?? null,
      referencePoints,
      imageWidth,
      imageHeight,
      canvasWidth,
      canvasHeight,
      scale: transform.scale,
      translateX: transform.translateX,
      translateY: transform.translateY,
      rotationDeg: (transform.rotation * 180) / Math.PI,
    });

    window.location.href = url;
  }

  function toggleGrid() {
    showingGrid = !showingGrid;
    scheduleRender();
  }

  function resetCoordinateSelection() {
    manualInput = '';
  }

  async function openPointSheet() {
    if (!activePoint) return;
    hideToast();
    pointSheetError = '';
    manualInput = '';
    pointSheetOpen = true;
    scheduleRender();

    // The sheet covers the bottom of the map; if the point is under it, shift
    // the map up so its flag stays visible.
    await tick();
    nudgeMapForSheet();
  }

  function nudgeMapForSheet() {
    if (!activePoint || !imageWidth || !imageHeight) return;
    const sheet = document.querySelector('.point-sheet');
    if (!sheet) return;

    const divisor = imageDivisor(imageWidth, imageHeight);
    const screen = imageToScreen(
      activePoint.u * divisor,
      activePoint.v * divisor,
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

  function closePointSheet() {
    pointSheetOpen = false;
    activePoint = null;
    pointSheetError = '';
    coordinateError = '';
    scheduleRender();
  }

  function hideCoordinateSelection() {
    showingCoordinateSelection = false;
    pointSheetOpen = false;
    coordinateMethod = null;
    activePoint = null;
    pointSheetError = '';
    coordinateError = '';
    resetCoordinateSelection();
    scheduleRender();
  }

  function backToPointSheet() {
    showingCoordinateSelection = false;
    coordinateMethod = null;
    coordinateError = '';
    resetCoordinateSelection();
    openPointSheet();
  }

  function selectCoordinateMethod(method) {
    pointSheetOpen = false;
    coordinateMethod = method;
    coordinateError = '';
    manualInput = '';

    // Capture the fix once, when the form opens: a live hint would jitter,
    // and manual entry is often for a point away from the current fix. When
    // editing, the form starts from the point's own coordinates instead.
    const editing = activePoint?.mode === 'edit';
    manualExamples = formatCoordinateExamples(
      editing ? activePoint.lat : userPosition?.latitude,
      editing ? activePoint.lon : userPosition?.longitude,
    );
    if (editing) manualInput = formatCoordinatePair(activePoint.lat, activePoint.lon);

    showingCoordinateSelection = true;
    scheduleRender();
  }

  /**
   * Open the grounding panel for the active point. The draft starts with the
   * image half from the photo and, when editing, the point's existing ground
   * half. A new point's ground half stays empty: a value copied from the
   * current fit would agree with it by construction and could not correct it.
   */
  function openGrounding() {
    if (!activePoint) return;

    hideToast();
    pointSheetOpen = false;
    pointSheetError = '';
    groundingSaveError = '';
    groundingStatus = '';
    groundingBatch = false;
    groundingSaving = false;

    const editing = activePoint.mode === 'edit';
    groundDraft = {
      u: activePoint.u,
      v: activePoint.v,
      lat: editing ? activePoint.lat : null,
      lon: editing ? activePoint.lon : null,
    };
    groundingOpen = true;
    fitImageToGroundingView();
    scheduleRender();
  }

  function closeGrounding() {
    groundingOpen = false;
    groundingBatch = false;
    groundDraft = null;
    groundingStatus = '';
    groundingSaveError = '';
    groundingSaving = false;
    // Saving commits the point, so the edit/add state must not outlive the
    // panel: a leftover activePoint would draw its dashed flag forever.
    activePoint = null;
    pointSheetOpen = false;
    fitImageToCanvas();
    scheduleRender();
  }

  function backFromGrounding() {
    const point = activePoint;
    closeGrounding();
    if (point) {
      activePoint = point;
      openPointSheet();
    }
  }

  /**
   * A photo tap sets the image half of the draft, in the photo's own frame.
   * In batch mode (after Save and next) the first tap starts the next point.
   */
  function handleGroundingPhotoTap(screenX, screenY) {
    const imageCoords = screenToImage(screenX, screenY, transform, imageWidth, imageHeight);
    if (!imageCoords) return;

    const { u, v } = pixelsToUV(imageCoords.x, imageCoords.y);
    groundingSaveError = '';

    if (!activePoint) {
      activePoint = {
        mode: 'add',
        index: referencePoints.length,
        u,
        v,
        lon: null,
        lat: null,
        accuracy: null,
      };
      groundDraft = { u, v, lat: null, lon: null };
      groundingBatch = false;
      groundingStatus = '';
      scheduleRender();
      return;
    }

    activePoint = { ...activePoint, u, v };
    groundDraft = { ...groundDraft, u, v };
    groundingStatus = '';
    scheduleRender();
  }

  /** The map tap is the independent ground observation. */
  function pickGroundingGround({ lat, lon }) {
    if (!groundDraft) {
      groundingStatus = 'Tap the point on the photo first.';
      return;
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

    groundDraft = { ...groundDraft, lat, lon };
    groundingSaveError = '';
    groundingStatus = '';
    scheduleRender();
  }

  function useFixForGrounding() {
    if (!groundDraft || !userPosition) return;

    groundDraft = {
      ...groundDraft,
      lat: userPosition.latitude,
      lon: userPosition.longitude,
    };
    groundingSaveError = '';
    groundingStatus = '';
    scheduleRender();
  }

  /**
   * Save the draft's two independent observations. Save and next keeps the
   * panel open and waits for the next photo tap, so a desktop user can work
   * through a map without closing and reopening it for every point.
   */
  async function saveGrounding({ next = false } = {}) {
    if (!activePoint || !groundDraft) return;
    if (!Number.isFinite(groundDraft.lat) || !Number.isFinite(groundDraft.lon)) return;

    const point = activePoint;
    const draft = { ...groundDraft };
    const previousCount = referencePoints.length;

    // The add helper validates its candidate; an edit is validated here, but a
    // set that is already invalid is in recovery, so an edit may repair it.
    if (point.mode === 'edit' && !geoTransformError) {
      const candidate = draftCandidatePoints(referencePoints, point, draft);
      const transformError = transformErrorFor(candidate);
      if (transformError) {
        groundingSaveError = `Cannot save this point: ${transformError}`;
        return;
      }
    }

    groundingSaveError = '';
    groundingSaving = true;

    try {
      if (point.mode === 'add') {
        const { id } = await addPointAt(
          { u: draft.u, v: draft.v },
          { lon: draft.lon, lat: draft.lat, accuracy: null },
        );

        if (next) {
          activePoint = null;
          groundDraft = null;
          groundingBatch = true;
          groundingSaving = false;
          groundingStatus = `Point ${previousCount + 1} added. Tap the next point on the photo.`;
          scheduleRender();
          announceAddedPoint(id, previousCount, null);
          return;
        }

        closeGrounding();
        announceAddedPoint(id, previousCount, null);
        return;
      }

      await commitPointEdit(
        point,
        { u: draft.u, v: draft.v, lon: draft.lon, lat: draft.lat, accuracy: null },
        `Point ${point.index + 1} updated`,
      );
      closeGrounding();
    } catch (error) {
      groundingSaveError = error.message;
      groundingSaving = false;
    }
  }

  /**
   * Use the live fix for the point being added or edited: adding appends the
   * point at the tapped image position, editing replaces its ground position.
   */
  async function applyCurrentFix() {
    if (!activePoint || !userPosition) return;

    // Capture the fix at the moment of the tap; the watch may deliver another
    // one while the save is in flight.
    const lon = userPosition.longitude;
    const lat = userPosition.latitude;
    const accuracy = userPosition.accuracy;
    const point = activePoint;
    const previousCount = referencePoints.length;

    if (point.mode === 'add') {
      try {
        const { id } = await addPointAt(point, { lon, lat, accuracy });
        closePointSheet();
        announceAddedPoint(id, previousCount, accuracy);
      } catch (error) {
        pointSheetError = error.message;
      }
      return;
    }

    const candidate = pointsWithGroundPosition(point, { lon, lat, accuracy });
    const transformError = transformErrorFor(candidate);
    if (transformError) {
      pointSheetError = `Cannot save this point: ${transformError}`;
      return;
    }

    pointSheetError = '';
    try {
      await commitPointEdit(point, { lon, lat, accuracy }, `Point ${point.index + 1} updated`);
      closePointSheet();
    } catch (error) {
      pointSheetError = error.message;
    }
  }

  /** The add confirmation, worded for the point count it leaves behind. */
  function announceAddedPoint(id, previousCount, accuracy) {
    if (id == null) return;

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

  /**
   * Edit the image position by tapping: the sheet closes, the ghost follows
   * each tap, and Done commits the staged u/v with an Undo toast.
   */
  function moveOnImage() {
    if (!activePoint || activePoint.mode !== 'edit') return;
    hideToast();
    pointSheetOpen = false;
    pointSheetError = '';
    moveError = '';
    moveDraft = { u: activePoint.u, v: activePoint.v };
    moveMode = true;
    hoverPointIndex = -1;
    scheduleRender();
  }

  function placeMovingPoint(screenX, screenY) {
    const imageCoords = screenToImage(screenX, screenY, transform, imageWidth, imageHeight);
    if (!imageCoords) {
      moveError = 'Tap on the map image.';
      scheduleRender();
      return;
    }

    // A tap is pixel-resolution, so round to the pixel grid. Dropping a flag
    // onto another then lands exactly on its coordinates, which the fitter's
    // distinctness check can catch instead of fitting a near-zero baseline.
    const divisor = imageDivisor(imageWidth, imageHeight);
    const u = Math.round(imageCoords.x) / divisor;
    const v = Math.round(imageCoords.y) / divisor;
    moveDraft = { u, v };
    moveError = '';
    scheduleRender();
  }

  function exitMoveMode() {
    moveMode = false;
    moveDraft = null;
    moveError = '';
    scheduleRender();
  }

  /** Cancel keeps the draft, so the edit sheet reopens where it left off. */
  function cancelMove() {
    if (!moveMode) return;
    exitMoveMode();
    openPointSheet();
  }

  async function commitMove() {
    if (!moveMode || !moveDraft || !activePoint) return;
    const point = activePoint;
    const { u, v } = moveDraft;

    // A set that is already invalid is in recovery: moving a flag cannot make
    // it worse, and blocking here would leave that state unfixable.
    if (!geoTransformError) {
      const transformError = transformErrorFor(pointsWithImagePosition(point, { u, v }));
      if (transformError) {
        moveError = `Cannot move this point: ${transformError}`;
        return;
      }
    }

    moveError = '';
    try {
      await commitPointEdit(point, { u, v }, `Point ${point.index + 1} moved`);
      exitMoveMode();
      closePointSheet();
    } catch (error) {
      moveError = error.message;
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

  async function saveReferencePoint() {
    if (!activePoint) return;

    const parsed = parseCoordinatePair(manualInput);
    if (!parsed.ok) return;

    // Capture the coordinates shown when Save was tapped: the GPS watch may
    // deliver another fix while the save is in flight.
    const { lat, lon } = parsed;
    const accuracy = null;
    const point = activePoint;
    const previousCount = referencePoints.length;

    if (point.mode === 'add') {
      try {
        const { id } = await addPointAt(point, { lon, lat, accuracy });
        hideCoordinateSelection();
        announceAddedPoint(id, previousCount, accuracy);
      } catch (error) {
        coordinateError = error.message;
      }
      return;
    }

    // Refuse a change that would leave the map without a valid georeference,
    // rather than persisting a set that renders the map unusable.
    const candidate = pointsWithGroundPosition(point, { lon, lat, accuracy });
    const transformError = transformErrorFor(candidate);
    if (transformError) {
      coordinateError = `Cannot save this point: ${transformError}`;
      return;
    }

    coordinateError = '';
    try {
      await commitPointEdit(point, { lon, lat, accuracy }, `Point ${point.index + 1} updated`);
      hideCoordinateSelection();
    } catch (error) {
      coordinateError = error.message;
    }
  }

  let canSavePoint = $derived(Boolean(activePoint && manualParse.ok));
  let canSaveGrounding = $derived(
    Boolean(groundDraft && Number.isFinite(groundDraft.lat) && Number.isFinite(groundDraft.lon)),
  );
  // The current fit's prediction, shown low-emphasis on the map. Never an input.
  let groundingPendingGround = $derived.by(() => {
    if (!groundingOpen || !geoTransform || !groundDraft) return null;
    if (activePoint?.mode === 'edit') return null;
    return predictedGround(geoTransform, groundDraft.u, groundDraft.v);
  });
  // Advisory live validation of the candidate set; Save still reports the
  // fitter's own message if the user tries an invalid combination.
  let groundingValidationError = $derived.by(() => {
    if (!groundingOpen || !activePoint || !groundDraft || geoTransformError) return '';
    if (!Number.isFinite(groundDraft.lat) || !Number.isFinite(groundDraft.lon)) return '';
    return transformErrorFor(draftCandidatePoints(referencePoints, activePoint, groundDraft)) ?? '';
  });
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
    if (!demo || !demoPointsVisible || demoPlaced || pointSheetOpen || showingCoordinateSelection || groundingOpen || !imageWidth || !imageHeight) return null;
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

  {#if demo && !groundingOpen}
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
            Muaps is made for mobile GPS. On a computer, your location is approximate and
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
            <button class="demo-btn demo-btn-primary" onclick={() => (demoStep = 'modes')}>
              Next
            </button>
          </div>
        {:else if demoStep === 'modes'}
          <p class="demo-title">Points mode and view mode</p>
          <p class="demo-text">
            The flag button in the top-left switches between the two. In points mode a
            tap adds or edits a reference point. In view mode the map is only panned and
            zoomed, so a tap cannot change it by accident.
          </p>
          <p class="demo-text">
            You are in {pointsMode ? 'points mode' : 'view mode'}. Try the flag button.
          </p>
          <div class="demo-actions">
            <button class="demo-btn demo-btn-primary" onclick={() => (demoStep = 'done')}>
              Next
            </button>
          </div>
        {:else if demoStep === 'done'}
          <p class="demo-title">That's all you need</p>
          <p class="demo-text">
            If the position looks off, you can add another point or fix a previous one.
            {#if pointsMode}
              Tap the map to add a point, or tap a flag to edit it.
            {:else}
              Switch back to points mode with the flag button to do that.
            {/if}
          </p>
          <p class="demo-text">
            On a real map, <strong>Use online map</strong> opens the photo and OpenStreetMap
            side by side, so you can place a point against the real world. You can try it on
            this drawing too, though it is not a real place.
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
            Muaps is made for mobile GPS. On a computer, your location is approximate and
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
      class="points-mode-btn {pointsMode ? 'active' : ''} {demo && demoStep === 'modes' ? 'demo-attention' : ''}"
      onclick={togglePointsMode}
      aria-label={referencePoints.length > 0
        ? `Reference points (${referencePoints.length})`
        : 'Reference points'}
      aria-pressed={pointsMode}
      disabled={demo && !demoPlaced}
      title={demo
        ? demoPlaced
          ? pointsMode
            ? 'Switch to view mode'
            : 'Switch to points mode'
          : 'Reference points (demo)'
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
        {/if}

        <button class="menu-item" onclick={() => runMenuAction(startColorChange)}>
          <Icon name="palette" size={16} />
          <span>Color</span>
          <span class="menu-swatch" style="background: {overlayColor}" aria-hidden="true"></span>
        </button>

        <button
          class="menu-item {showingGrid ? 'active' : ''}"
          onclick={() => runMenuAction(toggleGrid)}
        >
          <Icon name="grid" size={16} />
          <span>Grid</span>
        </button>

        <button class="menu-item" onclick={() => runMenuAction(reportBug)}>
          <Icon name="bug" size={16} />
          <span>Report a bug</span>
        </button>

        {#if !demo}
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

  {#if !groundingOpen}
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
  {/if}

  {#if !demo && pointsMode && !moveMode && !groundingOpen}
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

  {:else if !demo && !pointsMode && !groundingOpen}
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

  {#if pointSheetOpen && activePoint}
    <PointSheet
      mode={activePoint.mode}
      point={activePoint}
      position={userPosition}
      gpsState={gpsState}
      error={userPositionError}
      pointNumber={activePoint.index + 1}
      showMethods={!demo || demoPlaced}
      actionError={pointSheetError}
      onhere={applyCurrentFix}
      onmove={moveOnImage}
      onmap={openGrounding}
      onmanual={() => selectCoordinateMethod('manual')}
      ondelete={deleteActivePoint}
      onretry={startUserPositionWatch}
      onclose={closePointSheet}
    />
  {/if}

  {#if groundingOpen}
    <GroundingPanel
      activePoint={activePoint}
      referencePoints={referencePoints}
      draft={groundDraft}
      pendingGround={groundingPendingGround}
      geoTransform={geoTransform}
      imageWidth={imageWidth}
      imageHeight={imageHeight}
      userPosition={userPosition}
      overlayColor={overlayColor}
      layout={groundingLayout()}
      batch={groundingBatch}
      status={groundingStatus}
      error={groundingSaveError || groundingValidationError}
      canSave={canSaveGrounding}
      saving={groundingSaving}
      onpick={pickGroundingGround}
      onlocate={useFixForGrounding}
      onsave={() => saveGrounding({ next: false })}
      onsavenext={() => saveGrounding({ next: true })}
      onback={backFromGrounding}
    />
  {/if}

  {#if moveMode && activePoint}
    <PointMoveBar
      pointNumber={activePoint.index + 1}
      error={moveError}
      canCommit={moveChanged}
      oncancel={cancelMove}
      oncommit={commitMove}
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
        <h2><Icon name="map-pin" size={20} className="icon-inline" /> {activePoint?.mode === 'edit' ? 'Edit Reference Point' : 'Add Reference Point'}</h2>

        <div class="point-edit-info">
          <div class="info-row">
            <strong>Image coordinates:</strong>
            <span>({activePoint.u.toFixed(3)}, {activePoint.v.toFixed(3)})</span>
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
        {/if}

        {#if coordinateError}
          <p class="coordinate-error" role="alert">{coordinateError}</p>
        {/if}

        <div class="button-group">
          <button class="btn btn-secondary" onclick={backToPointSheet}>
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
