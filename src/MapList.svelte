<script>
  import { onMount } from 'svelte';
  import { getAllMaps, getAllReferencePoints, addMap, importMap, deleteMap, renameMap } from './lib/db.js';
  import { createPositionWatch } from './lib/geolocation.js';
  import { isPdfFile, loadPdf, renderPdfPageToBlob, PdfReaderUnavailableError } from './lib/pdf.js';
  import { isMuapsFile, readMapArchive, NotMuapsError, ARCHIVE_MIME } from './lib/mapArchive.js';
  import { buildLibraryArchive, readLibraryArchive } from './lib/libraryArchive.js';
  import { shareOrDownload } from './lib/saveFile.js';
  import { consumeLaunchedFiles } from './lib/fileLaunch.js';
  import { consumeSharedFiles, clearShareTargetParam } from './lib/shareTarget.js';
  import { deriveMapName } from './lib/mapName.js';
  import { isStandalone } from './lib/install.js';
  import { attachFeedbackLog, formatLibraryLog } from './lib/feedback.js';
  import InstallPrompt from './components/InstallPrompt.svelte';
  import PdfPagePicker from './components/PdfPagePicker.svelte';
  import MapNameDialog from './components/MapNameDialog.svelte';
  import GuideOverlay from './components/GuideOverlay.svelte';
  import {
    DEFAULT_DIRECTION,
    DEFAULT_SORT,
    SORT_OPTIONS,
    availableSortKeys,
    buildMapSummaries,
    classifyMaps,
    mapCenterDistanceMeters,
    positionDistanceMeters,
    sortSummaries,
  } from './lib/mapMatch.js';
  import AppMark from './lib/AppMark.svelte';
  import AppFooter from './lib/AppFooter.svelte';
  import Icon from './lib/Icon.svelte';
  import ThemeToggle from './lib/ThemeToggle.svelte';
  import './styles/MapList.css';

  // A fix this close to the last classified one is not worth a recompute.
  const MOVEMENT_THRESHOLD_M = 5;

  // Distance is shown as "from map centre" so it is never confused with the
  // badge on a map that actually contains the user.
  const DISTANCE_FROM_CENTRE = 'from map centre';

  // Storage failures are user-actionable (free space, private browsing), so
  // distinguish them from a generic import failure.
  function isQuotaExceededError(error) {
    return (
      error?.name === 'QuotaExceededError' ||
      error?.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      error?.code === 22
    );
  }

  function isStorageUnavailableError(error) {
    return error?.name === 'SecurityError' || error?.name === 'InvalidStateError';
  }

  // Ask the browser not to evict offline maps. Safari has no `persist()`, and
  // the call is advisory everywhere, so a failure is ignored.
  function requestPersistentStorage() {
    try {
      navigator.storage?.persist?.()?.catch?.(() => {});
    } catch {
      /* storage API unavailable */
    }
  }

  let summaries = $state([]);
  let loading = $state(true);

  let { addMapIntent = false } = $props();
  // A `#add-muap` link is what a sender's share text carries, so a recipient lands
  // already asking for the file instead of hunting for the button. The prompt is
  // dismissed by importing something or by asking for the ordinary list.
  let addMapDismissed = $state(false);
  // While the prompt is up, the empty state's own "add a map" hint would be a
  // second, competing way to do the same thing.
  const addMapPromptVisible = $derived(addMapIntent && !addMapDismissed);

  function dismissAddMapPrompt() {
    addMapDismissed = true;
    // Drop the route with it, so a reload does not ask again; replaceState keeps
    // the list from being asked to re-render a view it is already showing. Only
    // the prompt's own route is cleared: an import has already moved on to the
    // new map by the time this runs.
    if (window.location.hash !== '#add-muap') return;
    history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  }

  // Pending PDF page choice. While non-null, a modal asks which page to import;
  // `resolve` settles the promise that processFile is awaiting.
  let pdfPicker = $state(null);

  // Pending name prompt (import naming or rename). While non-null, a modal asks
  // for a name; `resolve` settles the promise the caller is awaiting.
  let namePrompt = $state(null);

  let fileInput = $state(null);
  let mapFileInput = $state(null);
  let helpOpen = $state(false);

  // A library export or import runs over several maps, so the landing page
  // shows what it is working on instead of freezing without a word.
  let libraryProgress = $state(null);
  let exportingLibrary = $state(false);

  let userPosition = $state(null);
  let locationError = $state(null);
  // The fix the current classification was built from; plain state, not $state,
  // because it only gates recomputation and never needs to render.
  let lastClassifiedPosition = null;
  // The landing page only needs a fix to classify maps it can show. A brand-new
  // visitor has none, so asking for location before their first map would be a
  // permission prompt with nothing behind it.
  let positionWatch = null;

  // Each section holds its own sort key and direction. Defaults come from
  // mapMatch so the initial order matches classifyMaps' own default ordering.
  let sortState = $state(initialSortState());

  // Release id, injected from package.json by vite.config.js (see Versioning
  // in README.md).
  const APP_VERSION = __APP_VERSION__;

  onMount(loadMaps);

  // Import every selected file in order, and open the result when it is a single
  // map: a new map has no reference points yet, so the next step is placing
  // them. Several maps at once (a library archive or a multi-file selection)
  // stay on the list, where the new cards are the thing to look at.
  async function importFiles(files) {
    const imported = [];
    for (const file of files) imported.push(...(await processFile(file)));

    if (imported.length === 1) openMap(imported[0]);
    else await loadMaps();
    return imported;
  }

  async function importSharedFiles() {
    const { status, files } = await consumeSharedFiles();
    try {
      if (files.length > 0) {
        await importFiles(files);
      } else if (status === 'empty') {
        alert('No map file was shared. Share a .muap file, an image, or a PDF.');
      } else if (status === 'error' || status === '1') {
        alert('Could not read the shared file.');
      }
    } finally {
      if (status) clearShareTargetParam();
    }
  }

  // An installed Muaps can receive files two ways: desktop Chromium opens a
  // `.muap` through File Handling, and Android hands one over through a share
  // target. Both deliver files here; the file input is the fallback elsewhere.
  onMount(() => {
    consumeLaunchedFiles(importFiles);
    importSharedFiles().catch((error) => {
      console.error('Error consuming shared files:', error);
    });
  });

  function startPositionWatch() {
    if (positionWatch) return;
    locationError = null;
    positionWatch = createPositionWatch({
      onChange: (position) => {
        locationError = null;
        // While the page is hidden, leave the classification alone; the next
        // visible fix is compared against the pre-hide position.
        if (document.visibilityState === 'hidden') return;
        if (
          !lastClassifiedPosition ||
          positionDistanceMeters(position, lastClassifiedPosition) >= MOVEMENT_THRESHOLD_M
        ) {
          lastClassifiedPosition = position;
          userPosition = position;
        }
      },
      onError: (error) => {
        // A denied permission will not resolve on its own, so stop the spinner
        // rather than suggesting a fix is still on its way. Timeouts and
        // transient failures keep waiting: the watch may still deliver.
        if (error.code === 1) locationError = 'denied';
      },
    });
  }

  function stopPositionWatch() {
    positionWatch?.stop();
    positionWatch = null;
    lastClassifiedPosition = null;
    userPosition = null;
    locationError = null;
  }

  onMount(() => stopPositionWatch);

  const classified = $derived(classifyMaps(summaries, userPosition));
  const nearMaps = $derived(sortSection(classified.near, sortState.near, userPosition));
  const incompleteMaps = $derived(sortSection(classified.incomplete, sortState.incomplete, userPosition));
  const otherMaps = $derived(sortSection(classified.other, sortState.other, userPosition));

  // The sort keys that work for every map in a section: a section of
  // ungeoreferenced maps cannot sort by size or distance, so those options are
  // disabled rather than silently ordering by something else.
  const sortKeysFor = $derived({
    near: sectionSortKeys(classified.near),
    incomplete: sectionSortKeys(classified.incomplete),
    other: sectionSortKeys(classified.other),
  });

  function initialSortState() {
    return {
      near: { key: DEFAULT_SORT.near, direction: DEFAULT_DIRECTION[DEFAULT_SORT.near] },
      incomplete: { key: DEFAULT_SORT.incomplete, direction: DEFAULT_DIRECTION[DEFAULT_SORT.incomplete] },
      other: { key: DEFAULT_SORT.other, direction: DEFAULT_DIRECTION[DEFAULT_SORT.other] },
    };
  }

  // Intersection of the per-map sort keys that are meaningful for a section.
  function sectionSortKeys(list) {
    const available = list.map(availableSortKeys);
    return new Set(SORT_OPTIONS.map((o) => o.value).filter(
      (value) => available.every((keys) => keys.has(value)),
    ));
  }

  function sortSection(list, { key, direction }, position) {
    const copy = [...list];
    sortSummaries(copy, key, { hasFix: Boolean(position), userPosition: position, direction });
    return copy;
  }

  function toggleDirection(section) {
    const current = sortState[section];
    sortState[section] = {
      ...current,
      direction: current.direction === 'asc' ? 'desc' : 'asc',
    };
  }

  // Picking a new key resets the direction to that key's natural default, so
  // e.g. choosing "Name" starts A→Z rather than inheriting the previous key's
  // descending order.
  function changeSort(section, key) {
    sortState[section] = { key, direction: DEFAULT_DIRECTION[key] ?? 'asc' };
  }

  function distanceMeters(summary) {
    if (!userPosition || !summary.boundsGeo) return null;
    const meters = mapCenterDistanceMeters(
      summary.boundsGeo,
      userPosition.longitude,
      userPosition.latitude,
    );
    return Number.isFinite(meters) ? meters : null;
  }

  // Shown on every georeferenced card, with no "On this map" wording: the
  // number is always the distance to the map's centre, so a map the user is
  // standing on still reads a small distance rather than a containment claim.
  function formatDistance(summary) {
    const meters = distanceMeters(summary);
    if (meters === null) return '';
    const distance = meters < 1000
      ? `${Math.round(meters)} m`
      : `${(meters / 1000).toFixed(1)} km`;
    return `${distance} ${DISTANCE_FROM_CENTRE}`;
  }

  async function loadMaps() {
    loading = true;
    try {
      const [maps, points] = await Promise.all([getAllMaps(), getAllReferencePoints()]);
      // Sort by timestamp descending (newest first) as the base order; the
      // per-section sort controls reorder on top of it.
      maps.sort((a, b) => b.timestamp - a.timestamp);

      const pointsByMap = new Map();
      for (const point of points) {
        if (!pointsByMap.has(point.mapId)) pointsByMap.set(point.mapId, []);
        pointsByMap.get(point.mapId).push(point);
      }

      summaries = buildMapSummaries(maps, pointsByMap);

      // An empty library has nothing to classify, so a first visit never asks
      // for location; the request waits until a map exists, or until the
      // viewer or the demo needs a fix. Deleting the last map also stops the
      // watch instead of leaving it running unseen.
      if (summaries.length > 0) startPositionWatch();
      else stopPositionWatch();
    } catch (error) {
      console.error('Error loading maps:', error);
      if (isStorageUnavailableError(error)) {
        alert('Local storage is unavailable. Private browsing or blocked site data may prevent maps from loading.');
      } else {
        alert('Failed to load maps');
      }
    } finally {
      loading = false;
    }
  }

  async function readStorage() {
    try {
      const estimate = await navigator.storage?.estimate?.();
      if (!estimate) return null;
      const persisted = await navigator.storage?.persisted?.();
      return { usage: estimate.usage, quota: estimate.quota, persisted };
    } catch {
      return null;
    }
  }

  /**
   * Hand the list's own view of the library to the feedback page, then go.
   *
   * No map is open here, so there is no transform to report: the log is the
   * library and the storage it lives in. The fix is in it because "Maps here"
   * is the section that goes wrong, and a report without a fix cannot say
   * whether the section was empty or the map was in the wrong one.
   */
  async function reportBug() {
    const lists = classified;
    const route = await attachFeedbackLog(
      {
        version: APP_VERSION,
        standalone: isStandalone(),
        position: userPosition,
        maps: summaries.map((map) => ({
          name: map.name,
          pointCount: map.pointCount,
          imageWidth: map.imageWidth,
          imageHeight: map.imageHeight,
          areaMeters: map.sizeMeters,
          changedAt: map.lastModified,
        })),
        lists: {
          near: lists.near.length,
          incomplete: lists.incomplete.length,
          other: lists.other.length,
        },
        storage: await readStorage(),
      },
      { label: 'library log', format: formatLibraryLog },
    );
    window.location.hash = route;
  }

  async function handleFileSelect(event) {
    const files = event.target.files;
    if (!files || files.length === 0) return;

    const imported = await importFiles(files);
    // An import that failed has already told the user why; leave the prompt up
    // so the retry is still one tap away.
    if (addMapIntent && imported.length > 0) dismissAddMapPrompt();
    event.target.value = ''; // Reset input
  }

  // A PDF is rasterised to a PNG up front and a `.muap` archive is unpacked, so
  // from here on the flow is the same as an image upload: produce a blob and a
  // name, then store it. Returns the ids of the maps it created, so a failed
  // file contributes nothing.
  async function processFile(file) {
    try {
      if (await isMuapsFile(file)) {
        // A library container is a `.muap` too; it is detected by its manifest
        // and falls back to the single-map reader when it is not one.
        const libraryIds = await importLibrary(file);
        if (libraryIds !== null) return libraryIds;
        return [await importArchive(file)];
      }

      const source = isPdfFile(file) ? await rasterisePdf(file) : { blob: file, name: file.name };
      if (!source) return []; // page choice was cancelled

      const { thumbnail, width, height } = await createThumbnail(source.blob);

      // Offer the derived name rather than forcing the raw filename on the
      // user. Import is the only action: confirming without editing keeps the
      // derived name, and a multi-file import costs one confirmation per file.
      const suggested = deriveMapName(source.name, { fallbackDate: file.lastModified });
      const chosen = await askForName({
        title: 'Name this map',
        subtitle: `Imported from ${file.name}`,
        initialName: suggested,
        confirmLabel: 'Import',
        cancelLabel: null,
      });

      const mapId = await addMap({
        name: chosen ?? suggested,
        imageBlob: source.blob,
        thumbnail,
        imageWidth: width,
        imageHeight: height,
      });
      requestPersistentStorage();
      return [mapId];
    } catch (error) {
      console.error('Error processing file:', error);
      // A file that is not a Muaps archive at all (e.g. an ordinary `.zip`) gets
      // a specific message; a genuine bug in the import path stays generic.
      if (error instanceof NotMuapsError) {
        alert(`${file.name} is not a Muaps map file. Choose a map image, a PDF, or a .muap file.`);
      } else if (error instanceof PdfReaderUnavailableError) {
        alert(
          "Muaps couldn't load the PDF reader. It is downloaded in the background after install, so this needs a connection once - reconnect, open Muaps again, and the retry runs by itself. Or add a screenshot of the page instead.",
        );
      } else if (isQuotaExceededError(error)) {
        alert('Not enough storage to add this map. Delete a map you no longer need and try again.');
      } else {
        alert(`Failed to process ${file.name}`);
      }
      return [];
    }
  }

  // A shared map arrives as a `.muap` archive. The thumbnail is regenerated
  // locally rather than trusted from the archive, and the map plus its points
  // are stored in one transaction so a failure leaves nothing half-imported.
  async function importArchive(file) {
    const parsed = await readMapArchive(file);
    const mapId = await storeArchive(parsed);
    if (parsed.warnings.length > 0) alert(parsed.warnings.join('\n\n'));
    return mapId;
  }

  // A library archive holds several `.muap` archives in one file. Each map goes
  // through the same store path as a single import, so a map that fails does
  // not lose the ones already written. Returns `null` when the file is not a
  // library, so the caller can fall back to the single-map reader, and
  // otherwise the ids of the maps that landed.
  async function importLibrary(file) {
    const library = await readLibraryArchive(file);
    if (!library) return null;

    const total = library.maps.length;
    const failures = [];
    const imported = [];
    try {
      for (const [position, entry] of library.maps.entries()) {
        libraryProgress = { label: `Importing map ${position + 1} of ${total}…` };
        try {
          imported.push(await storeArchive(entry));
        } catch (error) {
          console.error('Error importing a map from the library:', error);
          failures.push(error);
          if (isQuotaExceededError(error)) break;
        }
      }
    } finally {
      libraryProgress = null;
    }

    const messages = [...new Set(library.maps.flatMap((entry) => entry.warnings))];
    if (failures.length > 0) {
      const outOfSpace = failures.some((error) => isQuotaExceededError(error));
      messages.unshift(
        outOfSpace
          ? `Imported ${total - failures.length} of ${total} maps. There is not enough storage for the rest: delete a map you no longer need and import this file again.`
          : `Imported ${total - failures.length} of ${total} maps from ${file.name}.`,
      );
    }
    if (messages.length > 0) alert(messages.join('\n\n'));

    return imported;
  }

  async function storeArchive({ map, referencePoints, imageBlob }) {
    const { thumbnail, width, height } = await createThumbnail(imageBlob);

    const mapId = await importMap(
      {
        name: map.name,
        imageBlob,
        thumbnail,
        imageWidth: map.imageWidth ?? width,
        imageHeight: map.imageHeight ?? height,
        overlayColor: map.overlayColor,
        timestamp: map.createdAt ?? Date.now(),
      },
      referencePoints,
    );
    requestPersistentStorage();
    return mapId;
  }

  async function rasterisePdf(file) {
    const doc = await loadPdf(file);
    const pageCount = doc.numPages;

    let pageNumber = 1;
    if (pageCount > 1) {
      // Only ask when there is a genuine choice; a single-page PDF is silent.
      pageNumber = await choosePdfPage(file.name, pageCount, doc);
      if (!pageNumber) return null;
    }

    const blob = await renderPdfPageToBlob(doc, pageNumber);
    // Only a multi-page PDF needs the page in its name, so the single-page case
    // reads exactly like the file the user picked.
    const suffix = pageCount > 1 ? ` (page ${pageNumber}/${pageCount})` : '';
    return { blob, name: `${file.name}${suffix}` };
  }

  function choosePdfPage(name, pageCount, doc) {
    return new Promise((resolve) => {
      pdfPicker = { name, pageCount, doc, resolve };
    });
  }

  function askForName(options) {
    return new Promise((resolve) => {
      namePrompt = { ...options, resolve };
    });
  }

  function confirmName(name) {
    const { resolve } = namePrompt;
    namePrompt = null;
    resolve(name);
  }

  function cancelName() {
    const { resolve } = namePrompt;
    namePrompt = null;
    resolve(null);
  }

  function confirmPdfPage(page) {
    const { pageCount, resolve } = pdfPicker;
    pdfPicker = null;
    const clamped = Math.min(pageCount, Math.max(1, Math.trunc(Number(page)) || 1));
    resolve(clamped);
  }

  function cancelPdfPage() {
    const { resolve } = pdfPicker;
    pdfPicker = null;
    resolve(null);
  }

  async function createThumbnail(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const MAX_SIZE = 200;
          // The natural dimensions are what the georeference is expressed
          // against, so capture them before scaling the thumbnail.
          const naturalWidth = img.width;
          const naturalHeight = img.height;
          let width = img.width;
          let height = img.height;

          if (width > height) {
            if (width > MAX_SIZE) {
              height *= MAX_SIZE / width;
              width = MAX_SIZE;
            }
          } else {
            if (height > MAX_SIZE) {
              width *= MAX_SIZE / height;
              height = MAX_SIZE;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          resolve({
            thumbnail: canvas.toDataURL('image/jpeg', 0.7),
            width: naturalWidth,
            height: naturalHeight,
          });
        };
        img.onerror = reject;
        img.src = e.target.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  async function handleRenameMap(map, event) {
    event.stopPropagation();
    const name = await askForName({
      title: 'Rename map',
      initialName: map.name,
      confirmLabel: 'Save',
      cancelLabel: 'Cancel',
    });
    if (!name || name === map.name) return;

    try {
      await renameMap(map.id, name);
      await loadMaps();
    } catch (error) {
      console.error('Error renaming map:', error);
      alert('Failed to rename map');
    }
  }

  async function handleDeleteMap(mapId, event) {
    event.stopPropagation();
    if (!confirm('Delete this map and all its reference points?')) return;

    try {
      await deleteMap(mapId);
      await loadMaps();
    } catch (error) {
      console.error('Error deleting map:', error);
      alert('Failed to delete map');
    }
  }

  function openMap(mapId) {
    window.location.hash = `#map/${mapId}`;
  }

  // Export the whole library as one archive. Moving to another origin (a
  // custom domain) starts with an empty IndexedDB, so this is the way to carry
  // every map across in one file; each map inside is a normal `.muap`.
  async function exportAllMaps() {
    if (exportingLibrary) return;
    exportingLibrary = true;
    try {
      const maps = await getAllMaps();
      if (maps.length === 0) return;

      const pointsByMap = new Map();
      for (const point of await getAllReferencePoints()) {
        const points = pointsByMap.get(point.mapId);
        if (points) points.push(point);
        else pointsByMap.set(point.mapId, [point]);
      }

      const archive = await buildLibraryArchive(
        maps.map((map) => ({
          map,
          referencePoints: pointsByMap.get(map.id) ?? [],
          imageBlob: map.imageBlob,
        })),
        {
          onProgress: (done, total) => {
            libraryProgress = { label: `Preparing map ${Math.min(done + 1, total)} of ${total}…` };
          },
        },
      );
      libraryProgress = { label: 'Saving…' };

      const file = new File([archive], 'muaps-library.muap', { type: ARCHIVE_MIME });
      await shareOrDownload(file, { title: 'Muaps library' });
    } catch (error) {
      console.error('Error exporting maps:', error);
      // The two size limits are actionable; anything else stays generic.
      const actionable = /too large|more than \d+ maps/.test(error?.message ?? '');
      alert(actionable ? error.message : 'Failed to export maps');
    } finally {
      exportingLibrary = false;
      libraryProgress = null;
    }
  }

  // Open the picker directly. A single input already lets the platform offer
  // camera and file sources in one native chooser, so a pre-menu (and any
  // capture hint) only duplicates the platform's own choice. PDF is included
  // because a map is often a sheet, and on Android/Chromium a non-image type in
  // `accept` is also what restores the Camera entry that `image/*` alone hides.
  // `.muap` lets a shared map be picked like any other file; the generic zip
  // types are deliberately absent, so the dialog does not offer every `.zip` on
  // the device. A `.muap` whose extension was stripped still imports, because
  // `isMuapsFile` also matches a zip MIME with ZIP magic bytes.
  function openFilePicker() {
    fileInput.click();
  }

  // The received-file prompt asks for one archive, so it gets its own input
  // rather than the library's: an `accept` that also lists images puts the
  // camera and the photo picker in front of a recipient who needs the document.
  // Extensions alone, because `.muap` has no registered MIME type; `isMuapsFile`
  // still catches a file whose name lost its extension.
  function openMapFilePicker() {
    mapFileInput.click();
  }
</script>

<div class="container">
  <header class="topbar">
    <div class="brand">
      <AppMark size={32} />
      <div class="brand-copy">
        <h1>Muaps</h1>
        <p>Maps usually are paper sheets</p>
      </div>
    </div>

    <div class="topbar-actions">
      <div class="theme-slot"><ThemeToggle /></div>
      <button class="upload-btn" onclick={openFilePicker}>
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
        Add a map
      </button>
    </div>

    <input
      bind:this={fileInput}
      type="file"
      accept="image/*,application/pdf,.muap"
      onchange={handleFileSelect}
      style="display: none;"
    />

    <input
      bind:this={mapFileInput}
      type="file"
      accept=".muap"
      onchange={handleFileSelect}
      style="display: none;"
    />
  </header>

  <main class="content">
  {#if addMapPromptVisible}
    <section class="receive-card">
      <h2>You have been sent a Muaps map</h2>
      <p>
        Muaps is a free app that shows your position on a photo of a paper map,
        even with no connection. The <code>.muap</code> file carries the map and
        the places it was calibrated against, so there is nothing to set up.
      </p>
      <p>
        Choose it from your downloads or messages and it opens here, on this
        device. Add Muaps to your home screen to keep it working offline.
      </p>
      <div class="receive-actions">
        <button class="upload-btn" onclick={openMapFilePicker}>Choose the map file</button>
        <button class="receive-dismiss" onclick={dismissAddMapPrompt}>
          Show my maps
        </button>
      </div>
    </section>
  {/if}

  <InstallPrompt />

  {#if libraryProgress}
    <div class="library-progress" role="status" aria-live="polite">{libraryProgress.label}</div>
  {/if}

  {#if pdfPicker}
    <PdfPagePicker
      doc={pdfPicker.doc}
      name={pdfPicker.name}
      pageCount={pdfPicker.pageCount}
      onconfirm={confirmPdfPage}
      oncancel={cancelPdfPage}
    />
  {/if}

  {#if namePrompt}
    <MapNameDialog
      title={namePrompt?.title}
      subtitle={namePrompt?.subtitle}
      initialName={namePrompt?.initialName}
      confirmLabel={namePrompt?.confirmLabel}
      cancelLabel={namePrompt?.cancelLabel}
      onconfirm={confirmName}
      oncancel={cancelName}
    />
  {/if}

  {#if loading}
    <div class="loading">Loading maps...</div>
  {:else if summaries.length === 0}
    {#if !addMapPromptVisible}
      <div class="empty-state">
        <AppMark size={64} />
        <p class="empty-title">No maps yet</p>
        <button class="empty-hint" onclick={openFilePicker}>
          Add a photo of a map, or a PDF, to begin.
        </button>
        <button class="empty-demo" onclick={() => (window.location.hash = '#demo')}>
          See how it works
        </button>
      </div>
    {/if}
  {:else}
    <section class="map-section">
      <div class="section-header">
        <div class="section-title">
          <Icon name="map-pin" size={18} className="section-icon" />
          <h2>Maps here</h2>
          {#if nearMaps.length > 0}<span class="count">{nearMaps.length}</span>{/if}
        </div>
        {#if nearMaps.length > 0}
          {@render sortControl('near', 'Maps here')}
        {/if}
      </div>
      {#if !userPosition}
        {#if locationError}
          <p class="section-message">Location unavailable.</p>
        {:else}
          <p class="section-message section-message-waiting">
            <Icon name="loader" size={16} />
            <span>Waiting for your location...</span>
          </p>
        {/if}
      {:else if nearMaps.length === 0}
        <p class="section-message">No maps contain your current location.</p>
      {:else}
        <div class="maps-grid">
          {#each nearMaps as map (map.id)}
            {@render mapCard(map, formatDistance(map))}
          {/each}
        </div>
      {/if}
    </section>

    {#if incompleteMaps.length > 0}
      <section class="map-section">
        <div class="section-header">
          <div class="section-title">
            <Icon name="alert" size={18} className="section-icon" />
            <h2>Incomplete</h2>
            <span class="count">{incompleteMaps.length}</span>
          </div>
          {@render sortControl('incomplete', 'Incomplete maps')}
        </div>
        <div class="maps-grid">
          {#each incompleteMaps as map (map.id)}
            {@render mapCard(map, '')}
          {/each}
        </div>
      </section>
    {/if}

    {#if otherMaps.length > 0}
      <section class="map-section">
        <div class="section-header">
          <div class="section-title">
            <Icon name="map" size={18} className="section-icon" />
            <h2>Other maps</h2>
            <span class="count">{otherMaps.length}</span>
          </div>
          {@render sortControl('other', 'Other maps')}
        </div>
        <div class="maps-grid">
          {#each otherMaps as map (map.id)}
            {@render mapCard(map, formatDistance(map))}
          {/each}
        </div>
      </section>
    {/if}
  {/if}

  </main>

  <AppFooter version={APP_VERSION} onReport={reportBug} onExportAll={summaries.length > 0 ? exportAllMaps : null} />

  <button class="help-btn" onclick={() => (helpOpen = true)} aria-label="How it works">?</button>
</div>

{#if helpOpen}
  <GuideOverlay showTutorial={true} onclose={() => (helpOpen = false)} />
{/if}

{#snippet sortControl(section, label)}
  <div class="sort-control">
    <label for={`sort-${section}`}>Sort</label>
    <select
      id={`sort-${section}`}
      value={sortState[section].key}
      onchange={(e) => changeSort(section, e.currentTarget.value)}
      aria-label={`Sort ${label}`}
    >
      {#each SORT_OPTIONS as option (option.value)}
        <option value={option.value} disabled={!sortKeysFor[section].has(option.value)}>
          {option.label}
        </option>
      {/each}
    </select>
    <button
      type="button"
      class="direction-btn"
      onclick={() => toggleDirection(section)}
      aria-label={`Sort direction for ${label}`}
      title={sortState[section].direction === 'asc' ? 'Ascending' : 'Descending'}
    >
      {sortState[section].direction === 'asc' ? '↑' : '↓'}
    </button>
  </div>
{/snippet}

{#snippet mapCard(map, badge)}
  <div
    class="map-card"
    role="button"
    tabindex="0"
    aria-label={`Open map ${map.name}`}
    onclick={() => openMap(map.id)}
    onkeydown={(e) => {
      // The card's own key handling must not hijack Enter on its child
      // buttons (rename/delete); those are focusable in their own right.
      if (e.target !== e.currentTarget) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openMap(map.id);
      }
    }}
  >
    <div class="map-thumbnail">
      <img src={map.thumbnail} alt={map.name} />
    </div>
    <div class="map-info">
      <div class="map-name-row">
        <div class="map-name">{map.name}</div>
        <button
          class="name-edit-btn"
          onclick={(e) => handleRenameMap(map, e)}
          aria-label={`Rename ${map.name}`}
          title="Rename map"
        >
          <Icon name="pencil" size={13} />
        </button>
      </div>
      <div class="map-date">
        {new Date(map.timestamp).toLocaleDateString()}
      </div>
      {#if badge}
        <div class="map-badge">{badge}</div>
      {/if}
    </div>
    <button
      class="card-action delete-btn"
      onclick={(e) => { e.stopPropagation(); handleDeleteMap(map.id, e); }}
      aria-label="Delete map"
    >
      ×
    </button>
  </div>
{/snippet}
