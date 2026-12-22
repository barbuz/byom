// Human-friendly default names for imported maps.
//
// A map's stored name starts as the picked filename, which for photos is
// usually a camera code or timestamp (`IMG_20231114_123456.jpg`) and for
// screenshots a date. This turns those into something readable without asking
// the user anything; the import prompt and the rename action let them override
// the result.

const MAX_LENGTH = 80;

const PAGE_SUFFIX = /\s*\(page\s+\d+\s*\/\s*\d+\)\s*$/i;
const KNOWN_EXTENSION = /\.(?:jpe?g|png|webp|gif|bmp|heic|heif|avif|tiff?|svg|pdf|byom|zip|jfif)$/i;
const SEPARATED_DATE = /(?<!\d)(\d{4})[-_. ](\d{2})[-_. ](\d{2})(?!\d)/;
const COMPACT_DATE = /(?<!\d)(\d{4})(\d{2})(\d{2})(?!\d)/;
const CLOCK_TIME = /\b\d{1,2}[.:-]\d{2}(?:[.:-]\d{2})?\b/g;
const COMPACT_TIME = /\b\d{6,9}\b/g;
// The lookahead keeps a word like "video" or "plans" from losing its first
// letters: a camera code is followed by a separator, a digit, or the end.
const CAMERA_PREFIX = /^(?:IMG|DSC|DSCF|DSCN|PXL|MVIMG|GOPR|VID)(?=[\s_-]|\d|$)[\s_-]*/i;
const SCAN_NUMBER = /^scan[\s_-]*0*(\d+)$/i;
const GENERIC_ONLY = /^(?:untitled|file|image|img|photo|picture|pic|download|new)[\s\d]*$/i;
const KIND_ONLY = /^(?:screenshot|screen shot|document)[\s\d]*$/i;

const DEFAULTS = {
  untitled: 'Untitled map',
  formatDate: defaultFormatDate,
  withDate: (dateText) => `Map · ${dateText}`,
};

/**
 * Derive a readable map name from an imported file's name.
 *
 * The wording and the date format are injected, so this module stays pure:
 * `MapList` passes the UI language's strings and `Intl` formatter, and the
 * defaults keep the historical English output for every other caller.
 *
 * @param {string} input - the picked filename (a path is tolerated)
 * @param {{
 *   fallbackDate?: number|string|Date|null,
 *   untitled?: string,
 *   formatDate?: (parts: {year: number, month: number, day: number}) => string,
 *   withDate?: (dateText: string) => string,
 * }} [options] - `fallbackDate` is used only when the name carries no usable
 *   information; pass `file.lastModified` so the fallback is at least as
 *   distinguishing as the file's own date.
 * @returns {string} a non-empty name
 */
export function deriveMapName(input, options = {}) {
  const labels = { ...DEFAULTS, ...options };
  const { fallbackDate = null } = options;
  const fallback = fallbackName(fallbackDate, labels);
  if (typeof input !== 'string') return fallback;

  // Take the page suffix off before looking for a directory: the suffix itself
  // contains a slash ("page 3/5"), so splitting first would truncate the name.
  const trimmedInput = input.trim();
  if (!trimmedInput) return fallback;

  const pageMatch = trimmedInput.match(PAGE_SUFFIX);
  const pageSuffix = pageMatch ? pageMatch[0].trim() : '';
  const withoutPage = pageMatch ? trimmedInput.slice(0, pageMatch.index) : trimmedInput;

  const basename = withoutPage.split(/[\\/]/).pop().trim();
  if (!basename) return withPage(fallback, pageSuffix);

  const stem = basename.replace(KNOWN_EXTENSION, '').trim();
  if (!stem) return withPage(fallback, pageSuffix);

  const dateMatch = stem.match(SEPARATED_DATE) ?? stem.match(COMPACT_DATE);
  const date = dateMatch ? readDate(dateMatch[1], dateMatch[2], dateMatch[3]) : null;

  let remainder = stem;
  if (date) {
    remainder = `${stem.slice(0, dateMatch.index)} ${stem.slice(dateMatch.index + dateMatch[0].length)}`
      .replace(CLOCK_TIME, ' ')
      .replace(COMPACT_TIME, ' ')
      .replace(/\b(?:at|am|pm)\b/gi, ' ');
  }

  remainder = tidy(remainder.replace(CAMERA_PREFIX, ' '))
    .replace(SCAN_NUMBER, (_, digits) => `Scan ${Number(digits)}`);

  let label;
  if (date) {
    const dateText = labels.formatDate(date);
    label = isJunk(remainder) ? dateText : `${remainder} · ${dateText}`;
  } else if (isJunk(remainder) || KIND_ONLY.test(remainder)) {
    label = '';
  } else {
    label = remainder;
  }

  return withPage(label ? cap(capitalise(label)) : fallback, pageSuffix);
}

function tidy(value) {
  return value
    .replace(/[_.-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isJunk(value) {
  if (!value) return true;
  if (/^\d[\d\s]*$/.test(value)) return true;
  return GENERIC_ONLY.test(value);
}

function capitalise(value) {
  if (!value || /[A-Z]/.test(value)) return value;
  return value[0].toUpperCase() + value.slice(1);
}

function cap(value, limit = MAX_LENGTH) {
  return value.length > limit ? value.slice(0, limit).trimEnd() : value;
}

function withPage(label, pageSuffix) {
  if (!pageSuffix) return cap(label);
  return `${cap(label, MAX_LENGTH - pageSuffix.length - 1)} ${pageSuffix}`;
}

function readDate(year, month, day) {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (y < 1900 || y > 2099) return null;
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) {
    return null;
  }
  return { year: y, month: m, day: d };
}

function defaultFormatDate({ year, month, day }) {
  const date = new Date(year, month - 1, day);
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

function fallbackName(fallbackDate, labels) {
  const date = readFallbackDate(fallbackDate);
  return date ? labels.withDate(labels.formatDate(date)) : labels.untitled;
}

function readFallbackDate(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number' && (!Number.isFinite(value) || value <= 0)) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() };
}
