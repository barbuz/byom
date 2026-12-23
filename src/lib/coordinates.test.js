// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { formatCoordinateExamples, formatCoordinatePair, parseCoordinatePair } from './coordinates.js';

const DMS_LAT = 44 + 30 / 60 + 15 / 3600;
const DMS_LON = -(32 + 15 / 60 + 30 / 3600);

function expectPair(input, lat, lon) {
  const result = parseCoordinatePair(input);
  expect(result.ok, `${input}: ${result.error}`).toBe(true);
  expect(result.lat).toBeCloseTo(lat, 9);
  expect(result.lon).toBeCloseTo(lon, 9);
}

function expectError(input, pattern) {
  const result = parseCoordinatePair(input);
  expect(result.ok).toBe(false);
  expect(result.error).toMatch(pattern);
}

describe('parseCoordinatePair', () => {
  it('parses signed decimal pairs', () => {
    expectPair('44.5 -32.25', 44.5, -32.25);
    expectPair('-44.5 -32.25', -44.5, -32.25);
    expectPair('+44.5 +32.25', 44.5, 32.25);
  });

  it('accepts comma, semicolon and spaced separators', () => {
    expectPair('44.5, -32.25', 44.5, -32.25);
    expectPair('44.5; -32.25', 44.5, -32.25);
    expectPair('44.5 , -32.25', 44.5, -32.25);
  });

  it('parses cardinal suffixes', () => {
    expectPair('44.5N 32.25W', 44.5, -32.25);
    expectPair('44.5 N 32.25 W', 44.5, -32.25);
    expectPair('44.5N,32.25W', 44.5, -32.25);
    expectPair('44.5n 32.25w', 44.5, -32.25);
  });

  it('parses cardinal prefixes', () => {
    expectPair('N44.5 W32.25', 44.5, -32.25);
  });

  it('uses the cardinal to assign south and east signs', () => {
    expectPair('44.5S 32.25E', -44.5, 32.25);
  });

  it('uses a single cardinal to assign the axes', () => {
    expectPair('44.5N 32.25', 44.5, 32.25);
    expectPair('44.5 32.25W', 44.5, -32.25);
    expectPair('44.5W 32.25', 32.25, -44.5);
    expectPair('44.5E 32.25', 32.25, 44.5);
    expectPair('44.5 32.25N', 32.25, 44.5);
  });

  it('parses degrees, minutes and seconds with symbols', () => {
    expectPair(`44°30'15"N 32°15'30"W`, DMS_LAT, DMS_LON);
    expectPair('44°30′15″N 32°15′30″W', DMS_LAT, DMS_LON);
    expectPair('44°30’15”N 32°15’30”W', DMS_LAT, DMS_LON);
  });

  it('parses degrees and decimal minutes', () => {
    expectPair(`44°30' 32°15'`, 44.5, 32.25);
    expectPair('44.5°N 32.25°W', 44.5, -32.25);
  });

  it('parses DMS without symbols when hemispheres separate the pair', () => {
    expectPair('44 30 15 N 32 15 30 W', DMS_LAT, DMS_LON);
  });

  it('parses numeric-only DM and DMS pairs by splitting in half', () => {
    expectPair('44 30 32 15', 44.5, 32.25);
    expectPair('44 30 15 32 15 30', DMS_LAT, -DMS_LON);
  });

  it('parses signed DMS pairs', () => {
    expectPair('44 30 -32 15', 44.5, -32.25);
  });

  it('parses minutes and seconds without degrees', () => {
    expectPair(`30' 15" N 32° 15'`, 30 / 60 + 15 / 3600, 32.25);
  });

  it('treats an unlabelled pair as latitude first', () => {
    expectPair('44.5 32.25', 44.5, 32.25);
    expectError('120 44.5', /Latitude/);
  });

  it('rejects empty input', () => {
    expectError('', /Enter coordinates/);
    expectError('   ', /Enter coordinates/);
  });

  it('rejects text that is not a coordinate', () => {
    expectError('abc', /Could not read/);
    expectError('44.5N 32.25X', /Could not read/);
    expectError('°44 32', /Could not read/);
    expectError(`' 44 32`, /Could not read/);
  });

  it('rejects two hemispheres on the same axis', () => {
    expectError('44N 32N', /one latitude/);
    expectError('44W 32W', /one latitude/);
  });

  it('rejects two hemispheres in one coordinate', () => {
    expectError('N44S 32W', /one hemisphere|Could not read/);
  });

  it('rejects out-of-range minutes and seconds', () => {
    expectError(`44°60'N 32°15'W`, /less than 60/);
    expectError(`44°30'60"N 32°15'W`, /less than 60/);
  });

  it('rejects a sign combined with a hemisphere', () => {
    expectError('44N -32W', /either a sign/);
    expectError('-44S 32W', /either a sign/);
  });

  it('rejects out-of-range latitude and longitude', () => {
    expectError('91 32', /Latitude/);
    expectError('44 181', /Longitude/);
  });

  it('rejects ambiguous input rather than guessing', () => {
    expectError('44 30 32.25', /ambiguous/);
    expectError('44 30 32', /ambiguous/);
    expectError('44 30 15 32 15', /ambiguous/);
    expectError('44 30 15 32 15 30 45', /ambiguous/);
    expectError('44, 30, 32, 15', /ambiguous|Could not read/);
  });

  it('rejects a single coordinate', () => {
    expectError('44.5', /Enter both latitude and longitude/);
    expectError('N', /Enter both latitude and longitude/);
    expectError(',', /Enter coordinates/);
  });

  it('rejects too many parts in one coordinate', () => {
    expectError(`44°30'15"20 32°`, /Too many parts/);
  });
});

