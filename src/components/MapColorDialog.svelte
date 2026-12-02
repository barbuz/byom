<script>
  import { onMount, untrack } from 'svelte';
  import {
    DEFAULT_OVERLAY_COLOR,
    OVERLAY_COLOR_PRESETS,
    normalizeOverlayColor,
  } from '../lib/overlayColor.js';
  import '../styles/MapColorDialog.css';

  let {
    initialColor = DEFAULT_OVERLAY_COLOR,
    presets = OVERLAY_COLOR_PRESETS,
    onconfirm,
    oncancel,
  } = $props();

  // Mounted fresh for each open, so the initial colour is read once.
  let color = $state(untrack(() => normalizeOverlayColor(initialColor)));
  let input = $state(null);

  onMount(() => input?.focus());
</script>

<div
  class="color-dialog-backdrop"
  role="dialog"
  aria-modal="true"
  aria-labelledby="color-dialog-title"
  tabindex="-1"
  onclick={(e) => { if (e.target === e.currentTarget) oncancel(); }}
  onkeydown={(e) => { if (e.key === 'Escape') oncancel(); }}
>
  <div class="color-dialog">
    <h2 id="color-dialog-title">Map color</h2>
    <p class="color-dialog-subtitle">Used for flags, the grid and your position on this map.</p>

    <div class="color-dialog-swatches" role="group" aria-label="Preset colors">
      {#each presets as preset}
        <button
          type="button"
          class="color-swatch"
          class:selected={preset.color === color}
          style="background: {preset.color}"
          aria-label={preset.name}
          aria-pressed={preset.color === color}
          onclick={() => { color = preset.color; }}
        ></button>
      {/each}
    </div>

    <label class="color-dialog-field">
      <span>Custom color</span>
      <input bind:this={input} type="color" bind:value={color} />
    </label>

    <div class="color-dialog-actions">
      <button type="button" onclick={oncancel}>Cancel</button>
      <button type="button" class="primary" onclick={() => onconfirm(color)}>Save</button>
    </div>
  </div>
</div>
