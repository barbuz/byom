<script>
  import BARBUZ_LOCKUP from './barbuz-lockup.svg?raw';
  import { t } from './i18n.svelte.js';

  let { version = '', onReport = null } = $props();
</script>

<footer class="app-footer">
  <p class="app-footer__links">
    <a class="app-footer__brand" href="https://barbuz.github.io" aria-label={t('footer.madeByAria')}>
      <span>{t('footer.madeBy')}</span>
      <span class="app-footer__lockup" aria-hidden="true">{@html BARBUZ_LOCKUP}</span>
    </a>
    <span class="app-footer__dot" aria-hidden="true">·</span>
    <a href="https://github.com/barbuz/byom">{t('footer.source')} <span aria-hidden="true">↗</span></a>
    <span class="app-footer__dot" aria-hidden="true">·</span>
    <a href="https://donate.stripe.com/9B6eVd1madcF8Dt8yp1gs00">{t('footer.tip')} <span aria-hidden="true">↗</span></a>
    {#if onReport}
      <span class="app-footer__dot" aria-hidden="true">·</span>
      <button type="button" class="app-footer__report" onclick={onReport}>
        {t('footer.report')} <span aria-hidden="true">↗</span>
      </button>
    {/if}
  </p>
  {#if version}
    <p class="app-footer__version">v{version}</p>
  {/if}
</footer>

<style>
  .app-footer {
    margin: var(--space-16) 0 var(--space-6);
    text-align: center;
    font-family: var(--font-mono);
    font-size: 0.66rem;
    letter-spacing: 0.02em;
    color: var(--muted);
  }

  .app-footer__links {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: center;
    gap: 0.5rem;
    margin: 0;
  }

  .app-footer a {
    color: var(--muted);
    text-decoration: none;
    transition: color var(--dur-fast) var(--ease);
  }

  .app-footer a:hover,
  .app-footer__report:hover {
    color: var(--accent);
  }

  .app-footer__report {
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    color: var(--muted);
    cursor: pointer;
    transition: color var(--dur-fast) var(--ease);
  }

  .app-footer__brand {
    display: inline-flex;
    align-items: baseline;
    gap: 0.45rem;
  }

  .app-footer__lockup {
    display: inline-flex;
    align-items: center;
    color: var(--text);
  }

  .app-footer__lockup :global(svg) {
    display: block;
    width: auto;
    height: 20px;
    transform: translateY(calc(20px * 0.0686));
  }

  .app-footer__brand:hover .app-footer__lockup {
    color: var(--accent);
  }

  .app-footer__dot {
    color: var(--line);
  }

  .app-footer__version {
    margin: 0.5rem 0 0;
    font-size: 0.62rem;
    color: var(--muted);
    opacity: 0.7;
  }
</style>
