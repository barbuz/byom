<script>
  import Icon from '../lib/Icon.svelte';
  import GroundingMap from './GroundingMap.svelte';
  import { DEFAULT_OVERLAY_COLOR } from '../lib/overlayColor.js';
  import '../styles/GroundingPanel.css';

  let {
    activePoint = null,
    referencePoints = [],
    draft = null,
    pendingGround = null,
    geoTransform = null,
    imageWidth = 0,
    imageHeight = 0,
    userPosition = null,
    overlayColor = DEFAULT_OVERLAY_COLOR,
    layout = 'side',
    batch = false,
    status = '',
    error = '',
    canSave = false,
    saving = false,
    onpick,
    onlocate,
    onsave,
    onsavenext,
    onback,
  } = $props();

  const stacked = $derived(layout === 'stacked');
  const isEdit = $derived(activePoint?.mode === 'edit');
  const pointNumber = $derived(activePoint ? activePoint.index + 1 : referencePoints.length + 1);
  const hasDraft = $derived(Boolean(draft));
  const hasGround = $derived(Boolean(draft && Number.isFinite(draft.lat) && Number.isFinite(draft.lon)));
  const canLocate = $derived(Boolean(userPosition && hasDraft));
  const hint = $derived.by(() => {
    if (status) return status;
    if (batch) return 'Tap the next point on the photo.';
    if (!hasGround) return 'Tap the map where this point is.';
    return 'Save when the point is in the right place.';
  });
</script>

<aside
  class="grounding-panel {stacked ? 'grounding-panel--stacked' : ''}"
  aria-label="Ground point {pointNumber}"
>
  {#if !stacked}
    <header class="grounding-header">
      <div class="grounding-heading">
        <h2>Ground point {pointNumber}</h2>
        <p class="grounding-hint">{hint}</p>
      </div>
      <button
        type="button"
        class="grounding-back"
        onclick={onback}
        aria-label="Back to point options"
      >
        <Icon name="x" size={18} />
      </button>
    </header>
  {/if}

  <div class="grounding-map">
    <GroundingMap
      {referencePoints}
      {activePoint}
      {draft}
      {pendingGround}
      {geoTransform}
      {imageWidth}
      {imageHeight}
      {userPosition}
      {overlayColor}
      {canLocate}
      onpick={onpick}
      onlocate={onlocate}
    />
  </div>

  <footer class="grounding-footer">
    <div class="grounding-topline">
      {#if stacked}
        <button
          type="button"
          class="grounding-back"
          onclick={onback}
          aria-label="Back to point options"
          title="Back"
        >
          <Icon name="x" size={18} />
        </button>
      {/if}

      <div class="grounding-readout" aria-live="polite">
        <div class="grounding-readout-row">
          <span class="grounding-readout-label">Image</span>
          <span class="grounding-readout-value">
            {hasDraft ? `${draft.u.toFixed(3)}, ${draft.v.toFixed(3)}` : 'Tap the photo'}
          </span>
        </div>
        <div class="grounding-readout-row">
          <span class="grounding-readout-label">Ground</span>
          <span class="grounding-readout-value">
            {hasGround ? `${draft.lat.toFixed(6)}, ${draft.lon.toFixed(6)}` : 'Tap the map'}
          </span>
        </div>
      </div>
    </div>

    {#if stacked && status}
      <p class="grounding-status" role="status">{status}</p>
    {/if}

    {#if error}
      <p class="grounding-error" role="alert">{error}</p>
    {/if}

    <div class="grounding-actions">
      {#if !isEdit}
        <button
          type="button"
          class="grounding-btn grounding-btn-secondary grounding-btn-compact"
          onclick={onsavenext}
          disabled={!canSave || saving}
        >
          Save and next
        </button>
      {/if}

      <button
        type="button"
        class="grounding-btn grounding-btn-primary"
        onclick={onsave}
        disabled={!canSave || saving}
      >
        Save point
      </button>
    </div>
  </footer>
</aside>
