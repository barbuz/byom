/** Must match the `?app=` slug on the hub's feedback page. */
export const FEEDBACK_APP = 'muaps';
export const FEEDBACK_URL = `https://barbuz.github.io/feedback/?app=${FEEDBACK_APP}`;

/** The same page asking for something rather than reporting a fault: no log. */
export const FEEDBACK_NOTE_URL = `${FEEDBACK_URL}&kind=note`;

const ATTACHMENT_KEY = 'barbuz_feedback_attachment';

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

/**
 * Leave the log where `/feedback/` will find it. Called on the click, never on
 * load: the page only reads a log somebody has just asked it to carry.
 */
export async function writeFeedbackAttachment(
  snapshot,
  { label = 'diagnostic log', format = formatDiagnosticLog } = {},
) {
  let permission = null;
  try {
    permission = (await navigator.permissions?.query({ name: 'geolocation' }))?.state ?? null;
  } catch {
    // Older browsers have no permissions API; the log says "unknown".
  }

  const attachment = {
    app: FEEDBACK_APP,
    at: Date.now(),
    version: snapshot.version,
    label,
    text: format({ ...snapshot, permission }),
  };

  try {
    localStorage.setItem(ATTACHMENT_KEY, JSON.stringify(attachment));
  } catch {
    // Storage blocked: the report goes without a log.
  }

  return FEEDBACK_URL;
}
