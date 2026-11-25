import { describe, expect, it } from "vitest";
import { hasText, isBlank } from "./blank";

describe("isBlank", () => {
  it("is true for null, undefined, an empty string, and a string of .NET white space only", () => {
    for (const value of [null, undefined, "", " ", "\t\r\n", "\u0085", " 　"]) expect(isBlank(value)).toBe(true);
  });

  it("is false for a string with a character that .NET char.IsWhiteSpace does not accept", () => {
    for (const value of ["A", " A ", "﻿", "​"]) expect(isBlank(value)).toBe(false);
  });
});

describe("hasText", () => {
  it("is the opposite of isBlank", () => {
    expect(hasText("\u0085")).toBe(false);
    expect(hasText("Name")).toBe(true);
    expect(hasText(null)).toBe(false);
  });
});
