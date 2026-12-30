import { describe, expect, it } from "vitest";
import { askTokens, listParts, matchSchema, optionOf, optionsToAsk, parseMatches, type MatchAsk } from "./match-options";
import { estimateTokens, UNIT_OUTPUT_RESERVE_TOKENS, UNIT_RESERVED_TOKENS } from "./units";

// The match of a value against the full list of a question (slice 13 Task 49). Each value is made up.

const ASKS: MatchAsk[] = [
  { id: "value-1", question: "What is the trade?", value: "tea shop" },
  { id: "value-2", question: null, value: "smithy" },
];
const FREE = UNIT_RESERVED_TOKENS + UNIT_OUTPUT_RESERVE_TOKENS;

describe("the reply form", () => {
  it("lets the model name only the ids of the call, and never the options", () => {
    const text = JSON.stringify(matchSchema(["value-1", "value-2"]));
    expect(text).toContain('"enum":["value-1","value-2"]');
    expect(text).not.toContain("tea shop");
  });

  it("reads one match for each value, in the order of the values", () => {
    const matches = [{ id: "value-2", option: null, reason: "No metal trade." }, { id: "value-1", option: "Tea Room", reason: " Same trade. " }];
    expect(parseMatches({ matches }, ["value-1", "value-2"])).toEqual([{ id: "value-1", option: "Tea Room", reason: "Same trade." }, { id: "value-2", option: null, reason: "No metal trade." }]);
  });

  const one = { id: "value-1", option: "Tea Room", reason: "Same." };
  it.each<[string, unknown]>([
    ["no object", null],
    ["no list", { matches: {} }],
    ["another key", { matches: [one], more: 1 }],
    ["a missing value", { matches: [] }],
    ["a value two times", { matches: [one, one] }],
    ["an unknown value", { matches: [{ ...one, id: "value-9" }] }],
    ["a number as the option", { matches: [{ ...one, option: 4 }] }],
    ["an empty option", { matches: [{ ...one, option: " " }] }],
    ["another key in a match", { matches: [{ ...one, score: 1 }] }],
    ["no reason", { matches: [{ id: "value-1", option: null }] }],
  ])("refuses a reply with %s", (_name, value) => {
    expect(parseMatches(value, ["value-1"])).toBeNull();
  });
});

describe("optionOf", () => {
  it("gives the text of the list, with no regard to case and white space, and nothing for another text", () => {
    expect(optionOf("tea  ROOM", ["Bakery", "Tea Room "])).toBe("Tea Room ");
    expect(optionOf("Tea", ["Tea Room"])).toBeUndefined();
  });

  it("prefers the exact text, when two options differ only in case or white space", () => {
    expect(optionOf("tea room", ["Tea Room", "tea room"])).toBe("tea room");
    expect(optionOf("Tea  Room", ["tea room", "Tea  Room"])).toBe("Tea  Room");
  });

  it("refuses a select prompt, which is not an answer", () => {
    expect(optionOf("Please Select", ["Please Select", "Tea Room"])).toBeUndefined();
  });
});

describe("optionsToAsk", () => {
  it("gives the label with the value when they differ, and the value alone when they do not", () => {
    expect(optionsToAsk(["10", "20", "20", " ", "-select-", "Other"], new Map([["10", "Tea room"], ["Other", "Other"]]))).toEqual([{ value: "10", label: "Tea room" }, "20", "Other"]);
  });
});

describe("listParts", () => {
  const options = Array.from({ length: 1000 }, (_, n) => `Made-up trade number ${n}`);

  it("keeps a list that fits in one part", () => {
    expect(listParts(options, ASKS, 1_048_576)).toEqual([options]);
  });

  it("puts each option in exactly one part, in order, and each part fits", () => {
    const room = 2000;
    const parts = listParts(options, ASKS, FREE + room)!;
    expect(parts.length).toBeGreaterThan(2);
    expect(parts.flat()).toEqual(options);
    for (const part of parts) {
      expect(askTokens(part, ASKS)).toBeLessThanOrEqual(FREE + room);
      expect(estimateTokens(JSON.stringify(part))).toBeGreaterThan(0);
    }
  });

  it("gives null when the values or one option cannot fit, and cuts nothing", () => {
    expect(listParts(options, [{ ...ASKS[0]!, value: "x".repeat(9000) }], FREE + 2000)).toBeNull();
    expect(listParts(["short", "y".repeat(9000)], ASKS, FREE + 2000)).toBeNull();
  });
});
