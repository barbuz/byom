<script>
  import { currentLocale, localeOptions, setLocale, t } from './i18n.svelte.js';

  // The registry is static, so the options never change at runtime.
  const options = localeOptions();
</script>

{#if options.length > 1}
  <label class="locale-toggle">
    <span class="locale-toggle__label">{t('settings.language')}</span>
    <select
      class="locale-toggle__select"
      value={currentLocale()}
      onchange={(event) => setLocale(event.currentTarget.value)}
    >
      {#each options as option (option.code)}
        <option value={option.code}>{option.name}</option>
      {/each}
    </select>
  </label>
{/if}

<style>
  .locale-toggle {
    display: flex;
    align-items: center;
  }

  /* The visible label would crowd the top bar; the select still carries the
     language name, and the hidden label names the control for screen readers. */
  .locale-toggle__label {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border: 0;
  }

  .locale-toggle__select {
    height: 1.95rem;
    padding: 0 0.4rem;
    border: 1px solid var(--line);
    border-radius: 999px;
    background: var(--surface);
    color: var(--muted);
    font-family: var(--font-body);
    font-size: 0.72rem;
    cursor: pointer;
  }

  .locale-toggle__select:hover,
  .locale-toggle__select:focus-visible {
    color: var(--accent);
    border-color: var(--accent);
  }
</style>
