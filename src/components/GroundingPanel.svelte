<script>
  import Icon from '../lib/Icon.svelte';
  import GroundingMap from './GroundingMap.svelte';
  import { DEFAULT_OVERLAY_COLOR } from '../lib/overlayColor.js';
  import { t } from '../lib/i18n.svelte.js';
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

  const isEdit = $derived(activePoint?.mode === 'edit');
  const pointNumber = $derived(activePoint ? activePoint.index + 1 : referencePoints.length + 1);
  const hasDraft = $derived(Boolean(draft));
  const hasGround = $derived(Boolean(draft && Number.isFinite(draft.lat) && Number.isFinite(draft.lon)));
  const canLocate = $derived(Boolean(userPosition && hasDraft));
  const hint = $derived.by(() => {
    if (status) return status;
    if (batch) return t('grounding.hint.batch');
    if (!hasGround) return t('grounding.hint.noGround');
    return t('grounding.hint.ready');
  });
</script>

<aside
  class="grounding-panel {layout === 'stacked' ? 'grounding-panel--stacked' : ''}"
  aria-label={t('grounding.aria')}
>
  <header class="grounding-header">
    <div class="grounding-heading">
      <h2>{t('grounding.title', { number: pointNumber })}</h2>
      <p class="grounding-hint">{hint}</p>
    </div>
    <button
      type="button"
      class="grounding-close"
      onclick={onback}
      aria-label={t('grounding.backToOptions')}
    >
      <Icon name="x" size={18} />
    </button>
  </header>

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
      onpick={onpick}
    />
  </div>

  <footer class="grounding-footer">
    <div class="grounding-readout" aria-live="polite">
      <div class="grounding-readout-row">
        <span class="grounding-readout-label">{t('grounding.image')}</span>
        <span class="grounding-readout-value">
          {hasDraft ? `${draft.u.toFixed(3)}, ${draft.v.toFixed(3)}` : '—'}
        </span>
      </div>
      <div class="grounding-readout-row">
        <span class="grounding-readout-label">{t('grounding.ground')}</span>
        <span class="grounding-readout-value">
          {hasGround ? `${draft.lat.toFixed(6)}, ${draft.lon.toFixed(6)}` : t('grounding.tapMap')}
        </span>
      </div>
    </div>

    {#if error}
      <p class="grounding-error" role="alert">{error}</p>
    {/if}

    <div class="grounding-actions">
      <button type="button" class="grounding-btn grounding-btn-secondary" onclick={onback}>
        {t('grounding.back')}
      </button>

      {#if canLocate}
        <button type="button" class="grounding-btn grounding-btn-secondary" onclick={onlocate}>
          {t('grounding.useLocation')}
        </button>
      {/if}

      {#if !isEdit}
        <button
          type="button"
          class="grounding-btn grounding-btn-secondary"
          onclick={onsavenext}
          disabled={!canSave || saving}
        >
          {t('grounding.saveNext')}
        </button>
      {/if}

      <button
        type="button"
        class="grounding-btn grounding-btn-primary"
        onclick={onsave}
        disabled={!canSave || saving}
      >
        {t('grounding.savePoint')}
      </button>
    </div>
  </footer>
</aside>
