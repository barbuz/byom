/**
 * Feedback lives in this app, not on the barbuz hub.
 *
 * The log is handed over in memory, not through `localStorage`: the page is a
 * hash route in the same document, so nothing has to survive a navigation and
 * nothing is left behind on disk if the report is never sent.
 */

export const FEEDBACK_APP = 'Muaps';
export const FEEDBACK_URL = '#feedback';
/** The same page asking for something rather than reporting a fault. */
export const FEEDBACK_NOTE_URL = '#feedback/note';

export const FEEDBACK_EMAIL = 'leo.ghignone@gmail.com';

/** Web3Forms delivers the form. The key is public by design: it ships in the page. */
export const WEB3FORMS_ENDPOINT = 'https://api.web3forms.com/submit';
const WEB3FORMS_ACCESS_KEY = '868bb2b9-162b-4a76-a19d-d89b515b9b49';

const MAX_MAILTO_CHARS = 1800;
const MAILTO_DROPPED_NOTE =
  '[the log was too long to put in this link: attach the downloaded log file before sending]';

// A point-heavy map can make the log long; the inbox only needs the head and
// the tail to see what went wrong.
const MAX_LOG_CHARS = 256 * 1024;
const LOG_HEAD_CHARS = 4 * 1024;

const uv = (point) => `(${point.u.toFixed(3)}, ${point.v.toFixed(3)})`;

const hasGPS = (point) => Number.isFinite(point?.lat) && Number.isFinite(point?.lon);

const gps = (point) => `${point.lat.toFixed(6)}, ${point.lon.toFixed(6)}`;

function fixLine(position) {
  if (!position) return 'none';
  const accuracy = position.accuracy == null ? 'accuracy unknown' : `±${Math.round(position.accuracy)} m`;
  const place = `${position.latitude.toFixed(6)}, ${position.longitude.toFixed(6)}`;
  return `${place} (${accuracy})`;
}

/**
 * The log a report carries: the whole debug screen, coordinates included.
 *
 * Latitude and longitude say where the person reporting is standing, so they
 * are the reader's call rather than ours: the feedback page shows this log in
 * full, previews it, and drops it in one click. A log that cannot say where a
 * pin landed cannot diagnose a pin that landed wrong.
 */
export function formatDiagnosticLog(snapshot) {
  const s = snapshot;
  const lines = [
    'Muaps — diagnostic log',
    `Build: v${s.version}`,
    `Mode: ${s.demo ? 'demo map' : 'own map'}`,
    `Installed: ${s.standalone ? 'yes' : 'no'}`,
    `Geolocation permission: ${s.permission ?? 'unknown'}`,
    '',
    `GPS fix: ${fixLine(s.position)}`,
  ];

  if (s.positionUV) {
    lines.push(`GPS fix on the image: ${uv(s.positionUV)}`);
  }

  lines.push('', `Transform: ${s.transformType ?? 'none'}`);
  if (s.transformType) {
    lines.push(`  near-collinear: ${s.nearCollinear ? 'yes' : 'no'}`);
    lines.push(`  folded: ${s.folded ? 'yes' : 'no'}`);
    lines.push(
      `  layout margin: ${s.groundMarginSigma == null ? 'n/a' : `${s.groundMarginSigma.toFixed(1)}σ`}`,
    );
    if (s.matrix) {
      lines.push(`  matrix: ${s.matrix.map((n) => Number(n).toExponential(3)).join(', ')}`);
    }
    if (Number.isFinite(s.originLat) && Number.isFinite(s.originLon)) {
      lines.push(`  origin: lat ${s.originLat.toFixed(6)}, lon ${s.originLon.toFixed(6)}`);
    }
  }

  lines.push('', `Reference points: ${s.referencePoints.length}`);
  s.referencePoints.forEach((point, index) => {
    const accuracy = point.accuracy ? `, ±${Math.round(point.accuracy)} m` : '';
    const place = hasGPS(point) ? `GPS ${gps(point)} · ` : '';
    lines.push(`  ${index + 1}. ${place}image ${uv(point)}${accuracy}`);
  });

  lines.push(
    '',
    `Image: ${s.imageWidth}×${s.imageHeight}`,
    `Canvas: ${s.canvasWidth}×${s.canvasHeight}`,
    `View: scale ${s.scale.toFixed(3)}, translation (${s.translateX.toFixed(1)}, ${s.translateY.toFixed(1)}), rotation ${s.rotationDeg.toFixed(1)}°`,
    '',
    'Coordinates are in here. Drop the log on the feedback page if that is more',
    'than you want to send.',
    '',
  );

  return lines.join('\n');
}

const formatBytes = (bytes) => {
  if (!Number.isFinite(bytes)) return 'unknown';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 100 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
};

const formatArea = (squareMeters) => {
  if (!Number.isFinite(squareMeters)) return null;
  if (squareMeters >= 1e6) return `${(squareMeters / 1e6).toFixed(2)} km²`;
  return `${Math.round(squareMeters)} m²`;
};

const formatDay = (timestamp) =>
  Number.isFinite(timestamp) && timestamp > 0 ? new Date(timestamp).toISOString().slice(0, 10) : null;

const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;

/**
 * The log the map list carries: no open map, so nothing about a transform.
 *
 * The list's own work is what goes wrong here — a map missing from "Maps here",
 * a section that will not sort, storage that filled up — so the log is the
 * library as the list sees it: every map with its point count and footprint,
 * the three section counts, and the storage the maps live in.
 */
