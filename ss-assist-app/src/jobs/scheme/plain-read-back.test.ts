import { describe, expect, it } from "vitest";
import { validSet } from "../../../test/question-set-builder";
import { plainCell, readBackFieldLabel } from "./plain-read-back";

// The read-back rows of part 4 in plain words. The fixture has one page "Shop details" (Page1) with ShopName and
// ShopType. All names and values are synthetic.

describe("readBackFieldLabel", () => {
  it("names a question field by the page title, the question, and the field label", () => {
    expect(readBackFieldLabel("Page1 / ShopName / text", validSet())).toBe("Shop details / Shop name (ShopName) / Question text");
  });

  it("names an option by its value", () => {
    expect(readBackFieldLabel("Page1 / ShopType / options[Retail] / value", validSet())).toBe("Shop details / Shop type (ShopType) / Option Retail / Value");
  });

  it("gives a page field its plain label", () => {
    expect(readBackFieldLabel("Page1 / pageTitle", validSet())).toBe("Shop details / Page title");
    expect(readBackFieldLabel("Page1 / stubTitle", validSet())).toBe("Shop details / Short title");
    expect(readBackFieldLabel("Page1 / isPostQuote", validSet())).toBe("Shop details / Shown after the quote");
  });

  it("names a whole question that the set does not hold by its form name", () => {
    expect(readBackFieldLabel("Page1 / Fee", validSet())).toBe("Shop details / The question Fee");
  });

  // Slice 2a Task 4: a row of a column names the column and the field.
  it("names a column field by the column form name and the field label", () => {
    expect(readBackFieldLabel("Page1 / StockItems / columns[Description] / controlType", validSet())).toBe("Shop details / Stock items (StockItems) / Column Description / Type");
    expect(readBackFieldLabel("Page1 / StockItems / columns[Item value] / text", validSet())).toBe("Shop details / Stock items (StockItems) / Column Item value / Text");
    expect(readBackFieldLabel("Page1 / StockItems / columns[Value]", validSet())).toBe("Shop details / Stock items (StockItems) / Column Value");
    expect(readBackFieldLabel("Page1 / StockItems / columns[null] / text", validSet())).toBe("Shop details / Stock items (StockItems) / Column with no form name / Text");
    expect(readBackFieldLabel("Page1 / StockItems / columnOrder", validSet())).toBe("Shop details / Stock items (StockItems) / The order of the columns");
  });

  it("keeps fixed text as it is", () => {
    expect(readBackFieldLabel("The response from SchemeServe", validSet())).toBe("The response from SchemeServe");
  });
});

describe("plainCell", () => {
  it("gives a value in plain words and no JSON", () => {
    expect(plainCell(undefined)).toBe("Not set");
    expect(plainCell(true)).toBe("yes");
    expect(plainCell("")).toBe("empty");
    expect(plainCell({ formName: "Fee" })).toBe("A value that Debug shows");
  });
});
