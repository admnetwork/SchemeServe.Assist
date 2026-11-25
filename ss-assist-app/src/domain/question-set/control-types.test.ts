import { describe, expect, it } from "vitest";
import {
  COMPOSITE_SUFFIXES,
  CONTROL_TYPES,
  LOAD_AND_DISCOUNT_TYPES,
  MULTI_ROW_TYPES,
  compositeSuffixes,
  isMultiRow,
  parseControlType,
} from "./control-types";

describe("CONTROL_TYPES", () => {
  it("holds the 57 values of Core's All list", () => {
    expect(CONTROL_TYPES).toHaveLength(57);
    expect(new Set(CONTROL_TYPES).size).toBe(57);
    expect(CONTROL_TYPES).toContain("Client.Email");
    expect(CONTROL_TYPES).toContain("Standard.ContactName");
    expect(CONTROL_TYPES).toContain("ePostcode_Address_Lookup");
  });

  it("does not hold the types that are not in All", () => {
    for (const value of ["Label", "TableLoad", "TableDiscount", "PolicyTerm"]) {
      expect(CONTROL_TYPES).not.toContain(value);
    }
  });
});

describe("parseControlType", () => {
  it("ignores case, as Core's Parse does", () => {
    expect(parseControlType("tablecontrol")).toBe("TableControl");
    expect(parseControlType("CLIENT.EMAIL")).toBe("Client.Email");
    expect(parseControlType("Text")).toBe("Text");
  });

  it("gives null for a value that is not in All, and for null", () => {
    expect(parseControlType("Currency")).toBeNull();
    expect(parseControlType("TableLoad")).toBeNull();
    expect(parseControlType("")).toBeNull();
    expect(parseControlType(null)).toBeNull();
  });
});

describe("isMultiRow", () => {
  it("is true for TableControl and MultiPage, in any case", () => {
    expect(MULTI_ROW_TYPES).toEqual(["TableControl", "MultiPage"]);
    expect(isMultiRow("TableControl")).toBe(true);
    expect(isMultiRow("multipage")).toBe(true);
  });

  it("is false for the old table type, another type, and an unknown type", () => {
    expect(isMultiRow("Table")).toBe(false);
    expect(isMultiRow("Text")).toBe(false);
    expect(isMultiRow("Currency")).toBe(false);
    expect(isMultiRow(null)).toBe(false);
  });
});

describe("compositeSuffixes", () => {
  it("holds the 9 composite types of Core", () => {
    expect(Object.keys(COMPOSITE_SUFFIXES).sort()).toEqual(
      [
        "Address",
        "AddressNoPostCode",
        "Client.Address",
        "Client.AddressNoPostCode",
        "Client.ContactName",
        "Client.Email",
        "DvlaLookup",
        "EmployersReferenceNumber",
        "Standard.ContactName",
      ].sort(),
    );
    expect(COMPOSITE_SUFFIXES.DvlaLookup).toHaveLength(16);
  });

  it("gives the suffixes in Core's order, in any case of the type", () => {
    expect(compositeSuffixes("client.email")).toEqual(["Email", "ConfirmEmail"]);
    expect(compositeSuffixes("Address")).toEqual(["AddressLine1", "AddressLine2", "TownCity", "County", "Postcode"]);
    expect(compositeSuffixes("EMPLOYERSREFERENCENUMBER")).toEqual(["taxOfficeNumber", "employersReferenceNumber"]);
  });

  it("gives no suffix for a type that is not composite", () => {
    expect(compositeSuffixes("Text")).toEqual([]);
    expect(compositeSuffixes("Client.EmailAndPassword")).toEqual([]);
    expect(compositeSuffixes("Currency")).toEqual([]);
    expect(compositeSuffixes(null)).toEqual([]);
  });
});

describe("LOAD_AND_DISCOUNT_TYPES", () => {
  it("holds the four load and discount types", () => {
    expect([...LOAD_AND_DISCOUNT_TYPES].sort()).toEqual(["TableDiscount", "TableLoad", "TotalDiscount", "TotalLoad"]);
  });
});
