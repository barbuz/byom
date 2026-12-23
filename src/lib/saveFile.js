// Saving a generated file to the device. The native share sheet is only
// offered where the platform accepts the file type (iOS Safari); Chrome's Web
// Share implementation permits a fixed list of extensions and MIME types, and
// `.muap` is not on it, so Chrome downloads instead.

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Revoke on a later tick: revoking synchronously can cancel the download in
  // some browsers before it has started.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * Offer a file through the native share sheet, falling back to a download. A
 * user who cancels the sheet is a no-op, not a failure.
 * @param {File} file
 * @param {{title?: string, text?: string, onDownloaded?: (file: File) => void}} [options]
 *   `onDownloaded` runs only on the download fallback, which is otherwise silent.
 * @returns {Promise<void>}
 */
export async function shareOrDownload(file, { title, text, onDownloaded } = {}) {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title, text });
      return;
    } catch (error) {
      if (error?.name === 'AbortError') return;
    }
  }
  downloadBlob(file, file.name);
  onDownloaded?.(file);
}
