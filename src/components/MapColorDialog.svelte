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

  // One spectrum keeps the picker small enough to sit over the map. Its
  // saturation and lightness are anchored to the app's default flag blue, so
  // the hue strip shows the same family of colours the overlay has always used.
  const DEFAULT_HSL = hexToHsl(DEFAULT_OVERLAY_COLOR);
  const SPECTRUM_SATURATION = DEFAULT_HSL.s;
  const SPECTRUM_LIGHTNESS = DEFAULT_HSL.l;
  const SPECTRUM_STOPS = Array.from(
    { length: 13 },
    (_, index) => hslToHex(index * 30, SPECTRUM_SATURATION, SPECTRUM_LIGHTNESS),
  );
  const SPECTRUM_GRADIENT = `linear-gradient(to right, ${SPECTRUM_STOPS.join(', ')})`;

  let {
    initialColor = DEFAULT_OVERLAY_COLOR,
    onpreview,
    onconfirm,
    oncancel,
  } = $props();

  // Mounted fresh for each open, so the exact initial colour is read once. It
  // stays authoritative until the user moves the spectrum, which avoids
  // rounding a muted stored colour through HSL on open.
  const initial = untrack(() => normalizeOverlayColor(initialColor));
  const initialHsl = untrack(() => hexToHsl(initial));
  let hue = $state(initialHsl.h);
  let color = $state(initial);
  let slider = $state(null);

  const textColor = $derived(overlayTextColor(color));

  // The sheet sits over the map, so every spectrum movement previews the new
  // colour on the flags and marker immediately; Save is what persists it.
  $effect(() => {
    onpreview?.(color);
  });

  onMount(() => slider?.focus());

  function pickHue(event) {
    hue = Number(event.currentTarget.value);
    color = hslToHex(hue, SPECTRUM_SATURATION, SPECTRUM_LIGHTNESS);
  }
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

    <label class="color-spectrum-row">
      <span>Spectrum</span>
      <input
        bind:this={slider}
        class="color-spectrum"
        type="range"
        min="0"
        max="359"
        step="1"
        value={hue}
        style="background: {SPECTRUM_GRADIENT}"
        oninput={pickHue}
      />
    </label>

    <div class="color-sheet-actions">
      <button type="button" onclick={oncancel}>Cancel</button>
      <button type="button" class="primary" onclick={() => onconfirm(color)}>Save</button>
    </div>
  </div>
</div>
