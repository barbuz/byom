/** Must match the `?app=` slug on the hub's feedback page. */
export const FEEDBACK_APP = 'byom';
export const FEEDBACK_URL = `https://barbuz.github.io/feedback/?app=${FEEDBACK_APP}`;

const ATTACHMENT_KEY = 'barbuz_feedback_attachment';

const uv = (point) => `(${point.u.toFixed(3)}, ${point.v.toFixed(3)})`;

function fixAccuracy(position) {
  if (!position) return 'none';
  return position.accuracy == null ? 'accuracy unknown' : `±${Math.round(position.accuracy)} m`;
}

/**
 * The log a report carries: what the debug screen showed, minus the coordinates.
 *
 * Latitude and longitude are the one thing left out, on purpose. They say where
 * the person reporting is standing, and a report is an email. Everything the
 * transform needs is still here: the model, its flags, the affine coefficients,
 * each reference point's place on the image and its accuracy, and the view.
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
    `GPS fix: ${fixAccuracy(s.position)}`,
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
    if (s.coefficients) {
      lines.push(`  coefficients: ${s.coefficients}`);
    }
  }

  lines.push('', `Reference points: ${s.referencePoints.length}`);
  s.referencePoints.forEach((point, index) => {
    const accuracy = point.accuracy ? `, ±${Math.round(point.accuracy)} m` : '';
    lines.push(`  ${index + 1}. image ${uv(point)}${accuracy}`);
  });

  lines.push(
    '',
    `Image: ${s.imageWidth}×${s.imageHeight}`,
    `Canvas: ${s.canvasWidth}×${s.canvasHeight}`,
    `View: scale ${s.scale.toFixed(3)}, translation (${s.translateX.toFixed(1)}, ${s.translateY.toFixed(1)}), rotation ${s.rotationDeg.toFixed(1)}°`,
    '',
    'Latitude and longitude are left out: they are where the person reporting is.',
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
