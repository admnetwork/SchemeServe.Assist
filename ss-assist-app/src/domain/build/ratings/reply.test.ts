import { describe, expect, it } from "vitest";
import { givenCell, givenItem, goodReply } from "../../../../test/rating-read";
import { parseRatingsReply, ratingsReplySchema } from "./reply";

// Slice 12 Task 19: the form of the reply of the call that reads the rate tables.

const GOOD = goodReply((start) => `unit-${start}`);
const item = givenItem("Fee", "fee", [givenCell("unit-a", "Fee", "50")]);

describe("parseRatingsReply", () => {
  it("reads a reply, and reads its own output to the same value", () => {
    expect(parseRatingsReply(GOOD)).toEqual({ ok: true, reply: GOOD });
  });

  it("does not lose the other entries when one has a wrong form", () => {
    const wrong = [{ ...item, insurerId: 5 }, { ...item, basis: "SetFee" }, { ...item, cells: [] }, { ...item, cells: [{ ...item.cells[0], value: 50 }] }];
    const read = parseRatingsReply({ covers: [{ name: "A" }, ...GOOD.covers], items: [item, ...wrong], noRate: [{ unitId: "unit-b", reason: "I do not know" }, ...GOOD.noRate] });
    expect(read).toEqual({ ok: true, reply: { covers: GOOD.covers, items: [item, null, null, null, null], noRate: GOOD.noRate } });
  });

  it.each([null, [], {}, { ...GOOD, more: 1 }, { covers: [], items: [] }])("refuses %j", (value) => {
    expect(parseRatingsReply(value).ok).toBe(false);
  });
});

describe("ratingsReplySchema", () => {
  const schema = JSON.stringify(ratingsReplySchema(["unit-0000000a"]));

  it("names the units of the call only", () => {
    expect(schema).toContain('"enum":["unit-0000000a"]');
  });

  it("asks for one cell or more in each item, as the reader does", () => {
    const { properties } = ratingsReplySchema(["unit-0000000a"]) as { properties: { items: { items: { properties: { cells: { minItems?: number } } } } } };
    expect(properties.items.items.properties.cells.minItems).toBe(1);
  });

  it("has no action name, no id, and no rate of SchemeServe", () => {
    expect(schema).not.toMatch(/SetRate|SetCover|SetFee|SetMinNet|insurerId|riskGroup|schemeId/i);
  });

  it("makes each field necessary and permits no other one, as a strict schema needs", () => {
    const check = (value: unknown): void => {
      if (typeof value !== "object" || value === null) return;
      const { type, properties, required, additionalProperties } = value as Record<string, unknown>;
      if (type === "object") expect([required, additionalProperties]).toEqual([Object.keys(properties as object), false]);
      Object.values(value).forEach(check);
    };
    check(ratingsReplySchema(["unit-0000000a"]));
  });
});
