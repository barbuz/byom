import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import en from '../locales/en.js';
import de from '../locales/de.js';
import itCatalog from '../locales/it.js';
import { COORDINATE_ERRORS } from './coordinates.js';
import { FIT_ERRORS } from './transforms.js';
import {
  DEFAULT_LOCALE,
  LOCALE_KEY,
  LOCALES,
  accuracyLabel,
  baseLanguage,
  currentLocale,
  errorText,
  formatAccuracy,
  formatDateParts,
  formatDistance,
  formatNumber,
  initLocale,
  intlLocale,
  isSupportedLocale,
  localeDirection,
  localeOptions,
  resolveLocale,
  setLocale,
  t,
  tp,
} from './i18n.svelte.js';

const CATALOGUES = { de, it: itCatalog };
const EXTRA_LOCALES = Object.keys(CATALOGUES);
const PLACEHOLDER = /\{(\w+)\}/g;

function placeholders(value) {
  return [...value.matchAll(PLACEHOLDER)].map((match) => match[1]).sort();
}

function sourceFiles(dir, files = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__') sourceFiles(path, files);
    } else if (entry.name.endsWith('.svelte') || entry.name.endsWith('.svelte.js')) {
      files.push(path);
    }
  }
  return files;
}

beforeEach(() => {
  setLocale(DEFAULT_LOCALE);
});

afterEach(() => {
  setLocale(DEFAULT_LOCALE);
  localStorage.removeItem(LOCALE_KEY);
});

describe('catalogues', () => {
  it('ship the same keys', () => {
    for (const [code, catalogue] of Object.entries(CATALOGUES)) {
      expect(Object.keys(catalogue).sort(), code).toEqual(Object.keys(en).sort());
    }
  });

  it('has a non-empty string for every key', () => {
    for (const [code, catalogue] of Object.entries({ en, ...CATALOGUES })) {
      for (const [key, value] of Object.entries(catalogue)) {
        expect(typeof value, `${code}: ${key}`).toBe('string');
        expect(value.trim(), `${code}: ${key}`).not.toBe('');
      }
    }
  });

  it('uses the same placeholders in every language', () => {
    for (const [code, catalogue] of Object.entries(CATALOGUES)) {
      for (const key of Object.keys(en)) {
        expect(placeholders(catalogue[key]), `${code}: ${key}`).toEqual(placeholders(en[key]));
      }
    }
  });

  it('translates every message the fitters and the parser can raise', () => {
    // English is the source text, so another language proves the mapping.
    for (const code of EXTRA_LOCALES) {
      setLocale(code);
      for (const message of [...Object.values(FIT_ERRORS), ...Object.values(COORDINATE_ERRORS)]) {
        const translated = errorText(message);
        expect(translated, `${code}: ${message}`).toBeTypeOf('string');
        expect(translated, `${code}: ${message}`).not.toBe(message);
      }
    }
  });

  it('registers one catalogue per shipped language', () => {
    for (const entry of LOCALES) {
      expect(entry.catalog, entry.code).toBeTypeOf('object');
      expect(entry.intlLocale, entry.code).toBeTypeOf('string');
    }
  });
});

