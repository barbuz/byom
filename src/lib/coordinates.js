/**
 * Parse a free-form latitude/longitude pair.
 *
 * Supported forms include decimal degrees, cardinal suffixes or prefixes, and
 * degrees/minutes/seconds, with comma, semicolon or whitespace separators:
 *
 *   44.5N 32.25W
 *   44.5, -32.25
 *   44 30 15 N 32 15 30 W
 *   44°30'15"N 32°15'30"W
 *
 * Latitude is assumed first when neither value carries a hemisphere.
 * Ambiguous input is rejected rather than guessed, so the confirmation always
 * matches what the user meant.
 */

/**
 * Failure messages. They are exported so the UI can translate one by matching
 * its exact text: the parser stays pure and never reads the UI language.
 */
export const COORDINATE_ERRORS = {
  GENERIC: 'Could not read those coordinates. Try 44.5N 32.25W or 44.5, -32.25.',
  AMBIGUOUS:
    'Coordinates are ambiguous. Add a comma or N/S/E/W to separate latitude and longitude.',
  MISSING: 'Missing coordinate.',
  ONE_HEMISPHERE: 'Use one hemisphere per coordinate.',
  TOO_MANY_PARTS: 'Too many parts in one coordinate.',
  MINUTES_SECONDS: 'Minutes and seconds must be less than 60.',
  SIGN_OR_HEMISPHERE: 'Use either a sign or N/S/E/W, not both.',
  ONE_OF_EACH: 'Use one latitude (N/S) and one longitude (E/W).',
  LATITUDE_RANGE: 'Latitude must be between -90 and 90.',
  LONGITUDE_RANGE: 'Longitude must be between -180 and 180.',
  EMPTY: 'Enter coordinates, e.g. 44.5N 32.25W.',
  INCOMPLETE: 'Enter both latitude and longitude, e.g. 44.5N 32.25W.',
};

const GENERIC_ERROR = COORDINATE_ERRORS.GENERIC;
const AMBIGUOUS_ERROR = COORDINATE_ERRORS.AMBIGUOUS;

const DEFAULT_COORDINATE_EXAMPLES = {
  placeholder: '44.50417N 32.25833W',
  signed: '44.50417, -32.25833',
  dms: '44 30 15 N 32 15 30 W',
};

function fixed(value, digits = 5) {
  const rounded = Number(value.toFixed(digits));
  return (rounded === 0 ? 0 : rounded).toFixed(digits);
}

function hemisphere(value, positive, negative) {
  return value >= 0 ? positive : negative;
}

function dmsPart(value, positive, negative) {
  const absolute = Math.abs(value);
  let degrees = Math.floor(absolute);
  let minutes = Math.floor((absolute - degrees) * 60);
  let seconds = Math.round((absolute - degrees - minutes / 60) * 360000) / 100;

  if (seconds >= 60) {
    seconds = 0;
    minutes += 1;
  }
  if (minutes >= 60) {
    minutes = 0;
    degrees += 1;
  }

  const wholeSeconds = Math.floor(seconds);
  const fraction = Math.round((seconds - wholeSeconds) * 100);
  const fractionText = fraction
    ? `.${String(fraction).padStart(2, '0').replace(/0$/, '')}`
    : '';

  return `${degrees} ${String(minutes).padStart(2, '0')} ${String(wholeSeconds).padStart(2, '0')}${fractionText} ${hemisphere(value, positive, negative)}`;
}

/**
 * Build the manual-entry placeholder and examples from a known fix.
 * Falls back to generic examples when no finite fix is available.
 *
 * @param {number} [lat]
 * @param {number} [lon]
 * @returns {{ placeholder: string, signed: string, dms: string }}
 */
export function formatCoordinateExamples(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return { ...DEFAULT_COORDINATE_EXAMPLES };
  }

  return {
    placeholder: `${fixed(Math.abs(lat))}${hemisphere(lat, 'N', 'S')} ${fixed(Math.abs(lon))}${hemisphere(lon, 'E', 'W')}`,
    signed: `${fixed(lat)}, ${fixed(lon)}`,
    dms: `${dmsPart(lat, 'N', 'S')} ${dmsPart(lon, 'E', 'W')}`,
  };
}

/**
 * Format a stored coordinate pair for the manual-entry field, so editing a
 * point starts from its current value. The output round-trips through
 * `parseCoordinatePair`. Returns an empty string for a non-finite value, which
 * leaves the field blank rather than prefilling "NaN".
 *
 * @param {number} [lat]
 * @param {number} [lon]
 * @returns {string}
 */
export function formatCoordinatePair(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return '';
  return `${fixed(lat, 6)}, ${fixed(lon, 6)}`;
}

