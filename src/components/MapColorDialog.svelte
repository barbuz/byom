<script>
  import { onMount, untrack } from 'svelte';
  import {
    DEFAULT_OVERLAY_COLOR,
    hexToHsl,
    hslToHex,
    normalizeOverlayColor,
    overlayTextColor,
  } from '../lib/overlayColor.js';
  import '../styles/MapColorDialog.css';

  let {
    initialColor = DEFAULT_OVERLAY_COLOR,
    onpreview,
    onconfirm,
    oncancel,
  } = $props();

  // Mounted fresh for each open, so the initial colour is read once.
  const initial = untrack(() => hexToHsl(normalizeOverlayColor(initialColor)));
  let hue = $state(initial.h);
  let saturation = $state(initial.s);
  let lightness = $state(initial.l);
  let hueInput = $state(null);

  const color = $derived(hslToHex(hue, saturation, lightness));
  const textColor = $derived(overlayTextColor(color));

  // The sheet sits over the map, so every slider movement previews the new
  // colour on the flags and marker immediately; Save is what persists it.
  $effect(() => {
    onpreview?.(color);
  });

  onMount(() => hueInput?.focus());
</script>

<div
  class="color-sheet-backdrop"
  role="dialog"
  aria-modal="true"
  aria-labelledby="color-dialog-title"
  tabindex="-1"
  onclick={(e) => { if (e.target === e.currentTarget) oncancel(); }}
  onkeydown={(e) => { if (e.key === 'Escape') oncancel(); }}
>
  <div class="color-sheet">
    <div class="color-sheet-head">
      <h2 id="color-dialog-title">Map color</h2>
      <span class="color-chip" style="background: {color}; color: {textColor}" aria-hidden="true">1</span>
      <span class="color-hex">{color}</span>
    </div>

    <div class="color-sliders">
      <label class="color-slider hue">
        <span>Hue</span>
        <input bind:this={hueInput} type="range" min="0" max="360" step="1" bind:value={hue} />
      </label>
      <label class="color-slider saturation" style="--hue: {hue};">
        <span>Saturation</span>
        <input type="range" min="0" max="100" step="1" bind:value={saturation} />
      </label>
      <label class="color-slider lightness" style="--hue: {hue}; --sat: {saturation};">
        <span>Lightness</span>
        <input type="range" min="0" max="100" step="1" bind:value={lightness} />
      </label>
    </div>

    <div class="color-sheet-actions">
      <button type="button" onclick={oncancel}>Cancel</button>
      <button type="button" class="primary" onclick={() => onconfirm(color)}>Save</button>
    </div>
  </div>
</div>
