<script>
  import { onMount, untrack } from 'svelte';
  import '../styles/MapNameDialog.css';

  let {
    title = 'Name this map',
    subtitle = '',
    initialName = '',
    confirmLabel = 'Save',
    cancelLabel = 'Cancel',
    onconfirm,
    oncancel,
  } = $props();

  // The dialog is mounted fresh for each prompt, so the initial prop is read
  // once on purpose; `untrack` documents that this is not a live binding.
  let name = $state(untrack(() => initialName));
  let input = $state(null);

  const trimmed = $derived(name.trim());
  const cancellable = $derived(Boolean(cancelLabel));

  onMount(() => {
    input?.focus();
    input?.select();
  });

  function submit() {
    if (!trimmed) return;
    onconfirm(trimmed);
  }
</script>

<div
  class="name-dialog-backdrop"
  role="dialog"
  aria-modal="true"
  aria-labelledby="name-dialog-title"
  tabindex="-1"
  onclick={(e) => { if (cancellable && e.target === e.currentTarget) oncancel(); }}
  onkeydown={(e) => { if (cancellable && e.key === 'Escape') oncancel(); }}
>
  <form
    class="name-dialog"
    onsubmit={(e) => { e.preventDefault(); submit(); }}
  >
    <h2 id="name-dialog-title">{title}</h2>
    {#if subtitle}
      <p class="name-dialog-subtitle">{subtitle}</p>
    {/if}
    <label class="name-dialog-field">
      <span>Name</span>
      <input
        bind:this={input}
        bind:value={name}
        type="text"
        maxlength="80"
        autocomplete="off"
      />
    </label>
    <div class="name-dialog-actions">
      {#if cancelLabel}
        <button type="button" onclick={oncancel}>{cancelLabel}</button>
      {/if}
      <button type="submit" class="primary" disabled={!trimmed}>{confirmLabel}</button>
    </div>
  </form>
</div>
