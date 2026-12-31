// Give bytes, or a Blob, to the person as a file download. The browser makes the file. Nothing goes to the Worker or to storage.
// The object URL is revoked after a delay, so the bytes do not stay in memory. Some browsers cancel the download when
// the page revokes the URL in the same task as the click.
// The wait before the revoke, in milliseconds.
export const REVOKE_DELAY_MS = 60_000;

// The form of downloadFile for a page that does not use the function that it returns.
export type Download = (name: string, content: Uint8Array | Blob, type?: string) => void;

// The function that it returns revokes the URL at once. A page with personal data calls it when its document goes.
export function downloadFile(name: string, content: Uint8Array | Blob, type = "application/zip"): () => void {
  // A Blob takes a view of an ArrayBuffer only. A view of a SharedArrayBuffer is copied first.
  const part = content instanceof Blob || content.buffer instanceof ArrayBuffer ? (content as Blob | Uint8Array<ArrayBuffer>) : content.slice();
  const url = URL.createObjectURL(new Blob([part], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.rel = "noopener";
  document.body.append(link);
  let isReleased = false;
  const release = () => {
    if (isReleased) return;
    isReleased = true;
    URL.revokeObjectURL(url);
  };
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(release, REVOKE_DELAY_MS);
  }
  return release;
}
