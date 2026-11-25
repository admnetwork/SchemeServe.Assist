import { describe, expect, it } from "vitest";
import { hasWhiteSpace } from "./whitespace";

describe("hasWhiteSpace", () => {
  it("finds each character that .NET char.IsWhiteSpace accepts", () => {
    const accepted = [
      "\u0009", "\u000A", "\u000B", "\u000C", "\u000D", "\u0020", "\u0085", "\u00A0", "\u1680",
      "\u2000", "\u2005", "\u200A", "\u2028", "\u2029", "\u202F", "\u205F", "\u3000",
    ];
    for (const character of accepted) expect(hasWhiteSpace(`A${character}B`)).toBe(true);
  });

  it("ignores U+FEFF, U+180E, and U+200B, because .NET char.IsWhiteSpace does not accept them", () => {
    expect(hasWhiteSpace("A\uFEFFB")).toBe(false);
    expect(hasWhiteSpace("A\u180EB")).toBe(false);
    expect(hasWhiteSpace("A\u200BB")).toBe(false);
  });

  it("returns false for a name with no whitespace", () => {
    expect(hasWhiteSpace("Grid_Row")).toBe(false);
    expect(hasWhiteSpace("")).toBe(false);
  });
});
