// The characters that .NET char.IsWhiteSpace accepts. Core refuses a new form name with one of them
// (QuestionSetsService.cs:397, :440, at 247c7db46).
// Source: https://learn.microsoft.com/dotnet/api/system.char.iswhitespace. The method accepts:
// - the SpaceSeparator category: U+0020, U+00A0, U+1680, U+2000 to U+200A, U+202F, U+205F, U+3000
// - the LineSeparator category: U+2028
// - the ParagraphSeparator category: U+2029
// - U+0009 to U+000D, and U+0085.
// JavaScript \s is different. It also accepts U+FEFF, and it does not accept U+0085. So this class lists each
// character. Each character is in the Basic Multilingual Plane, so a test of each UTF-16 code unit gives the same
// result as Core's test of each char.
const DOTNET_WHITE_SPACE = /[\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]/;

// True when the text has a character that .NET char.IsWhiteSpace accepts.
export function hasWhiteSpace(text: string): boolean {
  return DOTNET_WHITE_SPACE.test(text);
}