describe('formatCoordinateExamples', () => {
  const generic = {
    placeholder: '44.50417N 32.25833W',
    signed: '44.50417, -32.25833',
    dms: '44 30 15 N 32 15 30 W',
  };

  it('falls back to generic examples without a finite fix', () => {
    expect(formatCoordinateExamples(null, null)).toEqual(generic);
    expect(formatCoordinateExamples(undefined, undefined)).toEqual(generic);
    expect(formatCoordinateExamples(44.5, NaN)).toEqual(generic);
  });

  it('formats a northern/western fix with five decimals and DMS seconds', () => {
    expect(formatCoordinateExamples(40.7128, -74.006)).toEqual({
      placeholder: '40.71280N 74.00600W',
      signed: '40.71280, -74.00600',
      dms: '40 42 46.08 N 74 00 21.6 W',
    });
  });

  it('formats southern/eastern hemispheres', () => {
    expect(formatCoordinateExamples(-33.8688, 151.2093)).toEqual({
      placeholder: '33.86880S 151.20930E',
      signed: '-33.86880, 151.20930',
      dms: '33 52 07.68 S 151 12 33.48 E',
    });
  });

  it('carries DMS rounding into the next minute and degree', () => {
    expect(formatCoordinateExamples(44.999999, -32.999999)).toEqual({
      placeholder: '45.00000N 33.00000W',
      signed: '45.00000, -33.00000',
      dms: '45 00 00 N 33 00 00 W',
    });
  });

  it('normalises a negative zero in the signed example', () => {
    expect(formatCoordinateExamples(-0.000001, 0.000001)).toEqual({
      placeholder: '0.00000S 0.00000E',
      signed: '0.00000, 0.00000',
      dms: '0 00 00 S 0 00 00 E',
    });
  });

  it('generates a DMS example that parses back to the same point', () => {
    const examples = formatCoordinateExamples(40.7128, -74.006);
    const parsed = parseCoordinatePair(examples.dms);
    expect(parsed.ok).toBe(true);
    expect(parsed.lat).toBeCloseTo(40.7128, 5);
    expect(parsed.lon).toBeCloseTo(-74.006, 5);
  });
});

describe('formatCoordinatePair', () => {
  it('formats a pair that parses back to the same point', () => {
    const text = formatCoordinatePair(40.7128, -74.006);
    expect(text).toBe('40.712800, -74.006000');

    const parsed = parseCoordinatePair(text);
    expect(parsed.ok).toBe(true);
    expect(parsed.lat).toBeCloseTo(40.7128, 6);
    expect(parsed.lon).toBeCloseTo(-74.006, 6);
  });

  it('keeps an out-of-range value visible so the error can explain it', () => {
    const text = formatCoordinatePair(95, -72);
    expect(text).toBe('95.000000, -72.000000');

    const parsed = parseCoordinatePair(text);
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toMatch(/latitude/i);
  });

  it('normalises a negative zero', () => {
    expect(formatCoordinatePair(-0, 0)).toBe('0.000000, 0.000000');
  });

  it('returns an empty string for a missing value', () => {
    expect(formatCoordinatePair(null, -72)).toBe('');
    expect(formatCoordinatePair(41, undefined)).toBe('');
    expect(formatCoordinatePair(NaN, NaN)).toBe('');
  });
});
