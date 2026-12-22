<script>
  import { onMount, untrack } from 'svelte';
  import {
    DEFAULT_OVERLAY_COLOR,
    hexToHsl,
    normalizeOverlayColor,
    spectrumOverlayColor,
  } from '../lib/overlayColor.js';
  import { t } from '../lib/i18n.svelte.js';
  import '../styles/MapColorDialog.css';

  // One spectrum keeps the picker small enough to sit over the map. Its
  // saturation is anchored to the app's default blue; each hue's lightness
  // is then reduced only as far as needed to keep white details readable.
  const DEFAULT_HSL = hexToHsl(DEFAULT_OVERLAY_COLOR);
  const SPECTRUM_SATURATION = DEFAULT_HSL.s;
  const SPECTRUM_LIGHTNESS = DEFAULT_HSL.l;
  const SPECTRUM_STOPS = Array.from(
    { length: 37 },
    (_, index) => spectrumOverlayColor(index * 10, SPECTRUM_SATURATION, SPECTRUM_LIGHTNESS),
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

  // The sheet sits over the map, so every spectrum movement previews the new
  // colour on the flags and marker immediately; Save is what persists it.
  $effect(() => {
    onpreview?.(color);
  });

  onMount(() => slider?.focus());

  function pickHue(event) {
    hue = Number(event.currentTarget.value);
    color = spectrumOverlayColor(hue, SPECTRUM_SATURATION, SPECTRUM_LIGHTNESS);
  }
</script>

<div
  class="color-sheet-backdrop"
  role="dialog"
  aria-modal="true"
  aria-label={t('color.aria')}
  tabindex="-1"
  onclick={(e) => { if (e.target === e.currentTarget) oncancel(); }}
  onkeydown={(e) => { if (e.key === 'Escape') oncancel(); }}
>
  <div class="color-sheet">
    <label class="color-spectrum-row">
      <span>{t('color.label')}</span>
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
      <button type="button" onclick={oncancel}>{t('common.cancel')}</button>
      <button type="button" class="primary" onclick={() => onconfirm(color)}>{t('common.save')}</button>
    </div>
  </div>
</div>
