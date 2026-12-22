<script>
  import { onMount } from 'svelte';
  import '../styles/PointMoveBar.css';
  import { t } from '../lib/i18n.svelte.js';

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
  aria-label={t('move.aria')}
  tabindex="-1"
  bind:this={bar}
>
  <div class="point-move-text">
    <span class="point-move-title">{t('move.title', { number: pointNumber })}</span>
    <span class="point-move-hint">{t('move.hint')}</span>
  </div>

  {#if error}
    <p class="point-move-error" role="alert">{error}</p>
  {/if}

  <div class="point-move-actions">
    <button type="button" class="point-move-cancel" onclick={oncancel}>{t('common.cancel')}</button>
    <button type="button" class="point-move-done" disabled={!canCommit} onclick={oncommit}>
      {t('common.done')}
    </button>
  </div>
</div>
