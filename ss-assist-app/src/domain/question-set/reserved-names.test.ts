import { describe, expect, it } from "vitest";
import { isReservedName, RESERVED_NAMES } from "./reserved-names";

describe("RESERVED_NAMES", () => {
  it("has the 269 entries of Core's list, with the same first entry and the same last three entries", () => {
    expect(RESERVED_NAMES).toHaveLength(269);
    expect(RESERVED_NAMES[0]).toBe("ADGlass_IfPresent");
    expect(RESERVED_NAMES.slice(-3)).toEqual(["Total", "RowCount", "DeletedRowCount"]);
  });

  it("keeps the entries that Core's list repeats", () => {
    expect(RESERVED_NAMES.filter((name) => name === "Excess_1_Fire")).toHaveLength(2);
  });
});

describe("isReservedName", () => {
  it("matches an entry exactly, with case, as Core's Contains does", () => {
    expect(isReservedName("Total")).toBe(true);
    expect(isReservedName("Excess_1_Employers Liability")).toBe(true);
    expect(isReservedName("total")).toBe(false);
    expect(isReservedName("Total ")).toBe(false);
    expect(isReservedName("TotalCost")).toBe(false);
  });
});
