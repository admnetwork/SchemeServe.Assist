import { describe, expect, it } from "vitest";
import { amountText, countText, findDateText } from "./find-format";

// The dates, amounts, and counts of the find panel, as in artboards C01 and C02. Intl with the en-GB locale.

describe("findDateText", () => {
  it("gives a date as dd/mm/yyyy", () => {
    expect(findDateText("2026-12-08T00:00:00")).toBe("08/12/2026");
    expect(findDateText("2030-02-01T00:00:00")).toBe("01/02/2030");
    expect(findDateText("2026-11-18")).toBe("18/11/2026");
  });

  it("keeps the calendar date of the record, whatever the time of day", () => {
    expect(findDateText("2026-11-30T23:59:59")).toBe("30/11/2026");
    expect(findDateText("2026-01-01T00:00:00")).toBe("01/01/2026");
  });

  it("says not known for no date, and keeps a text that is not a date", () => {
    expect(findDateText(null)).toBe("not known");
    expect(findDateText("soon")).toBe("soon");
  });
});

describe("amountText", () => {
  it("gives a thousands separator and 2 decimals", () => {
    expect(amountText(1412.75)).toBe("1,412.75");
    expect(amountText(96.2)).toBe("96.20");
    expect(amountText(2744)).toBe("2,744.00");
    expect(amountText(1234567.891)).toBe("1,234,567.89");
    expect(amountText(0)).toBe("0.00");
  });
});

describe("countText", () => {
  it("gives a count with a thousands separator and the right noun", () => {
    expect(countText(4113, "case record", "case records")).toBe("4,113 case records");
    expect(countText(1, "case record", "case records")).toBe("1 case record");
    expect(countText(94, "case record", "case records")).toBe("94 case records");
  });
});
