// The bytes of a data URI that Vite gives for an asset imported with "?inline". The tests read a committed binary file,
// such as a synthetic PDF, this way, because the package has no Node types.
export function bytesOfDataUri(uri: string): Uint8Array {
  const text = atob(uri.slice(uri.indexOf(",") + 1));
  return Uint8Array.from(text, (char) => char.charCodeAt(0));
}

// The base64 text of bytes.
export function base64Of(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}
