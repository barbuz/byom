// PDF import: rasterise one page to a PNG blob so every downstream path
// (thumbnail, georeferencing, IndexedDB storage, the viewer) can treat a PDF
// exactly like a photo. Nothing else in the app learns about PDFs.

// Long-edge cap for the rendered page. Maps need to stay legible when placing
// reference points, but rendering a full A0 sheet at 1:1 would exhaust canvas
// memory on phones.
export const MAX_RENDER_DIMENSION = 3000;

// Long-edge cap for the page picker's preview: sharp enough to read a page and
// confirm it is the right one, below the import cap so a drag across a long
// document stays responsive.
export const PREVIEW_DIMENSION = 1400;

let pdfjsPromise = null;

/**
 * Raised when PDF.js or its worker cannot be fetched. The service worker
 * prewarms both at install and retries on later launches, so this means that
 * download has not completed and the network is unreachable now.
 */
export class PdfReaderUnavailableError extends Error {
  constructor(cause) {
    super('The PDF reader could not be loaded');
    this.name = 'PdfReaderUnavailableError';
    this.cause = cause;
  }
}

// PDF.js falls back to loading its worker on the main thread when the Worker
// cannot be created; both failures surface through this message. With the PDF
// bytes passed as `data`, the worker script is the only thing getDocument
// fetches over the network.
const WORKER_LOAD_FAILURE = /Setting up fake worker failed|Cannot load script at/i;

export function isPdfFile(file) {
  const name = file?.name?.toLowerCase() ?? '';
  return file?.type === 'application/pdf' || name.endsWith('.pdf');
}

/**
 * Load PDF.js on demand and point it at the bundled worker. The dynamic import
 * keeps the parser out of the initial shell, and resolving the worker through
 * Vite emits and cache-busts it with the rest of the build.
 */
export function getPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist')
      .then((pdfjs) => {
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          'pdfjs-dist/build/pdf.worker.min.mjs',
          import.meta.url,
        ).toString();
        return pdfjs;
      })
      .catch((error) => {
        // A rejected import must not be cached: after reconnecting, the next
        // PDF import has to be able to fetch the chunk again.
        pdfjsPromise = null;
        throw new PdfReaderUnavailableError(error);
      });
  }
  return pdfjsPromise;
}

export async function loadPdf(file) {
  const pdfjs = await getPdfjs();
  const data = new Uint8Array(await file.arrayBuffer());
  try {
    return await pdfjs.getDocument({ data }).promise;
  } catch (error) {
    if (WORKER_LOAD_FAILURE.test(error?.message ?? '')) {
      throw new PdfReaderUnavailableError(error);
    }
    throw error;
  }
}

// Scale that keeps the page's long edge within `maxEdge`. Pages already smaller
// than the cap are left at 1 so a small map is not upscaled into a blurry mess.
export function pageRenderScale(viewport, maxEdge = MAX_RENDER_DIMENSION) {
  const longEdge = Math.max(viewport.width, viewport.height);
  if (!Number.isFinite(longEdge) || longEdge <= 0) return 1;
  return Math.min(1, maxEdge / longEdge);
}

/**
 * Rasterise `pageNumber` onto an existing canvas, sized to `maxEdge` on its long
 * edge. Returns the task object PDF.js exposes so a caller can `cancel()` a
 * render that a newer one has superseded; cancelling rejects with
 * `RenderingCancelledException`, which callers should treat as "ignore me".
 *
 * PDF.js forbids a canvas being used by two renders at once and rejects with
 * "Cannot use the same canvas during multiple render() operations" otherwise,
 * so a caller reusing one canvas must `cancel()` the previous task first.
 * `cancel()` frees the canvas synchronously; the rejected promise settles later.
 */
export async function renderPdfPageToCanvas(doc, pageNumber, canvas, {
  maxEdge = MAX_RENDER_DIMENSION,
} = {}) {
  const page = await doc.getPage(pageNumber);
  const scale = pageRenderScale(page.getViewport({ scale: 1 }), maxEdge);
  const viewport = page.getViewport({ scale });

  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));

  return page.render({ canvasContext: canvas.getContext('2d'), viewport });
}

export async function renderPdfPageToBlob(doc, pageNumber, {
  maxEdge = MAX_RENDER_DIMENSION,
} = {}) {
  const canvas = document.createElement('canvas');
  // `renderPdfPageToCanvas` is async, so it resolves to the task; unwrap that
  // before awaiting the render itself. Awaiting `.promise` on the returned
  // promise is `await undefined` and resolves immediately — before the page is
  // drawn — which snapshots a blank canvas into the blob.
  const task = await renderPdfPageToCanvas(doc, pageNumber, canvas, { maxEdge });
  await task.promise;

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to rasterise PDF page'));
    }, 'image/png');
  });
}