describe('source usage', () => {
  const files = sourceFiles(join(process.cwd(), 'src'));

  it('only calls t() with keys that exist', () => {
    const missing = [];
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(/\bt\(\s*'([^']+)'/g)) {
        if (!(match[1] in en)) missing.push(`${file}: ${match[1]}`);
      }
      for (const match of source.matchAll(/\btp\(\s*'([^']+)'/g)) {
        if (!(`${match[1]}.one` in en)) missing.push(`${file}: ${match[1]}.one`);
        if (!(`${match[1]}.other` in en)) missing.push(`${file}: ${match[1]}.other`);
      }
    }
    expect(missing).toEqual([]);
  });

  // The check above only proves that the keys a component asks for exist. A new
  // `<p>Some copy</p>` is valid code that no key scan can see, so this sweep is
  // what makes the catalogue the single source of every visible string. It is
  // also the checklist a long-lived i18n branch needs after a rebase: anything
  // added to main as a literal shows up here.
  // `.svelte.js` runes modules have no markup; their strings are caught by the
  // key scan above and by the tests of the modules that hold them.
  const components = files.filter((file) => file.endsWith('.svelte'));
  const NON_TEXT = new Set([
    'byom', // the wordmark in the landing-page header
    'bring your own map', // its tagline
    'σ (GPS)', // a symbol, not prose, in the debug table
  ]);
  const TEXT_ATTRIBUTE = /(?:title|aria-label|placeholder|alt)\s*=\s*"([^"]*)"/g;
  const WORD = /[A-Za-z]{2,}/;

  function withoutExpressions(source) {
    let previous;
    do {
      previous = source;
      source = source.replace(/\{[^{}]*\}/g, ' ');
    } while (source !== previous);
    return source;
  }

  function markupOnly(file) {
    return withoutExpressions(
      readFileSync(file, 'utf8')
        .replace(/<script[\s\S]*?<\/script>/g, '')
        .replace(/<style[\s\S]*?<\/style>/g, '')
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/&[a-zA-Z#0-9]+;/g, ' '),
    );
  }

  it('has no untranslated text in the markup', () => {
    const untranslated = [];
    for (const file of components) {
      const source = markupOnly(file);
      for (const match of source.matchAll(TEXT_ATTRIBUTE)) {
        const value = match[1].trim();
        if (WORD.test(value) && !NON_TEXT.has(value)) {
          untranslated.push(`${file}: attribute "${value}"`);
        }
      }
      for (const match of source.matchAll(/>([^<>]+)</g)) {
        const value = match[1].replace(/\s+/g, ' ').trim();
        if (value && WORD.test(value) && !NON_TEXT.has(value)) {
          untranslated.push(`${file}: text "${value}"`);
        }
      }
    }
    expect(untranslated).toEqual([]);
  });

  it('has a key for every dynamically built key family', () => {
    // These are looked up with a template literal, so the scan above skips them.
    for (const key of [
      'theme.switchTo.light',
      'theme.switchTo.dark',
      'viewer.hint.editPoint.touch',
      'viewer.hint.editPoint.mouse',
      'viewer.hint.addPoints.touch',
      'viewer.hint.addPoints.mouse',
      'accuracy.unknown',
      'accuracy.good',
      'accuracy.fair',
      'accuracy.poor',
    ]) {
      expect(en[key], key).toBeTypeOf('string');
      expect(de[key], key).toBeTypeOf('string');
    }
  });
});

describe('lookup', () => {
  it('falls back to English, then to the key itself', () => {
    setLocale('de');
    expect(t('common.cancel')).toBe('Abbrechen');
    expect(t('not.a.key')).toBe('not.a.key');
  });

  it('interpolates named parameters', () => {
    expect(t('viewer.points.aria', { count: 3 })).toBe('Reference points (3)');
    expect(t('sheet.number', { number: 7 })).toBe('Point 7');
  });

  it('leaves a placeholder without a parameter visible', () => {
    expect(t('viewer.points.aria')).toBe('Reference points ({count})');
  });

  it('keeps a longer label intact', () => {
    setLocale('de');
    expect(t('viewer.toast.added', { number: 4 })).toBe('Punkt 4 hinzugefügt.');
  });

  it('falls back to the "other" form for a category a catalogue lacks', () => {
    // Only `one`/`other` ship; a key without plural variants shows its own key
    // rather than throwing, which is how a half-translated catalogue behaves.
    expect(tp('common.cancel', 1)).toBe('common.cancel.other');
  });

  it('picks the plural form for the locale', () => {
    expect(tp('pdf.subtitle', 1, { name: 'plan.pdf' })).toBe('plan.pdf has 1 page.');
    expect(tp('pdf.subtitle', 4, { name: 'plan.pdf' })).toBe('plan.pdf has 4 pages.');
    setLocale('de');
    expect(tp('pdf.subtitle', 1, { name: 'plan.pdf' })).toBe('plan.pdf hat 1 Seite.');
    expect(tp('pdf.subtitle', 4, { name: 'plan.pdf' })).toBe('plan.pdf hat 4 Seiten.');
  });
});

describe('resolution', () => {
  it('prefers an explicit choice', () => {
    expect(resolveLocale('de', ['en-US'])).toBe('de');
  });

  it('matches a regional browser language', () => {
    expect(resolveLocale(null, ['de-AT', 'en'])).toBe('de');
    expect(baseLanguage('de-AT')).toBe('de');
    expect(baseLanguage(null)).toBe('');
  });

  it('falls back to English for an unsupported browser language', () => {
    expect(resolveLocale(null, ['fr-CA'])).toBe('en');
    expect(resolveLocale('fr', [])).toBe('en');
  });

  it('knows which codes ship', () => {
    expect(isSupportedLocale('en')).toBe(true);
    expect(isSupportedLocale('de')).toBe(true);
    expect(isSupportedLocale('it')).toBe(true);
    expect(isSupportedLocale('de-AT')).toBe(false);
    expect(isSupportedLocale(undefined)).toBe(false);
  });

  it('matches a regional Italian tag too', () => {
    expect(resolveLocale(null, ['it-CH', 'de'])).toBe('it');
  });
});

