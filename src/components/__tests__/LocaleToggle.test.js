import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import LocaleToggle from '../../lib/LocaleToggle.svelte';
import { LOCALE_KEY, currentLocale, setLocale } from '../../lib/i18n.svelte.js';

afterEach(() => {
  setLocale('en');
  localStorage.removeItem(LOCALE_KEY);
});

describe('LocaleToggle', () => {
  it('shows the active language and switches the document language', async () => {
    render(LocaleToggle);

    const select = screen.getByLabelText('Language');
    expect(select.value).toBe('en');
    expect([...select.options].map((option) => option.textContent)).toEqual([
      'English',
      'Deutsch',
      'Italiano',
    ]);

    await fireEvent.change(select, { target: { value: 'de' } });

    expect(currentLocale()).toBe('de');
    expect(document.documentElement.lang).toBe('de');
    expect(screen.getByLabelText('Sprache').value).toBe('de');
  });
});
