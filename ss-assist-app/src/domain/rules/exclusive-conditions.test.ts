import { describe, expect, it } from "vitest";
import { valuesDiffer } from "./exclusive-conditions";

// Synthetic values only.
describe("valuesDiffer", () => {
  it("gives true for two numbers with different values, and for two plain texts", () => {
    expect(valuesDiffer("1", "2")).toBe(true);
    expect(valuesDiffer("Gold", "Silver")).toBe(true);
  });

  it("keeps the doubt when Date.parse accepts both values", () => {
    expect(valuesDiffer("Gold 2020", "Gold 2021")).toBe(false);
    expect(valuesDiffer("Version 1", "Version 2")).toBe(false);
  });

  it("keeps the doubt when a value holds a month name", () => {
    expect(valuesDiffer("March", "April")).toBe(false);
    expect(valuesDiffer("Due in sept", "Due later")).toBe(false);
  });

  it("keeps the doubt when the upper case or the lower case of the values is the same, after NFC", () => {
    expect(valuesDiffer("Stra\u00dfe", "STRASSE")).toBe(false);
    expect(valuesDiffer("caf\u00e9", "cafe\u0301")).toBe(false);
    expect(valuesDiffer("Gold", "gold")).toBe(false);
  });
});
