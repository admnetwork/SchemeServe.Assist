import { describe, expect, it } from "vitest";
import { fitsVarChar } from "./varchar";

describe("fitsVarChar", () => {
  it.each(["", "abc", "Caf\u00e9", "\u20ac5", "R\u2019s", "\u0178"])("takes %j", (text) => expect(fitsVarChar(text)).toBe(true));
  it.each(["Caf\u0113", "\u4e2d", "\ud83c\udfe0", "\u0080"])("refuses %j", (text) => expect(fitsVarChar(text)).toBe(false));
});
