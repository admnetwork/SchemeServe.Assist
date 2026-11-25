import { hasWhiteSpace } from "./whitespace";

// True for null, undefined, "", or a string of .NET white space only. This is the rule of .NET
// String.IsNullOrWhiteSpace, which [Required] uses for a string. String.trim differs: it keeps U+0085 and removes U+FEFF.
export function isBlank(value: string | null | undefined): boolean {
  if (typeof value !== "string") return true;
  for (const character of value) {
    if (!hasWhiteSpace(character)) return false;
  }
  return true;
}

// True when the value is a string that is not blank.
export function hasText(value: string | null | undefined): value is string {
  return !isBlank(value);
}
