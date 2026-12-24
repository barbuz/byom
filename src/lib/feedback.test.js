// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FEEDBACK_NOTE_URL,
  FEEDBACK_URL,
  WEB3FORMS_ENDPOINT,
  attachFeedbackLog,
  attachmentFilename,
  buildFeedbackMessage,
  buildMailtoReport,
  clearFeedbackAttachment,
  clipLog,
  feedbackSubject,
  formatAttachmentSize,
  formatDiagnosticLog,
  formatLibraryLog,
  getFeedbackAttachment,
  submitFeedback,
} from './feedback.js';

afterEach(() => clearFeedbackAttachment());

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

const library = {
  version: '1.4.2',
  standalone: false,
  permission: 'granted',
  position: { latitude: 51.507351, longitude: -0.127758, accuracy: 12.4 },
  maps: [
    {
      name: 'Ridge trail',
      pointCount: 3,
      imageWidth: 3024,
      imageHeight: 4032,
      areaMeters: 1_250_000,
      changedAt: Date.UTC(2026, 11, 10, 9, 30),
    },
    {
      name: 'Old scan',
      pointCount: 1,
      imageWidth: 800,
      imageHeight: 600,
      areaMeters: Infinity,
      changedAt: Date.UTC(2026, 11, 9),
    },
    { name: 'Broken image', pointCount: 0, imageWidth: null, imageHeight: null },
  ],
  lists: { near: 1, incomplete: 1, other: 1 },
  storage: { usage: 12_900_000, quota: 2_147_483_648, persisted: false },
};

describe('formatLibraryLog', () => {
  it('names the library rather than a map', () => {
    const log = formatLibraryLog(library);
    expect(log).toContain('Muaps — library log');
    expect(log).toContain('Build: v1.4.2');
    expect(log).toContain('Installed: no');
    expect(log).not.toContain('Transform');
    expect(log).not.toContain('Reference points');
  });

  it('lists every map with what the list classifies it by', () => {
    const log = formatLibraryLog(library);
    expect(log).toContain('Maps: 3');
    expect(log).toContain('1. Ridge trail · 3024×4032 · 3 points · 1.25 km² · last changed 2026-12-10');
    expect(log).toContain('2. Old scan · 800×600 · 1 point · last changed 2026-12-09');
    expect(log).toContain('3. Broken image · no image size · 0 points');
  });

  it('counts the three sections and the storage the maps live in', () => {
    const log = formatLibraryLog(library);
    expect(log).toContain('Sections: here 1 · incomplete 1 · other 1');
    expect(log).toContain('Storage: 12.3 MB used of 2.0 GB · persisted: no');
  });

  it('carries the fix, because an empty "Maps here" is the report', () => {
    const log = formatLibraryLog(library);
    expect(log).toContain('GPS fix: 51.507351, -0.127758 (±12 m)');
    expect(log).toContain('Drop the log on the feedback page');
  });

  it('omits the storage line when the browser cannot estimate it', () => {
    const log = formatLibraryLog({ ...library, storage: null });
    expect(log).not.toContain('Storage:');
  });

  it('says so when there is no fix at all', () => {
    const log = formatLibraryLog({ ...library, position: null });
    expect(log).toContain('GPS fix: none');
  });
});

describe('FEEDBACK_URL', () => {
  it('is a route in this app, so the log never leaves the origin', () => {
    expect(FEEDBACK_URL).toBe('#feedback');
  });

  it('asks for a note in the guide, and a report in the menu', () => {
    expect(FEEDBACK_NOTE_URL).toBe('#feedback/note');
  });
});

describe('attachFeedbackLog', () => {
  it('leaves nothing pending until a report is asked for', () => {
    expect(getFeedbackAttachment()).toBe(null);
  });

  it('holds the log in memory and points at the in-app page', async () => {
    const route = await attachFeedbackLog(snapshot);
    expect(route).toBe('#feedback');

    const attachment = getFeedbackAttachment();
    expect(attachment.app).toBe('muaps');
    expect(attachment.version).toBe('1.4.2');
    expect(attachment.label).toBe('diagnostic log');
    expect(attachment.text).toContain('Muaps — diagnostic log');
    expect(attachment.text).toContain('GPS fix: 51.507351, -0.127758 (±12 m)');
  });

  it('takes a label and a formatter for the library log', async () => {
    await attachFeedbackLog(library, { label: 'library log', format: formatLibraryLog });
    expect(getFeedbackAttachment().label).toBe('library log');
    expect(getFeedbackAttachment().text).toContain('Muaps — library log');
  });

  it('forgets the log once it is cleared', async () => {
    await attachFeedbackLog(snapshot);
    clearFeedbackAttachment();
    expect(getFeedbackAttachment()).toBe(null);
  });

  it('survives a browser with no permissions API', async () => {
    // The node test environment has no navigator.permissions; the log says unknown.
    await attachFeedbackLog(snapshot);
    expect(getFeedbackAttachment().text).toContain('Geolocation permission: unknown');
  });

  it('records the geolocation permission when the browser reports it', async () => {
    vi.stubGlobal('navigator', { permissions: { query: async () => ({ state: 'granted' }) } });
    await attachFeedbackLog(snapshot);
    expect(getFeedbackAttachment().text).toContain('Geolocation permission: granted');
  });

  it('says unknown when the permission query itself fails', async () => {
    vi.stubGlobal('navigator', {
      permissions: {
        query: async () => {
          throw new Error('not allowed');
        },
      },
    });
    await attachFeedbackLog(snapshot);
    expect(getFeedbackAttachment().text).toContain('Geolocation permission: unknown');
  });
});

