<script>
  import { onMount } from 'svelte';
  import {
    initInstallPrompt,
    getInstallState,
    subscribeInstall,
    promptInstall,
    dismissInstall,
  } from '../lib/install.js';

  let state = $state(getInstallState());

  onMount(() => {
    initInstallPrompt();
    const refresh = () => {
      state = getInstallState();
    };
    refresh();
    return subscribeInstall(refresh);
  });

  const visible = $derived(
    !state.standalone && !state.dismissed && (state.canPrompt || state.isIos),
  );
</script>

{#if visible}
  <div class="install-prompt" role="region" aria-label="Install Muaps">
    <div class="install-prompt__copy">
      {#if state.canPrompt}
        <p><strong>Install Muaps</strong> to keep your maps on this device and use them offline.</p>
      {:else}
        <p><strong>Install Muaps</strong> to keep your saved maps: tap Share, then <strong>Add to Home Screen</strong>.</p>
      {/if}
    </div>
    {#if state.canPrompt}
      <button type="button" class="install-prompt__action" onclick={promptInstall}>
        Install
      </button>
    {/if}
    <button
      type="button"
      class="install-prompt__dismiss"
      aria-label="Dismiss install prompt"
      onclick={dismissInstall}
    >
      ×
    </button>
  </div>
{/if}

<style>
  .install-prompt {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--space-3);
    margin-bottom: var(--space-5);
    padding: var(--space-3) var(--space-4);
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 10px;
    color: var(--text);
    font-size: 0.82rem;
    line-height: 1.4;
  }

  .install-prompt__copy {
    flex: 1 1 16rem;
    min-width: 0;
  }

  .install-prompt__copy p {
    margin: 0;
  }

  .install-prompt__action {
    padding: 0.45rem 0.9rem;
    border: 0;
    border-radius: 7px;
    background: var(--accent);
    color: var(--accent-ink);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }

  .install-prompt__action:hover {
    filter: brightness(1.08);
  }

  .install-prompt__dismiss {
    padding: 0 0.25rem;
    border: 0;
    background: transparent;
    color: var(--muted);
    font-size: 1.25rem;
    line-height: 1;
    cursor: pointer;
  }

  .install-prompt__dismiss:hover {
    color: var(--text);
  }
</style>