export function formatLibraryLog(snapshot) {
  const s = snapshot;
  const lines = [
    'Muaps — library log',
    `Build: v${s.version}`,
    `Installed: ${s.standalone ? 'yes' : 'no'}`,
    `Geolocation permission: ${s.permission ?? 'unknown'}`,
    '',
    `GPS fix: ${fixLine(s.position)}`,
    '',
    `Maps: ${s.maps.length}`,
  ];

  s.maps.forEach((map, index) => {
    const size =
      map.imageWidth > 0 && map.imageHeight > 0
        ? `${map.imageWidth}×${map.imageHeight}`
        : 'no image size';
    const area = formatArea(map.areaMeters);
    const day = formatDay(map.changedAt);
    const parts = [size, plural(map.pointCount, 'point'), area, day && `last changed ${day}`];
    lines.push(`  ${index + 1}. ${map.name} · ${parts.filter(Boolean).join(' · ')}`);
  });

  if (s.lists) {
    lines.push(
      '',
      `Sections: here ${s.lists.near} · incomplete ${s.lists.incomplete} · other ${s.lists.other}`,
    );
  }

  if (s.storage) {
    const persisted =
      s.storage.persisted == null ? 'unknown' : s.storage.persisted ? 'yes' : 'no';
    lines.push(
      `Storage: ${formatBytes(s.storage.usage)} used of ${formatBytes(s.storage.quota)} · persisted: ${persisted}`,
    );
  }

  lines.push(
    '',
    'Coordinates are in here. Drop the log on the feedback page if that is more',
    'than you want to send.',
    '',
  );

  return lines.join('\n');
}

/** Keep the head and the tail of an oversized log, and say what was cut. */
export function clipLog(text) {
  if (text.length <= MAX_LOG_CHARS) return text;
  const tail = text.slice(text.length - (MAX_LOG_CHARS - LOG_HEAD_CHARS - 64));
  const clipped = text.length - LOG_HEAD_CHARS - tail.length;
  return `${text.slice(0, LOG_HEAD_CHARS)}\n[... ${clipped} characters clipped ...]\n${tail}`;
}

/** The attachment waiting for the feedback page, if a report was just asked for. */
let pendingAttachment = null;

export function getFeedbackAttachment() {
  return pendingAttachment;
}

export function clearFeedbackAttachment() {
  pendingAttachment = null;
}

/**
 * Prepare the log for the feedback page and return the route that shows it.
 * Called on the click, never on load: the page only carries a log somebody has
 * just asked it to carry.
 */
export async function attachFeedbackLog(
  snapshot,
  { label = 'diagnostic log', format = formatDiagnosticLog } = {},
) {
  let permission = null;
  try {
    permission = (await navigator.permissions?.query({ name: 'geolocation' }))?.state ?? null;
  } catch {
    // Older browsers have no permissions API; the log says "unknown".
  }

  pendingAttachment = {
    app: 'muaps',
    at: Date.now(),
    version: snapshot.version,
    label,
    text: clipLog(format({ ...snapshot, permission })),
  };

  return FEEDBACK_URL;
}

export const feedbackSubject = (kind) =>
  `${FEEDBACK_APP} ${kind === 'bug' ? 'bug report' : 'feedback'}`;

/**
 * The text that travels: what the person wrote, then what identifies the app,
 * then (for a bug) the log. The shape is the hub form's, so reports from this
 * page read like the ones it used to receive.
 */
export function buildFeedbackMessage({
  kind,
  text,
  attachment = null,
  includeLog = true,
  context = null,
}) {
  const lines = [`app: ${FEEDBACK_APP}`, `kind: ${kind === 'bug' ? 'bug' : 'note'}`];
  if (kind === 'bug' && context?.length) lines.push(...context);

  let message = `${text.trim()}\n\n-----\n\n${lines.join('\n')}`;
  if (kind === 'bug' && includeLog && attachment) {
    const meta = [attachment.app, attachment.version].filter(Boolean).join(' ');
    message += `\n\n--- ${attachment.label}${meta ? ` (${meta})` : ''} ---\n${attachment.text.trim()}\n--- end ---`;
  }
  return `${message}\n`;
}

/**
 * A `mailto:` link is the fallback when the form service cannot be reached. A
 * link that carries a long log is truncated by mail clients, so drop the log
 * from the link instead and say so.
 */
export function buildMailtoReport({ subject, withLog, withoutLog }) {
  const href = (body) =>
    `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  const full = href(withLog);
  if (full.length <= MAX_MAILTO_CHARS) {
    return {
      href: full,
      dropped: false,
      hint: 'The link carries what you filled in above, the log included.',
    };
  }
  return {
    href: href(`${withoutLog}\n${MAILTO_DROPPED_NOTE}\n`),
    dropped: true,
    hint: 'This link carries what you filled in above; attach the downloaded log before sending.',
  };
}

export function formatAttachmentSize(text) {
  const bytes = new TextEncoder().encode(text).length;
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

const slug = (value) =>
  String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export function attachmentFilename(attachment) {
  const day = new Date(attachment.at).toISOString().slice(0, 10);
  return [slug(attachment.app) || 'muaps', slug(attachment.label) || 'log', day].join('-') + '.txt';
}

/**
 * Send the report through Web3Forms, the same endpoint the hub form uses. The
 * service answers `{ success: true }`; anything else is an error the page shows
 * instead of pretending the report went.
 */
export async function submitFeedback(
  { subject, message, email = '' },
  { fetchImpl = globalThis.fetch, timeoutMs = 15000 } = {},
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const body = {
      access_key: WEB3FORMS_ACCESS_KEY,
      subject,
      from_name: 'Muaps feedback',
      botcheck: false,
      message,
    };
    if (email) body.email = email;

    const response = await fetchImpl(WEB3FORMS_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) {
      throw new Error(data.message || 'The form service did not accept the report.');
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}