const TOKEN_RE = /([+-]?(?:\d+(?:\.\d*)?|\.\d+))|([°'"])|([NSEWnsew])|([,;])|(\S)/g;

function tokenize(input) {
  const text = String(input ?? '')
    .replace(/[º˚]/g, '°')
    .replace(/[′’‘]/g, "'")
    .replace(/[″“”]/g, '"')
    .replace(/[–—−]/g, '-')
    .trim();

  if (!text) return { ok: true, tokens: [] };

  const tokens = [];
  TOKEN_RE.lastIndex = 0;
  let match;
  let lastIndex = 0;

  while ((match = TOKEN_RE.exec(text)) !== null) {
    const spaceBefore = match.index > lastIndex;
    lastIndex = TOKEN_RE.lastIndex;

    const [, number, symbol, hemisphere, separator, other] = match;
    if (number !== undefined) {
      tokens.push({
        type: 'number',
        value: Number(number),
        sign: number.startsWith('-') ? -1 : 1,
        signed: number.startsWith('-') || number.startsWith('+'),
        spaceBefore,
      });
    } else if (symbol !== undefined) {
      tokens.push({
        type: symbol === '°' ? 'degree' : symbol === "'" ? 'minute' : 'second',
        spaceBefore,
      });
    } else if (hemisphere !== undefined) {
      tokens.push({ type: 'hemi', value: hemisphere.toUpperCase(), spaceBefore });
    } else if (separator !== undefined) {
      tokens.push({ type: 'separator', value: separator, spaceBefore });
    } else if (other !== undefined) {
      return { ok: false, error: GENERIC_ERROR };
    }
  }

  return { ok: true, tokens };
}

function trimSeparators(tokens) {
  while (tokens[0]?.type === 'separator') tokens.shift();
  while (tokens.at(-1)?.type === 'separator') tokens.pop();
  return tokens;
}

function parseComponent(rawTokens) {
  const tokens = trimSeparators(rawTokens.slice());
  if (tokens.length === 0) return { ok: false, error: COORDINATE_ERRORS.MISSING };

  let hemisphere = null;
  if (tokens[0].type === 'hemi') {
    hemisphere = tokens[0].value;
    tokens.shift();
  }
  if (tokens.at(-1)?.type === 'hemi') {
    if (hemisphere) return { ok: false, error: COORDINATE_ERRORS.ONE_HEMISPHERE };
    hemisphere = tokens.at(-1).value;
    tokens.pop();
  }

  if (tokens.length === 0) return { ok: false, error: COORDINATE_ERRORS.MISSING };
  if (tokens.some((token) => token.type === 'hemi' || token.type === 'separator')) {
    return { ok: false, error: GENERIC_ERROR };
  }

  const units = [null, null, null];
  let nextUnit = 0;
  let firstNumber = null;

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.type !== 'number') {
      if (index === 0 || tokens[index - 1].type !== 'number') {
        return { ok: false, error: GENERIC_ERROR };
      }
      continue;
    }

    if (firstNumber === null) firstNumber = token;

    const next = tokens[index + 1];
    let unit;
    if (next?.type === 'degree') unit = 0;
    else if (next?.type === 'minute') unit = 1;
    else if (next?.type === 'second') unit = 2;
    else unit = nextUnit;

    if (unit > 2) return { ok: false, error: COORDINATE_ERRORS.TOO_MANY_PARTS };
    if (units[unit] !== null) return { ok: false, error: GENERIC_ERROR };

    units[unit] = token.value;
    nextUnit = unit + 1;
  }

  const degrees = units[0] ?? 0;
  const minutes = units[1] ?? 0;
  const seconds = units[2] ?? 0;

  if (minutes < 0 || minutes >= 60 || seconds < 0 || seconds >= 60) {
    return { ok: false, error: COORDINATE_ERRORS.MINUTES_SECONDS };
  }
  if (hemisphere && (degrees < 0 || (firstNumber.signed && firstNumber.sign < 0))) {
    return { ok: false, error: COORDINATE_ERRORS.SIGN_OR_HEMISPHERE };
  }

  const magnitude = Math.abs(degrees) + minutes / 60 + seconds / 3600;
  const sign = hemisphere
    ? hemisphere === 'S' || hemisphere === 'W'
      ? -1
      : 1
    : firstNumber.sign < 0
      ? -1
      : 1;

  return { ok: true, value: sign * magnitude, hemisphere };
}

function resolvePair(left, right) {
  const leftAxis = left.hemisphere === 'N' || left.hemisphere === 'S'
    ? 'lat'
    : left.hemisphere === 'E' || left.hemisphere === 'W'
      ? 'lon'
      : null;
  const rightAxis = right.hemisphere === 'N' || right.hemisphere === 'S'
    ? 'lat'
    : right.hemisphere === 'E' || right.hemisphere === 'W'
      ? 'lon'
      : null;

  if (leftAxis && rightAxis && leftAxis === rightAxis) {
    return { ok: false, error: COORDINATE_ERRORS.ONE_OF_EACH };
  }

  let lat;
  let lon;
  if (leftAxis === 'lat') {
    lat = left.value;
    lon = right.value;
  } else if (leftAxis === 'lon') {
    lat = right.value;
    lon = left.value;
  } else if (rightAxis === 'lat') {
    lat = right.value;
    lon = left.value;
  } else if (rightAxis === 'lon') {
    lat = left.value;
    lon = right.value;
  } else {
    lat = left.value;
    lon = right.value;
  }

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { ok: false, error: GENERIC_ERROR };
  if (lat < -90 || lat > 90) return { ok: false, error: COORDINATE_ERRORS.LATITUDE_RANGE };
  if (lon < -180 || lon > 180) return { ok: false, error: COORDINATE_ERRORS.LONGITUDE_RANGE };

  return { ok: true, lat, lon };
}

