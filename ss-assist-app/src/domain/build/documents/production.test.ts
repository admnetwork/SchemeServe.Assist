import { describe, expect, it } from "vitest";
import { readTimes } from "./production";

// When SchemeServe makes a document, from the words of a specification.

describe("readTimes", () => {
  it.each([
    ["Statement of Fact: Quote and bind", ["Quotation", "On Cover"]],
    ["Policy Schedule: On cover, MTA, and renewal", ["On Cover"]],
    ["Policy Schedule on cover", ["On Cover"]],
    ["The policy schedule: at quotation stage", ["Quotation"]],
    ["Policy Schedule: Bind or cancellation", ["Cancelled", "On Cover"]],
  ])("reads %s", (text, statuses) => {
    const read = readTimes(text);
    expect([...read.statuses].sort()).toEqual([...statuses].sort());
    expect(read.isClear).toBe(true);
  });

  // A word that code does not know can change the meaning, so the person must look.
  it.each([
    ["Policy Schedule: Never at quote", ["Quotation"]],
    ["Policy Schedule: On cover for new business", ["On Cover"]],
    ["Statement of Fact: On request", []],
    ["Statement of Fact", []],
  ])("is not clear for %s", (text, statuses) => {
    expect(readTimes(text)).toEqual({ statuses, isClear: false });
  });
});
