/** Must match the `?app=` slug on the hub's feedback page. */
export const FEEDBACK_APP = 'byom';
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
    'byom — diagnostic log',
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

/**
 * Leave the log where `/feedback/` will find it. Called on the click, never on
 * load: the page only reads a log somebody has just asked it to carry.
 */
export async function writeFeedbackAttachment(snapshot) {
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
    label: 'diagnostic log',
    text: formatDiagnosticLog({ ...snapshot, permission }),
  };

  try {
    localStorage.setItem(ATTACHMENT_KEY, JSON.stringify(attachment));
  } catch {
    // Storage blocked: the report goes without a log.
  }

  return FEEDBACK_URL;
}
