import { describe, expect, it } from 'vitest';
import { FEEDBACK_NOTE_URL, FEEDBACK_URL, formatDiagnosticLog } from './feedback.js';

const snapshot = {
  version: '1.4.2',
  demo: false,
  standalone: true,
  permission: 'granted',
  position: { latitude: 51.507351, longitude: -0.127758, accuracy: 12.4 },
  positionUV: { u: 0.421, v: 0.638 },
  transformType: 'affine',
  nearCollinear: false,
  folded: true,
  groundMarginSigma: 4.2,
  matrix: [0.0012, 0, 0.5, 0, -0.0011, 0.25],
  originLat: 51.5074,
  originLon: -0.1278,
  referencePoints: [
    { lat: 51.5, lon: -0.12, u: 0.1, v: 0.2, accuracy: 8 },
    { lat: 51.6, lon: -0.13, u: 0.9, v: 0.8 },
  ],
  imageWidth: 3024,
  imageHeight: 4032,
  canvasWidth: 390,
  canvasHeight: 844,
  scale: 0.184,
  translateX: -12.5,
  translateY: 40.2,
  rotationDeg: 1.5,
};

describe('formatDiagnosticLog', () => {
  it('names the build, the mode and the permission', () => {
    const log = formatDiagnosticLog(snapshot);
    expect(log).toContain('Build: v1.4.2');
    expect(log).toContain('Mode: own map');
    expect(log).toContain('Geolocation permission: granted');
  });

  it('carries the coordinates, and says how to drop them', () => {
    const log = formatDiagnosticLog(snapshot);
    expect(log).toContain('GPS fix: 51.507351, -0.127758 (±12 m)');
    expect(log).toContain('1. GPS 51.500000, -0.120000 · image (0.100, 0.200), ±8 m');
    expect(log).toContain('origin: lat 51.507400, lon -0.127800');
    expect(log).toContain('matrix: 1.200e-3, 0.000e+0, 5.000e-1, 0.000e+0, -1.100e-3, 2.500e-1');
    expect(log).toContain('Drop the log on the feedback page');
  });

  it('keeps what diagnoses a misplaced pin', () => {
    const log = formatDiagnosticLog(snapshot);
    expect(log).toContain('GPS fix on the image');
    expect(log).toContain('GPS fix on the image: (0.421, 0.638)');
    expect(log).toContain('Transform: affine');
    expect(log).toContain('folded: yes');
    expect(log).toContain('layout margin: 4.2σ');
    expect(log).toContain('Reference points: 2');
    expect(log).toContain('2. GPS 51.600000, -0.130000 · image (0.900, 0.800)');
    expect(log).toContain('Image: 3024×4032');
  });

  it('writes a point without coordinates as an image position alone', () => {
    const log = formatDiagnosticLog({
      ...snapshot,
      referencePoints: [{ u: 0.25, v: 0.75 }],
    });
    expect(log).toContain('1. image (0.250, 0.750)');
    expect(log).not.toContain('GPS 51');
  });

  it('says so when there is no fit and no fix', () => {
    const log = formatDiagnosticLog({
      ...snapshot,
      position: null,
      positionUV: null,
      transformType: null,
      matrix: null,
      referencePoints: [],
    });
    expect(log).toContain('GPS fix: none');
    expect(log).toContain('Transform: none');
    expect(log).toContain('Reference points: 0');
    expect(log).not.toContain('layout margin');
  });
});

describe('FEEDBACK_URL', () => {
  it('names the app the page asks about', () => {
    expect(FEEDBACK_URL).toBe('https://barbuz.github.io/feedback/?app=byom');
  });

  it('asks for a note in the guide, and a report in the menu', () => {
    expect(FEEDBACK_NOTE_URL).toBe('https://barbuz.github.io/feedback/?app=byom&kind=note');
  });
});
