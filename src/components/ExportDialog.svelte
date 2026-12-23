<script>
  import { onMount } from 'svelte';
  import Icon from '../lib/Icon.svelte';
  import '../styles/ExportDialog.css';

  let { fileName, message, onclose } = $props();

  let dialogEl = $state(null);
  // idle | copied | failed. The message is shown on screen either way, so a
  // failed copy only needs to tell the reader to select it.
  let copyState = $state('idle');

  onMount(() => dialogEl?.focus());

  async function copyMessage() {
    try {
      await navigator.clipboard.writeText(message);
      copyState = 'copied';
    } catch {
      copyState = 'failed';
    }
  }
</script>

<div
  class="export-backdrop"
  role="presentation"
  onclick={(event) => { if (event.target === event.currentTarget) onclose(); }}
>
  <div
    class="export-dialog"
    role="dialog"
    aria-modal="true"
    aria-labelledby="export-title"
    aria-describedby="export-description"
    tabindex="-1"
    bind:this={dialogEl}
    onkeydown={(event) => { if (event.key === 'Escape') onclose(); }}
  >
    <div class="export-icon" aria-hidden="true">
      <Icon name="share" size={22} />
    </div>
    <h2 id="export-title">Map exported</h2>
    <p id="export-description" class="export-lead">
      <strong>{fileName}</strong> was saved to your device. To share the map, attach
      that file to a message and send this link with it:
    </p>
    <p class="export-message">{message}</p>
    <p class="export-note">
      The link opens Muaps and asks for the file, so the other person needs both.
    </p>
    {#if copyState === 'copied'}
      <p class="export-copy-status" role="status">Message copied.</p>
    {:else if copyState === 'failed'}
      <p class="export-copy-status" role="status">
        Couldn't copy automatically. Select the message above and copy it.
      </p>
    {/if}
    <div class="export-actions">
      <button type="button" onclick={onclose}>Close</button>
      <button type="button" class="primary" onclick={copyMessage}>Copy message</button>
    </div>
  </div>
</div>
