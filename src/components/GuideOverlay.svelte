<script>
  import { onMount } from 'svelte';
  import Icon from '../lib/Icon.svelte';
  import { FEEDBACK_NOTE_URL } from '../lib/feedback.js';
  import { t } from '../lib/i18n.svelte.js';

  let { onclose, showTutorial = false } = $props();
  let dialogEl = $state(null);

  onMount(() => {
    dialogEl?.focus();
  });

  function handleKeydown(event) {
    if (event.key === 'Escape') onclose();
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div
  class="guide-backdrop"
  role="presentation"
  onclick={(event) => {
    if (event.target === event.currentTarget) onclose();
  }}
>
  <div
    class="guide-overlay"
    role="dialog"
    aria-modal="true"
    aria-labelledby="guide-title"
    tabindex="-1"
    bind:this={dialogEl}
  >
    <header class="guide-header">
      <h2 id="guide-title">{t('guide.title')}</h2>
      <button class="guide-close" onclick={onclose} aria-label={t('guide.closeAria')}>
        <Icon name="x" size={20} />
      </button>
    </header>

    <div class="guide-body">
      {#if showTutorial}
        <div class="guide-tutorial">
          <p class="guide-tutorial-title">{t('guide.tutorial.title')}</p>
          <p>{@html t('guide.tutorial.body')}</p>
        </div>
      {/if}

      <p class="guide-lead">{t('guide.lead')}</p>

      <section>
        <h3>{t('guide.modes.title')}</h3>
        <p>{t('guide.modes.body')}</p>
      </section>

      <section>
        <h3>{t('guide.two.title')}</h3>
        <p>{t('guide.two.body')}</p>
      </section>

      <section>
        <h3>{t('guide.three.title')}</h3>
        <p>{t('guide.three.body')}</p>
      </section>

      <section>
        <h3>{t('guide.four.title')}</h3>
        <p>{t('guide.four.body')}</p>
      </section>

      <section>
        <h3>{t('guide.place.title')}</h3>
        <ul>
          <li>{t('guide.place.spread')}</li>
          <li>{t('guide.place.offLine')}</li>
          <li>{t('guide.place.features')}</li>
          <li>{t('guide.place.gps')}</li>
          <li>{t('guide.place.badFix')}</li>
          <li>{t('guide.place.nearby')}</li>
        </ul>
      </section>

      <section>
        <h3>{t('guide.grounding.title')}</h3>
        <p>{@html t('guide.grounding.body')}</p>
      </section>

      <section>
        <h3>{t('guide.off.title')}</h3>
        <p>{t('guide.off.body')}</p>
      </section>

      <section class="guide-note">
        <h3>{t('guide.privacy.title')}</h3>
        <p>{t('guide.privacy.body')}</p>
      </section>

      <section class="guide-note">
        <h3>{t('guide.feedback.title')}</h3>
        <p>{@html t('guide.feedback.body', { feedbackUrl: FEEDBACK_NOTE_URL })}</p>
      </section>

      <div class="guide-actions">
        <button class="guide-done" onclick={onclose}>{t('common.close')}</button>
      </div>
    </div>
  </div>
</div>

<style>
  .guide-backdrop {
    position: fixed;
    inset: 0;
    z-index: 50;
    display: flex;
    align-items: stretch;
    justify-content: center;
    padding: 1rem;
    background: rgba(0, 0, 0, 0.62);
  }

  .guide-overlay {
    display: flex;
    flex-direction: column;
    width: min(56rem, 100%);
    max-height: 100%;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow);
  }

  .guide-overlay:focus {
    outline: none;
  }

  .guide-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex: 0 0 auto;
    padding: 0.9rem 1.25rem;
    border-bottom: 1px solid var(--line);
  }

  .guide-header h2 {
    margin: 0;
    font-size: clamp(1.3rem, 4vw, 1.8rem);
    line-height: 1.15;
  }

  .guide-close {
    display: grid;
    place-items: center;
    flex: 0 0 auto;
    width: 2.25rem;
    height: 2.25rem;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--muted);
  }

  .guide-close:hover {
    border-color: var(--accent);
    color: var(--accent);
  }

  .guide-body {
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 1.25rem;
  }

  .guide-lead {
    margin: 0;
    font-size: 1.02rem;
    line-height: 1.65;
    color: var(--muted);
  }

  .guide-tutorial {
    margin: 0 0 1.4rem;
    padding: 1rem 1.1rem;
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--bg);
  }

  .guide-tutorial p {
    margin: 0;
  }

  .guide-tutorial-title {
    margin-bottom: 0.3rem;
    font-weight: 600;
    color: var(--text);
  }

  .guide-tutorial a {
    color: var(--accent);
    font-weight: 600;
  }

  section {
    margin-top: 1.6rem;
  }

  h3 {
    margin: 0 0 0.45rem;
    font-size: 1.15rem;
  }

  p,
  li {
    line-height: 1.65;
  }

  ul {
    margin: 0;
    padding-left: 1.2rem;
  }

  li + li {
    margin-top: 0.45rem;
  }

  .guide-note {
    padding: 1rem 1.1rem;
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--bg);
  }

  .guide-note h3 {
    font-size: 1.05rem;
  }

  .guide-note p {
    margin: 0;
  }

  .guide-note a {
    color: var(--accent);
    font-weight: 600;
  }

  .guide-actions {
    display: flex;
    justify-content: flex-end;
    margin-top: 2rem;
    padding-top: 1.25rem;
    border-top: 1px solid var(--line);
  }

  .guide-done {
    padding: 0.6rem 1.1rem;
    border: 0;
    border-radius: var(--radius-pill);
    background: var(--accent);
    color: #fff;
    font-weight: 600;
  }

  @media (max-width: 480px) {
    .guide-backdrop {
      padding: 0.5rem;
    }

    .guide-header {
      padding: 0.75rem 0.9rem;
    }

    .guide-body {
      padding: 0.9rem;
    }
  }
</style>
