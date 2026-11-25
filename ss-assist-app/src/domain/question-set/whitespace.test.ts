import { describe, expect, it } from "vitest";
import { hasWhiteSpace } from "./whitespace";

describe("hasWhiteSpace", () => {
  it("finds each character that .NET char.IsWhiteSpace accepts", () => {
    const accepted = [
      "\u0009", "\u000A", "\u000B", "\u000C", "\u000D", " ", "\u0085", " ", " ",
      " ", " ", " ", " ", " ", " ", " ", "　",
    ];
    for (const character of accepted) expect(hasWhiteSpace(`A${character}B`)).toBe(true);
  });

  it("ignores the characters that JavaScript \\s accepts and .NET char.IsWhiteSpace does not", () => {
    expect(hasWhiteSpace("A﻿B")).toBe(false);
    expect(hasWhiteSpace("A᠎B")).toBe(false);
    expect(hasWhiteSpace("A​B")).toBe(false);
  });

  it("returns false for a name with no whitespace", () => {
    expect(hasWhiteSpace("Grid_Row")).toBe(false);
    expect(hasWhiteSpace("")).toBe(false);
  });
});
