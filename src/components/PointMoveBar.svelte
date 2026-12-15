<script>
  import { onMount } from 'svelte';
  import '../styles/PointMoveBar.css';

  let {
    pointNumber = 1,
    error = '',
    canCommit = false,
    oncancel,
    oncommit,
  } = $props();

  let bar = $state(null);

  onMount(() => bar?.focus());
</script>

<div
  class="point-move-bar"
  role="dialog"
  aria-label="Move reference point"
  tabindex="-1"
  bind:this={bar}
>
  <div class="point-move-text">
    <span class="point-move-title">Move point {pointNumber}</span>
    <span class="point-move-hint">Tap the map to place it.</span>
  </div>

  {#if error}
    <p class="point-move-error" role="alert">{error}</p>
  {/if}

  <div class="point-move-actions">
    <button type="button" class="point-move-cancel" onclick={oncancel}>Cancel</button>
    <button type="button" class="point-move-done" disabled={!canCommit} onclick={oncommit}>
      Done
    </button>
  </div>
</div>
