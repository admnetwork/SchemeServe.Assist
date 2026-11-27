// The SHA-256 hash of the bytes, as lowercase hex. It uses the platform's crypto.subtle.
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  // digest takes a view of an ArrayBuffer only. A view of a SharedArrayBuffer is copied first.
  const view = bytes.buffer instanceof ArrayBuffer ? (bytes as Uint8Array<ArrayBuffer>) : bytes.slice();
  const digest = await crypto.subtle.digest("SHA-256", view);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
