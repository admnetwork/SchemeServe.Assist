// The name of a form field of the import panels. Each part keeps letters and digits; any other character becomes
// "_" and its hex code, so that two keys never give one name. The result holds only letters, digits, "_", and "-",
// so a label selector of the browser or of an extension stays valid.
export function fieldName(...parts: readonly string[]): string {
  return parts.map((part) => part.replace(/[^A-Za-z0-9]/g, (char) => `_${char.charCodeAt(0).toString(16)}`)).join("-");
}
