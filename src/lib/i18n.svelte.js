/**
 * UI language: one reactive locale, one flat catalogue per language, and the
 * formatting helpers that depend on it.
 *
 * This is a `.svelte.js` module because `current` is a rune: a component that
 * calls `t()` reads it, so every visible string re-renders when the language
 * changes. Calls from plain callbacks (an `alert`, a toast built before an
 * await) read the same value without creating a dependency.
 *
 * Parametrised values are trusted, not user input: `{@html}` is only used for
 * catalogue prose (guide, install prompt), whose params are fixed URLs. A
 * filename or other user text goes through a plain `t()` value, never HTML.
 */
import en from '../locales/en.js';
import de from '../locales/de.js';
import it from '../locales/it.js';
import { COORDINATE_ERRORS } from './coordinates.js';
import { FIT_ERRORS } from './transforms.js';

export const DEFAULT_LOCALE = 'en';
export const LOCALE_KEY = 'byom:locale';

/** Every shipped language. `dir` defaults to ltr; add a new file, then one line here. */
export const LOCALES = [
  // `intlLocale` is what Intl uses for numbers and dates. English is en-GB so
  // a derived map name keeps its day-first order ("14 Nov 2023"), which is the
  // form the stored names already have.
  { code: 'en', name: 'English', catalog: en, dir: 'ltr', intlLocale: 'en-GB' },
  { code: 'de', name: 'Deutsch', catalog: de, dir: 'ltr', intlLocale: 'de' },
  { code: 'it', name: 'Italiano', catalog: it, dir: 'ltr', intlLocale: 'it' },
];

const CATALOGS = new Map(LOCALES.map((entry) => [entry.code, entry.catalog]));
const DIRECTIONS = new Map(LOCALES.map((entry) => [entry.code, entry.dir]));
const INTL_LOCALES = new Map(LOCALES.map((entry) => [entry.code, entry.intlLocale]));

/** Language facts the parser and the fitter still speak English about. */
const ERROR_KEYS = new Map([
  [COORDINATE_ERRORS.GENERIC, 'coords.error.generic'],
  [COORDINATE_ERRORS.MISSING, 'coords.error.missing'],
  [COORDINATE_ERRORS.ONE_HEMISPHERE, 'coords.error.oneHemisphere'],
  [COORDINATE_ERRORS.TOO_MANY_PARTS, 'coords.error.tooManyParts'],
  [COORDINATE_ERRORS.MINUTES_SECONDS, 'coords.error.minutesSeconds'],
  [COORDINATE_ERRORS.SIGN_OR_HEMISPHERE, 'coords.error.signOrHemisphere'],
  [COORDINATE_ERRORS.ONE_OF_EACH, 'coords.error.oneOfEach'],
  [COORDINATE_ERRORS.LATITUDE_RANGE, 'coords.error.latitudeRange'],
  [COORDINATE_ERRORS.LONGITUDE_RANGE, 'coords.error.longitudeRange'],
  [COORDINATE_ERRORS.AMBIGUOUS, 'coords.error.ambiguous'],
  [COORDINATE_ERRORS.EMPTY, 'coords.error.empty'],
  [COORDINATE_ERRORS.INCOMPLETE, 'coords.error.incomplete'],
  [FIT_ERRORS.NO_ORIGIN, 'fit.noOrigin'],
  [FIT_ERRORS.NON_FINITE, 'fit.nonFinite'],
  [FIT_ERRORS.NEED_TWO, 'fit.needTwo'],
  [FIT_ERRORS.NEED_THREE_AFFINE, 'fit.needThree'],
  [FIT_ERRORS.NEED_THREE, 'fit.needThreeGeneric'],
  [FIT_ERRORS.NEED_FOUR_MLS, 'fit.needFour'],
  [FIT_ERRORS.DISTINCT, 'fit.distinct'],
  [FIT_ERRORS.COLLINEAR, 'fit.collinear'],
  [FIT_ERRORS.SINGULAR, 'fit.singular'],
]);

const pluralRules = new Map();
const numberFormats = new Map();
const dateFormats = new Map();

export function isSupportedLocale(code) {
  return CATALOGS.has(code);
}

/** `de-AT` → `de`, so a regional tag still matches a shipped language. */
export function baseLanguage(tag) {
  return String(tag ?? '').toLowerCase().split('-')[0];
}

/**
 * An explicit choice outranks the browser; otherwise the first preferred
 * language BYOM ships wins, and English is the floor.
 */
export function resolveLocale(stored, languages = []) {
  if (isSupportedLocale(stored)) return stored;
  for (const tag of languages) {
    const base = baseLanguage(tag);
    if (isSupportedLocale(base)) return base;
  }
  return DEFAULT_LOCALE;
}