function errorPriority(error) {
  if (!error) return 0;
  if (error === GENERIC_ERROR || error === COORDINATE_ERRORS.MISSING) return 1;
  return 2;
}

function rememberError(current, error) {
  return errorPriority(error) > errorPriority(current) ? error : current;
}

function collectResults(tokens, candidates) {
  const results = new Map();
  let lastError = null;

  for (const index of candidates) {
    const left = parseComponent(tokens.slice(0, index));
    const right = parseComponent(tokens.slice(index));
    if (!left.ok || !right.ok) {
      lastError = rememberError(lastError, left.error ?? right.error);
      continue;
    }

    const resolved = resolvePair(left, right);
    if (!resolved.ok) {
      lastError = rememberError(lastError, resolved.error);
      continue;
    }

    results.set(`${resolved.lat},${resolved.lon}`, resolved);
  }

  return { results, lastError };
}

function finish(results, lastError) {
  if (results.size === 1) return results.values().next().value;
  if (results.size > 1) return { ok: false, error: AMBIGUOUS_ERROR };
  return { ok: false, error: lastError ?? GENERIC_ERROR };
}

function componentStart(tokens, index) {
  let start = index;
  while (start > 0) {
    const previous = tokens[start - 1];
    if (previous.type === 'number' || previous.type === 'degree' ||
      previous.type === 'minute' || previous.type === 'second') {
      start -= 1;
    } else {
      break;
    }
  }
  return start;
}

function lastComponentStart(tokens, index) {
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    if (tokens[cursor].type === 'degree') return cursor - 1;
  }
  return index - 1;
}

function candidateSplits(tokens) {
  const length = tokens.length;
  const inRange = (index) => index > 0 && index < length;

  const separators = tokens
    .map((token, index) => (token.type === 'separator' ? index : -1))
    .filter((index) => index >= 0);
  if (separators.length > 0) {
    return [...new Set(separators.flatMap((index) => [index, index + 1]))].filter(inRange);
  }

  const hemispheres = tokens
    .map((token, index) => (token.type === 'hemi' ? index : -1))
    .filter((index) => index >= 0);
  if (hemispheres.length > 0) {
    const splits = hemispheres.map((index) => {
      const previous = tokens[index - 1];
      const next = tokens[index + 1];
      const previousIsNumberish = previous &&
        (previous.type === 'number' || previous.type === 'degree' ||
          previous.type === 'minute' || previous.type === 'second');
      const attachesLeft = previousIsNumberish && !tokens[index].spaceBefore;
      const attachesRight = next?.type === 'number' && !next.spaceBefore;

      if (attachesLeft || (!attachesRight && previousIsNumberish)) {
        const starts = [componentStart(tokens, index), index + 1];
        // A trailing hemisphere belongs to the final coordinate, so the pair
        // boundary is the start of that coordinate, not the end of the string.
        if (index === tokens.length - 1) starts.push(lastComponentStart(tokens, index));
        return starts;
      }
      return [index];
    });
    return [...new Set(splits.flat())].filter(inRange);
  }

  const degrees = tokens
    .map((token, index) => (token.type === 'degree' ? index : -1))
    .filter((index) => index >= 0);
  if (degrees.length > 1) {
    return degrees.slice(1).map((index) => index - 1).filter(inRange);
  }

  const signed = tokens
    .map((token, index) => (token.type === 'number' && token.signed && index > 0 ? index : -1))
    .filter((index) => index >= 0);
  if (signed.length > 0) return signed;

  if (tokens.every((token) => token.type === 'number')) {
    if (length === 2) return [1];
    if (length === 4) return [2];
    if (length === 6) return [3];
    return [];
  }

  return Array.from({ length: length - 1 }, (_value, index) => index + 1);
}

/**
 * @param {string} input
 * @returns {{ ok: true, lat: number, lon: number } | { ok: false, error: string }}
 */
export function parseCoordinatePair(input) {
  const tokenized = tokenize(input);
  if (!tokenized.ok) return { ok: false, error: tokenized.error };

  const tokens = trimSeparators(tokenized.tokens);
  if (tokens.length === 0) {
    return { ok: false, error: COORDINATE_ERRORS.EMPTY };
  }
  if (tokens.length === 1) {
    return { ok: false, error: COORDINATE_ERRORS.INCOMPLETE };
  }

  const candidates = candidateSplits(tokens);
  if (candidates.length === 0) return { ok: false, error: AMBIGUOUS_ERROR };

  const { results, lastError } = collectResults(tokens, candidates);
  return finish(results, lastError);
}

