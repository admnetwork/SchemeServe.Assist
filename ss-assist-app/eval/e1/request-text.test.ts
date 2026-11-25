import { describe, expect, it } from "vitest";
import { says, wordsOf } from "./request-text";

describe("says", () => {
  it.each([
    ["Add Yes and No.", "No"],
    ["a yes or no question", "Yes"],
    ["Make it REQUIRED.", "required"],
    ["Set the help text to \"Include all floors.\"", "Include all floors."],
    ["a limit of 10,000,000 to the list", "10,000,000"],
    ["Use the   main\ttrade question", "main trade"],
  ])("finds the whole words in %j", (request, phrase) => {
    expect(says(request, phrase)).toBe(true);
  });

  it.each([
    ["It is not required.", "No"],
    ["I know the answer.", "No"],
    ["Add a Notes field.", "Note"],
    ["Add a TextArea.", "Text"],
  ])("does not find part of a word in %j", (request, phrase) => {
    expect(says(request, phrase)).toBe(false);
  });
});

describe("wordsOf", () => {
  it("splits a form name into words in lower case", () => {
    expect(wordsOf("FloorArea")).toBe("floor area");
    expect(wordsOf("StockSumInsured")).toBe("stock sum insured");
  });
});