function readStored() {
  try {
    return localStorage.getItem(LOCALE_KEY);
  } catch {
    return null;
  }
}

function preferredLanguages() {
  if (typeof navigator === 'undefined') return [];
  const { languages, language } = navigator;
  return Array.isArray(languages) && languages.length > 0 ? languages : [language];
}

let current = $state(resolveLocale(readStored(), preferredLanguages()));

/** The active language code. Reading this inside a component tracks it. */
export function currentLocale() {
  return current;
}

export function localeDirection(code = current) {
  return DIRECTIONS.get(code) ?? 'ltr';
}

/** The tag Intl should use for a shipped language. */
export function intlLocale(code = current) {
  return INTL_LOCALES.get(code) ?? code;
}

function apply(code) {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = code;
  document.documentElement.dir = localeDirection(code);
}

function persist(code) {
  try {
    localStorage.setItem(LOCALE_KEY, code);
  } catch {
    /* storage unavailable */
  }
}

let initialized = false;

/** Resolve once at boot and mirror the choice onto `<html lang>` and `dir`. */
export function initLocale() {
  if (initialized) return current;
  initialized = true;
  current = resolveLocale(readStored(), preferredLanguages());
  apply(current);
  return current;
}

export function setLocale(code) {
  if (!isSupportedLocale(code)) return;
  current = code;
  apply(code);
  persist(code);
}

/** The switcher's data: no catalogues, just code and native name. */
export function localeOptions() {
  return LOCALES.map(({ code, name }) => ({ code, name }));
}

function interpolate(template, params) {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name) =>
    Object.hasOwn(params, name) ? String(params[name]) : match,
  );
}

/**
 * Look a string up in the active catalogue, then English, then the key itself
 * (a visible, greppable signal that a key is missing from the translation).
 */
export function t(key, params) {
  const catalog = CATALOGS.get(current);
  const template = catalog?.[key] ?? en[key] ?? key;
  return interpolate(template, params);
}

function pluralRule(count, code) {
  let rules = pluralRules.get(code);
  if (!rules) {
    rules = new Intl.PluralRules(intlLocale(code));
    pluralRules.set(code, rules);
  }
  return rules.select(count);
}

/** `tp('pdf.subtitle', n, { name })` → `pdf.subtitle.one` / `.other`. */
export function tp(keyBase, count, params) {
  const rule = pluralRule(count, current);
  const key = `${keyBase}.${rule}`;
  const catalog = CATALOGS.get(current);
  if (catalog?.[key] === undefined && en[key] === undefined) {
    return t(`${keyBase}.other`, { ...params, count });
  }
  return t(key, { ...params, count });
}

export function formatNumber(value, options) {
  const cacheKey = `${current}|${JSON.stringify(options ?? null)}`;
  let formatter = numberFormats.get(cacheKey);
  if (!formatter) {
    formatter = new Intl.NumberFormat(intlLocale(current), options);
    numberFormats.set(cacheKey, formatter);
  }
  return formatter.format(value);
}

export function formatDate(value, options) {
  const cacheKey = `${current}|${JSON.stringify(options ?? null)}`;
  let formatter = dateFormats.get(cacheKey);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(intlLocale(current), options);
    dateFormats.set(cacheKey, formatter);
  }
  return formatter.format(value);
}

/**
 * Format a calendar date built from its parts, avoiding a timezone shift from
 * a `Date` at local midnight. Used for the default name of an imported map.
 */
export function formatDateParts({ year, month, day }) {
  return formatDate(new Date(year, month - 1, day), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * A distance with its unit, e.g. `250 m` or `1.2 km` (the decimal mark follows
 * the locale). The unit word is the catalogue's, so a language that spells
 * "metres" out can.
 */
export function formatDistance(meters) {
  if (!Number.isFinite(meters)) return '';
  if (meters < 1000) {
    return `${formatNumber(Math.round(meters), { maximumFractionDigits: 0 })} ${t('unit.metre')}`;
  }
  const kilometres = formatNumber(meters / 1000, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return `${kilometres} ${t('unit.kilometre')}`;
}

export function formatAccuracy(accuracy) {
  if (!Number.isFinite(accuracy) || accuracy <= 0) return t('accuracy.unknown');
  return t('accuracy.value', {
    value: formatNumber(Math.round(accuracy), { maximumFractionDigits: 0 }),
  });
}

export function accuracyLabel(level) {
  return t(`accuracy.${level}`);
}

/**
 * Fitter and parser failures are thrown as English messages, because those
 * modules are pure and must not depend on the UI language. This maps the ones
 * a user can see onto the catalogue; anything unmapped is shown as-is (a
 * genuinely unexpected failure is worth seeing in full).
 */
export function errorText(message) {
  if (typeof message !== 'string') return '';
  const key = ERROR_KEYS.get(message);
  return key ? t(key) : message;
}
