// The rules for the name of a new scheme. Slice 11 Task 15 checks a built scheme with them before the import.

// SchemesApi/Models/Schemes/Scheme.cs:62-63, [Required][MaxLength(64)]. C# and JavaScript both count UTF-16 units.
export const SCHEME_NAME_MAX = 64;

// Why SchemeServe refuses the name, or undefined.
export function schemeNameFault(name: string): string | undefined {
  const text = name.trim();
  if (text === "") return "Give the new scheme a name.";
  if (text.length > SCHEME_NAME_MAX) return `The name has ${text.length} characters. SchemeServe allows ${SCHEME_NAME_MAX}.`;
  return undefined;
}

// Before the create, the import reads the schemes of the target with the name. It cannot do that for these names, so the
// scheme step refuses them (import-steps.ts):
// - digits only: the search reads such a text as a scheme id.
// - a "[" at the start: the search of Core is Name LIKE %text%, and "[" starts a set of characters in LIKE.
export function isDigitsName(name: string): boolean {
  return /^\s*[0-9]+\s*$/.test(name);
}

export function startsWithBracket(name: string): boolean {
  return name.trim().startsWith("[");
}
