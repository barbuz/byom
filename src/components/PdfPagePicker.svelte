<script>
  import PdfPagePreview from './PdfPagePreview.svelte';
  import { t, tp } from '../lib/i18n.svelte.js';
  import '../styles/PdfPagePicker.css';

  let {
    doc,
    name,
    pageCount,
    onconfirm,
    oncancel,
  } = $props();

  let page = $state(1);

  function goToPage(next) {
    page = Math.min(pageCount, Math.max(1, next));
  }
</script>

<div
  class="modal-backdrop"
  role="dialog"
  aria-modal="true"
  aria-labelledby="pdf-page-title"
  tabindex="-1"
  onclick={(e) => { if (e.target === e.currentTarget) oncancel(); }}
  onkeydown={(e) => { if (e.key === 'Escape') oncancel(); }}
>
  <div class="modal pdf-modal">
    <h2 id="pdf-page-title">{t('pdf.title')}</h2>
    <p class="modal-subtitle">{tp('pdf.subtitle', pageCount, { name })}</p>

    <div class="pdf-preview-frame">
      <PdfPagePreview {doc} {page} />
    </div>

    <div class="pdf-controls">
      <button class="pdf-nav" onclick={() => goToPage(page - 1)} disabled={page <= 1} aria-label={t('pdf.prev')}>
        ‹
      </button>
      <input
        class="pdf-scroll"
        type="range"
        min="1"
        max={pageCount}
        value={page}
        oninput={(e) => goToPage(Number(e.target.value))}
        aria-label={t('pdf.page')}
      />
      <button class="pdf-nav" onclick={() => goToPage(page + 1)} disabled={page >= pageCount} aria-label={t('pdf.next')}>
        ›
      </button>
    </div>

    <label class="modal-field pdf-page-field">
      {t('pdf.page')}
      <input
        type="number"
        min="1"
        max={pageCount}
        value={page}
        oninput={(e) => goToPage(Number(e.target.value))}
      />
      {t('pdf.of', { count: pageCount })}
    </label>

    <div class="modal-actions">
      <button class="menu-item" onclick={oncancel}>{t('common.cancel')}</button>
      <button class="menu-item primary" onclick={() => onconfirm(page)}>{t('pdf.importPage')}</button>
    </div>
  </div>
</div>
