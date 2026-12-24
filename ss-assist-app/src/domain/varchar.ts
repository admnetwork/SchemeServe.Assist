// The characters of Windows-1252 outside Latin-1. A VarChar column holds these, Latin-1, and no other character. SQL Server
// changes each other one to "?", with no error.
const WINDOWS_1252 = "\u20ac\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u017d\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u017e\u0178";

export function fitsVarChar(text: string): boolean {
  return [...text].every((character) => /[\u0000-\u007f\u00a0-\u00ff]/.test(character) || WINDOWS_1252.includes(character));
}