describe('clipLog', () => {
  it('leaves a log that fits alone', () => {
    expect(clipLog('short')).toBe('short');
  });

  it('keeps the head and the tail of an oversized log', () => {
    const text = 'H'.repeat(1000) + 'M'.repeat(400_000) + 'T'.repeat(1000);
    const clipped = clipLog(text);
    expect(clipped.length).toBeLessThan(text.length);
    expect(clipped.startsWith('HHH')).toBe(true);
    expect(clipped.endsWith('TTT')).toBe(true);
    expect(clipped).toMatch(/\[\.\.\. \d+ characters clipped \.\.\.\]/);
  });
});

describe('buildFeedbackMessage', () => {
  const attachment = { app: 'muaps', version: '2026.12.59', label: 'diagnostic log', text: 'log body\n' };
  const context = ['browser: Test', 'screen: 390×844'];

  it('carries the report, the app and the log', () => {
    const message = buildFeedbackMessage({
      kind: 'bug',
      text: '  the pin landed in the sea  ',
      attachment,
      context,
    });
    expect(message).toContain('the pin landed in the sea');
    expect(message).not.toContain('  the pin');
    expect(message).toContain('app: Muaps');
    expect(message).toContain('kind: bug');
    expect(message).toContain('browser: Test');
    expect(message).toContain('--- diagnostic log (muaps 2026.12.59) ---');
    expect(message).toContain('log body');
    expect(message).toContain('--- end ---');
  });

  it('drops the log when the reader unticked it', () => {
    const message = buildFeedbackMessage({ kind: 'bug', text: 'x', attachment, includeLog: false });
    expect(message).toContain('kind: bug');
    expect(message).not.toContain('log body');
  });

  it('never carries a log with a note', () => {
    const message = buildFeedbackMessage({
      kind: 'note',
      text: 'an idea',
      attachment,
      context,
    });
    expect(message).toContain('kind: note');
    expect(message).not.toContain('browser: Test');
    expect(message).not.toContain('log body');
  });

  it('works with no log at all', () => {
    const message = buildFeedbackMessage({ kind: 'bug', text: 'x', attachment: null });
    expect(message).toContain('kind: bug');
    expect(message).not.toContain('diagnostic log');
    expect(message).not.toContain('--- end ---');
  });
});

describe('buildMailtoReport', () => {
  const subject = 'Muaps bug report';

  it('carries the log when the link stays short enough', () => {
    const report = buildMailtoReport({ subject, withLog: 'short', withoutLog: 'short' });
    expect(report.dropped).toBe(false);
    expect(report.href).toBe(
      `mailto:leo.ghignone@gmail.com?subject=${encodeURIComponent(subject)}&body=short`,
    );
    expect(report.hint).toContain('log included');
  });

  it('drops the log rather than truncating the link', () => {
    const report = buildMailtoReport({
      subject,
      withLog: 'x'.repeat(5000),
      withoutLog: 'the report',
    });
    expect(report.dropped).toBe(true);
    expect(report.href.length).toBeLessThan(2000);
    expect(decodeURIComponent(report.href)).toContain('the report');
    expect(decodeURIComponent(report.href)).toContain('attach the downloaded log file');
    expect(report.hint).toContain('attach the downloaded log');
  });
});

describe('attachment helpers', () => {
  it('names the file after the app, the label and the day', () => {
    expect(
      attachmentFilename({ app: 'muaps', label: 'library log', at: Date.UTC(2026, 11, 24) }),
    ).toBe('muaps-library-log-2026-12-24.txt');
  });

  it('falls back to sane parts when the attachment is bare', () => {
    expect(attachmentFilename({ at: Date.UTC(2026, 11, 24) })).toBe('muaps-log-2026-12-24.txt');
  });

  it('sizes the log in bytes and kilobytes', () => {
    expect(formatAttachmentSize('abc')).toBe('3 B');
    expect(formatAttachmentSize('a'.repeat(2048))).toBe('2.0 KB');
  });

  it('subjects a bug report and a note differently', () => {
    expect(feedbackSubject('bug')).toBe('Muaps bug report');
    expect(feedbackSubject('note')).toBe('Muaps feedback');
  });
});

describe('submitFeedback', () => {
  const okResponse = { ok: true, json: async () => ({ success: true }) };

  it('posts the report to Web3Forms', async () => {
    const fetchImpl = vi.fn(async () => okResponse);
    await submitFeedback(
      { subject: 'Muaps bug report', message: 'the message', email: 'a@example.com' },
      { fetchImpl },
    );

    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, options] = fetchImpl.mock.calls[0];
    expect(url).toBe(WEB3FORMS_ENDPOINT);
    expect(options.method).toBe('POST');
    const body = JSON.parse(options.body);
    expect(body.message).toBe('the message');
    expect(body.email).toBe('a@example.com');
    expect(body.subject).toBe('Muaps bug report');
    expect(body.access_key).toEqual(expect.any(String));
  });

  it('omits the email field when none was given', async () => {
    const fetchImpl = vi.fn(async () => okResponse);
    await submitFeedback({ subject: 's', message: 'm' }, { fetchImpl });
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).not.toHaveProperty('email');
  });

  it('reports the service refusing the report', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: false,
      json: async () => ({ success: false, message: 'Invalid access key' }),
    }));
    await expect(submitFeedback({ subject: 's', message: 'm' }, { fetchImpl })).rejects.toThrow(
      'Invalid access key',
    );
  });

  it('reports a 200 that did not accept it', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => ({ success: false }) }));
    await expect(submitFeedback({ subject: 's', message: 'm' }, { fetchImpl })).rejects.toThrow(
      'did not accept',
    );
  });

  it('gives up when the service does not answer', async () => {
    const fetchImpl = vi.fn(
      (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () =>
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
          );
        }),
    );
    await expect(
      submitFeedback({ subject: 's', message: 'm' }, { fetchImpl, timeoutMs: 5 }),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});
