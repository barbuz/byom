<script>
  import { onMount } from 'svelte';
  import { getAllMaps, getAllReferencePoints, addMap, importMap, deleteMap, renameMap } from './lib/db.js';
  import { createPositionWatch } from './lib/geolocation.js';
  import { isPdfFile, loadPdf, renderPdfPageToBlob, PdfReaderUnavailableError } from './lib/pdf.js';
  import { isByomFile, readMapArchive, NotByomError } from './lib/mapArchive.js';
  import { consumeLaunchedFiles } from './lib/fileLaunch.js';
  import { consumeSharedFiles, clearShareTargetParam } from './lib/shareTarget.js';
  import { deriveMapName } from './lib/mapName.js';
  import { clearPointsMode } from './lib/mapMode.js';
  import { isStandalone } from './lib/install.js';
  import { formatLibraryLog, writeFeedbackAttachment } from './lib/feedback.js';
  import {
    formatDate,
    formatDateParts,
    formatDistance as formatDistanceText,
    intlLocale,
    t,
  } from './lib/i18n.svelte.js';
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
  import LocaleToggle from './lib/LocaleToggle.svelte';
  import './styles/MapList.css';

  // A fix this close to the last classified one is not worth a recompute.
  const MOVEMENT_THRESHOLD_M = 5;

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

  // Pending PDF page choice. While non-null, a modal asks which page to import;
  // `resolve` settles the promise that processFile is awaiting.
  let pdfPicker = $state(null);

  // Pending name prompt (import naming or rename). While non-null, a modal asks
  // for a name; `resolve` settles the promise the caller is awaiting.
  let namePrompt = $state(null);

  let fileInput = $state(null);
  let helpOpen = $state(false);

  let userPosition = $state(null);
  // The fix the current classification was built from; plain state, not $state,
  // because it only gates recomputation and never needs to render.
  let lastClassifiedPosition = null;

  // Each section holds its own sort key and direction. Defaults come from
  // mapMatch so the initial order matches classifyMaps' own default ordering.
  let sortState = $state(initialSortState());

  // Release id, injected from package.json by vite.config.js (see Versioning
  // in README.md).
  const APP_VERSION = __APP_VERSION__;

  onMount(loadMaps);

  async function importFiles(files) {
    for (const file of files) await processFile(file);
    await loadMaps();
  }

  async function importSharedFiles() {
    const { status, files } = await consumeSharedFiles();
    try {
      if (files.length > 0) {
        await importFiles(files);
      } else if (status === 'empty') {
        alert(t('list.error.shareEmpty'));
      } else if (status === 'error' || status === '1') {
        alert(t('list.error.shareRead'));
      }
    } finally {
      if (status) clearShareTargetParam();
    }
  }

  // An installed BYOM can receive files two ways: desktop Chromium opens a
  // `.byom` through File Handling, and Android hands one over through a share
  // target. Both deliver files here; the file input is the fallback elsewhere.
  onMount(() => {
    consumeLaunchedFiles(importFiles);
    importSharedFiles().catch((error) => {
      console.error('Error consuming shared files:', error);
    });
  });

  onMount(() => {
    const watch = createPositionWatch({
      onChange: (position) => {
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
    });

    return () => watch.stop();
  });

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
    sortSummaries(copy, key, {
      hasFix: Boolean(position),
      userPosition: position,
      direction,
      collator: new Intl.Collator(intlLocale()),
    });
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
    return t('list.distance.fromCentre', { distance: formatDistanceText(meters) });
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
    } catch (error) {
      console.error('Error loading maps:', error);
      if (isStorageUnavailableError(error)) {
        alert(t('list.error.storageUnavailable'));
      } else {
        alert(t('list.error.load'));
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
    const url = await writeFeedbackAttachment(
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
    window.location.href = url;
  }

  async function handleFileSelect(event) {
    const files = event.target.files;
    if (!files || files.length === 0) return;

    for (const file of files) {
      await processFile(file);
    }

    await loadMaps();
    event.target.value = ''; // Reset input
  }

  // A PDF is rasterised to a PNG up front and a `.byom` archive is unpacked, so
  // from here on the flow is the same as an image upload: produce a blob and a
  // name, then store it.
  async function processFile(file) {
    try {
      if (await isByomFile(file)) {
        await importArchive(file);
        return;
      }

      const source = isPdfFile(file) ? await rasterisePdf(file) : { blob: file, name: file.name };
      if (!source) return; // page choice was cancelled

      const { thumbnail, width, height } = await createThumbnail(source.blob);

      // Offer the derived name rather than forcing the raw filename on the
      // user. Import is the only action: confirming without editing keeps the
      // derived name, and a multi-file import costs one confirmation per file.
      const suggested = deriveMapName(source.name, {
        fallbackDate: file.lastModified,
        untitled: t('map.untitled'),
        formatDate: formatDateParts,
        withDate: (dateText) => t('map.withDate', { date: dateText }),
      });
      const chosen = await askForName({
        title: t('list.import.title'),
        subtitle: t('list.import.subtitle', { name: file.name }),
        initialName: suggested,
        confirmLabel: t('common.import'),
        cancelLabel: null,
      });

      await addMap({
        name: chosen ?? suggested,
        imageBlob: source.blob,
        thumbnail,
        imageWidth: width,
        imageHeight: height,
      });
      requestPersistentStorage();
    } catch (error) {
      console.error('Error processing file:', error);
      // A file that is not a BYOM archive at all (e.g. an ordinary `.zip`) gets
      // a specific message; a genuine bug in the import path stays generic.
      if (error instanceof NotByomError) {
        alert(t('list.error.notByom', { name: file.name }));
      } else if (error instanceof PdfReaderUnavailableError) {
        alert(t('list.error.pdfUnavailable'));
      } else if (isQuotaExceededError(error)) {
        alert(t('list.error.quota'));
      } else {
        alert(t('list.error.process', { name: file.name }));
      }
    }
  }

  // A shared map arrives as a `.byom` archive. The thumbnail is regenerated
  // locally rather than trusted from the archive, and the map plus its points
  // are stored in one transaction so a failure leaves nothing half-imported.
  async function importArchive(file) {
    const { map, referencePoints, imageBlob, warnings } = await readMapArchive(file);
    const { thumbnail, width, height } = await createThumbnail(imageBlob);

    await importMap(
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

    if (warnings.length > 0) alert(warnings.join('\n\n'));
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
      title: t('list.card.rename'),
      initialName: map.name,
      confirmLabel: t('common.save'),
      cancelLabel: t('common.cancel'),
    });
    if (!name || name === map.name) return;

    try {
      await renameMap(map.id, name);
      await loadMaps();
    } catch (error) {
      console.error('Error renaming map:', error);
      alert(t('list.error.rename'));
    }
  }

  async function handleDeleteMap(mapId, event) {
    event.stopPropagation();
    if (!confirm(t('list.delete.confirm'))) return;

    try {
      await deleteMap(mapId);
      clearPointsMode(mapId);
      await loadMaps();
    } catch (error) {
      console.error('Error deleting map:', error);
      alert(t('list.error.delete'));
    }
  }

  function openMap(mapId) {
    window.location.hash = `#map/${mapId}`;
  }

  // Open the picker directly. A single input already lets the platform offer
  // camera and file sources in one native chooser, so a pre-menu (and any
  // capture hint) only duplicates the platform's own choice. PDF is included
  // because a map is often a sheet, and on Android/Chromium a non-image type in
  // `accept` is also what restores the Camera entry that `image/*` alone hides.
  // `.byom` lets a shared map be picked like any other file; the generic zip
  // types are deliberately absent, so the dialog does not offer every `.zip` on
  // the device. A `.byom` whose extension was stripped still imports, because
  // `isByomFile` also matches a zip MIME with ZIP magic bytes.
  function openFilePicker() {
    fileInput.click();
  }
</script>

<div class="container">
  <header class="topbar">
    <div class="brand">
      <AppMark size={32} />
      <div class="brand-copy">
        <h1>byom</h1>
        <p>bring your own map</p>
      </div>
    </div>

    <div class="topbar-actions">
      <div class="settings-slot"><LocaleToggle /><ThemeToggle /></div>
      <button class="upload-btn" onclick={openFilePicker}>
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
        {t('list.add')}
      </button>
    </div>

    <input
      bind:this={fileInput}
      type="file"
      accept="image/*,application/pdf,.byom"
      onchange={handleFileSelect}
      style="display: none;"
    />
  </header>

  <main class="content">
  <InstallPrompt />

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
    <div class="loading">{t('list.loading')}</div>
  {:else if summaries.length === 0}
    <div class="empty-state">
      <AppMark size={64} />
      <p class="empty-title">{t('list.empty.title')}</p>
      <button class="empty-hint" onclick={openFilePicker}>
        {t('list.empty.hint')}
      </button>
      <button class="empty-demo" onclick={() => (window.location.hash = '#demo')}>
        {t('list.empty.demo')}
      </button>
    </div>
  {:else}
    <section class="map-section">
      <div class="section-header">
        <div class="section-title">
          <Icon name="map-pin" size={18} className="section-icon" />
          <h2>{t('list.section.here')}</h2>
          {#if nearMaps.length > 0}<span class="count">{nearMaps.length}</span>{/if}
        </div>
        {#if nearMaps.length > 0}
          {@render sortControl('near', t('list.section.here'))}
        {/if}
      </div>
      {#if !userPosition}
        <p class="section-message">{t('list.waiting')}</p>
      {:else if nearMaps.length === 0}
        <p class="section-message">{t('list.noneHere')}</p>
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
            <h2>{t('list.section.incomplete')}</h2>
            <span class="count">{incompleteMaps.length}</span>
          </div>
          {@render sortControl('incomplete', t('list.section.incompleteAria'))}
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
            <h2>{t('list.section.other')}</h2>
            <span class="count">{otherMaps.length}</span>
          </div>
          {@render sortControl('other', t('list.section.other'))}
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

  <AppFooter version={APP_VERSION} onReport={reportBug} />

  <button class="help-btn" onclick={() => (helpOpen = true)} aria-label={t('list.help.aria')}>?</button>
</div>

{#if helpOpen}
  <GuideOverlay showTutorial={true} onclose={() => (helpOpen = false)} />
{/if}

{#snippet sortControl(section, label)}
  <div class="sort-control">
    <label for={`sort-${section}`}>{t('list.sort.label')}</label>
    <select
      id={`sort-${section}`}
      value={sortState[section].key}
      onchange={(e) => changeSort(section, e.currentTarget.value)}
      aria-label={t('list.sort.aria', { section: label })}
    >
      {#each SORT_OPTIONS as option (option.value)}
        <option value={option.value} disabled={!sortKeysFor[section].has(option.value)}>
          {t(option.labelKey)}
        </option>
      {/each}
    </select>
    <button
      type="button"
      class="direction-btn"
      onclick={() => toggleDirection(section)}
      aria-label={t('list.sort.directionAria', { section: label })}
      title={sortState[section].direction === 'asc' ? t('list.sort.ascending') : t('list.sort.descending')}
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
    aria-label={t('list.card.openAria', { name: map.name })}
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
          aria-label={t('list.card.renameAria', { name: map.name })}
          title={t('list.card.rename')}
        >
          <Icon name="pencil" size={13} />
        </button>
      </div>
      <div class="map-date">
        {formatDate(new Date(map.timestamp))}
      </div>
      {#if badge}
        <div class="map-badge">{badge}</div>
      {/if}
    </div>
    <button
      class="card-action delete-btn"
      onclick={(e) => { e.stopPropagation(); handleDeleteMap(map.id, e); }}
      aria-label={t('list.card.deleteAria')}
    >
      ×
    </button>
  </div>
{/snippet}
