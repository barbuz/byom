<script>
  import { onMount } from 'svelte';
  import Icon from '../lib/Icon.svelte';
  import { describeAccuracy } from '../lib/accuracy.js';
  import { accuracyLabel, formatAccuracy, t } from '../lib/i18n.svelte.js';
  import '../styles/PointSheet.css';

  let {
    mode = 'add',
    point = null,
    position = null,
    gpsState = 'idle',
    error = null,
    pointNumber = 1,
    showMethods = true,
    actionError = '',
    onhere,
    onmove,
    onmap,
    onmanual,
    ondelete,
    onretry,
    onclose,
  } = $props();

  let backdrop = $state(null);

  const isEdit = $derived(mode === 'edit');
  const hasFix = $derived(Boolean(position));
  const locating = $derived(!hasFix && (gpsState === 'waiting' || gpsState === 'idle'));
  const fixAccuracy = $derived(describeAccuracy(position?.accuracy));
  const pointAccuracy = $derived(describeAccuracy(point?.accuracy));
  // Accuracy is stored only for GPS-added points; a manual or OSM point has
  // none, and showing "Accuracy unknown" for it would read as a problem.
  const pointHasAccuracy = $derived(isEdit && Number.isFinite(point?.accuracy) && point.accuracy > 0);

  onMount(() => backdrop?.focus());

  function coordinateText(value) {
    return Number.isFinite(value) ? value.toFixed(6) : '—';
  }
</script>

{#snippet accuracyRow(info, accuracy)}
  <div class="accuracy-row">
    <span class="accuracy-value">{formatAccuracy(accuracy)}</span>
    <span class="accuracy-track" aria-hidden="true">
      <span
        class="accuracy-fill {info.level}"
        style="width: {info.fraction * 100}%"
      ></span>
    </span>
    <span class="accuracy-label {info.level}">{accuracyLabel(info.level)}</span>
  </div>
{/snippet}

<div
  class="point-sheet-backdrop"
  role="dialog"
  aria-modal="true"
  aria-label={isEdit ? t('sheet.edit.title') : t('sheet.add.title')}
  tabindex="-1"
  bind:this={backdrop}
  onclick={(event) => { if (event.target === event.currentTarget) onclose?.(); }}
  onkeydown={(event) => { if (event.key === 'Escape') onclose?.(); }}
>
  <div class="point-sheet">
    <div class="point-sheet-grabber" aria-hidden="true"></div>

    <div class="point-sheet-header">
      <h2>{isEdit ? t('sheet.edit.title') : t('sheet.add.title')}</h2>
      <span class="point-sheet-number">{t('sheet.number', { number: pointNumber })}</span>
    </div>

    <div class="point-sheet-gps">
      {#if isEdit && point}
        <div class="point-sheet-fix">
          <span class="point-sheet-label">{t('sheet.thisPoint')}</span>
          <div class="point-sheet-values">
            <div class="point-sheet-coords">
              <span>{coordinateText(point.lat)}</span>
              <span>{coordinateText(point.lon)}</span>
            </div>
            {#if pointHasAccuracy}
              {@render accuracyRow(pointAccuracy, point.accuracy)}
            {/if}
          </div>
        </div>
      {/if}

      <div class="point-sheet-fix">
        <span class="point-sheet-label">{t('sheet.yourLocation')}</span>
        {#if hasFix}
          <div class="point-sheet-values">
            <div class="point-sheet-coords">
              <span>{position.latitude.toFixed(6)}</span>
              <span>{position.longitude.toFixed(6)}</span>
            </div>
            {@render accuracyRow(fixAccuracy, position.accuracy)}
          </div>
          {#if error}
            <p class="point-sheet-note">{t('sheet.lastKnown', { error })}</p>
          {/if}
        {:else if locating}
          <p class="point-sheet-locating">
            <Icon name="loader" size={16} className="icon-inline" /> {t('sheet.locating')}
          </p>
        {:else}
          <p class="point-sheet-note">{error || t('sheet.unavailable')}</p>
          {#if onretry}
            <button type="button" class="point-sheet-retry" onclick={onretry}>{t('sheet.retry')}</button>
          {/if}
        {/if}
      </div>
    </div>

    {#if actionError}
      <p class="point-sheet-error" role="alert">{actionError}</p>
    {/if}

    {#if isEdit}
      <button type="button" class="point-sheet-primary" onclick={onmove}>
        {t('sheet.moveOnImage')}
      </button>
    {:else}
      <button type="button" class="point-sheet-primary" disabled={!hasFix} onclick={onhere}>
        {t('sheet.here')}
      </button>
    {/if}

    {#if showMethods}
      {#if isEdit}
        <div class="point-sheet-secondary point-sheet-secondary--three">
          <button type="button" onclick={onmap}>{t('sheet.onlineMap')}</button>
          <button type="button" disabled={!hasFix} onclick={onhere}>{t('sheet.here')}</button>
          <button type="button" onclick={onmanual}>{t('sheet.manual')}</button>
        </div>
      {:else}
        <div class="point-sheet-secondary">
          <button type="button" onclick={onmap}>{t('sheet.onlineMap')}</button>
          <button type="button" onclick={onmanual}>{t('sheet.manual')}</button>
        </div>
      {/if}
    {/if}

    {#if isEdit}
      <button type="button" class="point-sheet-delete" onclick={ondelete}>
        <Icon name="trash" size={14} />
        {t('sheet.delete')}
      </button>
    {/if}
  </div>
</div>