describe('switching', () => {
  it('starts in English', () => {
    expect(currentLocale()).toBe('en');
    expect(intlLocale()).toBe('en-GB');
  });

  it('stores the choice and marks the document', () => {
    setLocale('de');
    expect(currentLocale()).toBe('de');
    expect(localStorage.getItem(LOCALE_KEY)).toBe('de');
    expect(document.documentElement.lang).toBe('de');
    expect(document.documentElement.dir).toBe('ltr');
    expect(localeDirection()).toBe('ltr');
    expect(intlLocale()).toBe('de');
  });

  it('ignores a language it does not ship', () => {
    setLocale('de');
    setLocale('fr');
    expect(currentLocale()).toBe('de');
  });

  it('resolves once at boot and repeats the document markings', () => {
    localStorage.setItem(LOCALE_KEY, 'de');
    expect(initLocale()).toBe('de');
    expect(document.documentElement.lang).toBe('de');
  });

  it('still works when storage is blocked (private mode)', async () => {
    vi.resetModules();
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    const fresh = await import('./i18n.svelte.js');
    expect(fresh.currentLocale()).toBe('en');
    expect(() => fresh.setLocale('de')).not.toThrow();
    expect(fresh.currentLocale()).toBe('de');

    setItem.mockRestore();
    getItem.mockRestore();
    document.documentElement.lang = 'en';
  });

  it('offers native names without exposing the catalogues', () => {
    expect(localeOptions()).toEqual([
      { code: 'en', name: 'English' },
      { code: 'de', name: 'Deutsch' },
      { code: 'it', name: 'Italiano' },
    ]);
  });
});

describe('formatting', () => {
  it('formats numbers and dates for the active language', () => {
    expect(formatNumber(1234.5)).toBe('1,234.5');
    setLocale('de');
    expect(formatNumber(1234.5)).toBe('1.234,5');
  });

  it('formats a calendar date from its parts', () => {
    expect(formatDateParts({ year: 2023, month: 11, day: 14 })).toBe('14 Nov 2023');
    setLocale('de');
    expect(formatDateParts({ year: 2023, month: 11, day: 14 })).toBe('14. Nov. 2023');
  });

  it('formats a distance with its unit', () => {
    expect(formatDistance(250)).toBe('250 m');
    expect(formatDistance(1500)).toBe('1.5 km');
    setLocale('de');
    expect(formatDistance(250)).toBe('250 m');
    expect(formatDistance(1500)).toBe('1,5 km');
  });

  it('formats or names an accuracy', () => {
    expect(formatAccuracy(8.4)).toBe('±8 m');
    expect(formatAccuracy(null)).toBe('Accuracy unknown');
    setLocale('de');
    expect(formatAccuracy(30.6)).toBe('±31 m');
    expect(formatAccuracy(0)).toBe('Genauigkeit unbekannt');
  });

  it('follows the Italian conventions too', () => {
    setLocale('it');
    expect(formatNumber(1234.5)).toBe('1234,5');
    expect(formatDateParts({ year: 2023, month: 11, day: 14 })).toBe('14 nov 2023');
    expect(formatDistance(1500)).toBe('1,5 km');
    expect(formatAccuracy(null)).toBe('Precisione sconosciuta');
    expect(t('sheet.here')).toBe('Sono qui');
  });

  it('names an accuracy level', () => {
    expect(accuracyLabel('fair')).toBe('Fair');
    setLocale('de');
    expect(accuracyLabel('fair')).toBe('Mittel');
  });
});

describe('errorText', () => {
  it('translates a known message', () => {
    expect(errorText(FIT_ERRORS.DISTINCT)).toBe('Reference points must be distinct');
    setLocale('de');
    expect(errorText(FIT_ERRORS.DISTINCT)).toBe('Referenzpunkte müssen verschieden sein');
    expect(errorText(COORDINATE_ERRORS.LATITUDE_RANGE)).toBe(
      'Der Breitengrad muss zwischen -90 und 90 liegen.',
    );
  });

  it('passes an unknown message through', () => {
    expect(errorText('Something unexpected')).toBe('Something unexpected');
    expect(errorText('')).toBe('');
    expect(errorText(undefined)).toBe('');
  });
});
