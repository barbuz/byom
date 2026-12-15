<script>
  import { onMount } from 'svelte';
  import Icon from '../lib/Icon.svelte';
  import { describeAccuracy, formatAccuracy } from '../lib/accuracy.js';
  import '../styles/AddPointSheet.css';

  let {
    position = null,
    gpsState = 'idle',
    error = null,
    pointNumber = 1,
    showMethods = true,
    actionError = '',
    onhere,
    onmap,
    onmanual,
    onretry,
    onclose,
  } = $props();

  let backdrop = $state(null);

  const hasFix = $derived(Boolean(position));
  const locating = $derived(!hasFix && (gpsState === 'waiting' || gpsState === 'idle'));
  const accuracy = $derived(describeAccuracy(position?.accuracy));

  onMount(() => backdrop?.focus());
</script>

<div
  class="add-point-backdrop"
  role="dialog"
  aria-modal="true"
  aria-label="Add reference point"
  tabindex="-1"
  bind:this={backdrop}
  onclick={(event) => { if (event.target === event.currentTarget) onclose?.(); }}
  onkeydown={(event) => { if (event.key === 'Escape') onclose?.(); }}
>
  <div class="add-point-sheet">
    <div class="add-point-grabber" aria-hidden="true"></div>

    <div class="add-point-header">
      <h2>Add reference point</h2>
      <span class="add-point-number">Point {pointNumber}</span>
    </div>

    <div class="add-point-gps">
      {#if hasFix}
        <div class="add-point-fix">
          <div class="add-point-coords">
            <span>{position.latitude.toFixed(6)}</span>
            <span>{position.longitude.toFixed(6)}</span>
          </div>
          <div class="accuracy-row">
            <span class="accuracy-value">{formatAccuracy(position.accuracy)}</span>
            <span class="accuracy-track" aria-hidden="true">
              <span
                class="accuracy-fill {accuracy.level}"
                style="width: {accuracy.fraction * 100}%"
              ></span>
            </span>
            <span class="accuracy-label {accuracy.level}">{accuracy.label}</span>
          </div>
        </div>
        {#if error}
          <p class="add-point-note">{error} — showing the last known location.</p>
        {/if}
      {:else if locating}
        <p class="add-point-locating">
          <Icon name="loader" size={16} className="icon-inline" /> Locating…
        </p>
      {:else}
        <p class="add-point-note">{error || 'Location unavailable.'}</p>
        {#if onretry}
          <button type="button" class="add-point-retry" onclick={onretry}>Try Again</button>
        {/if}
      {/if}
    </div>

    {#if actionError}
      <p class="add-point-error" role="alert">{actionError}</p>
    {/if}

    <button type="button" class="add-point-primary" disabled={!hasFix} onclick={onhere}>
      I'm here
    </button>

    {#if showMethods}
      <div class="add-point-secondary">
        <button type="button" onclick={onmap}>Use online map</button>
        <button type="button" onclick={onmanual}>Enter coordinates</button>
      </div>
    {/if}
  </div>
</div>
