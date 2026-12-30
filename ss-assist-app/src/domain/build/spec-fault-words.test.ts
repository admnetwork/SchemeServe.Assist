import { describe, expect, it } from "vitest";
import { CONDITION_REASON } from "./spec-conditions";
import { withoutNames } from "./spec-fault-words";

// The words for a person, with no form name (slice 11 Task 33). All values are synthetic.

const TEXTS = new Map([["AlarmType", "Alarm type"], ["Bell", "Bell sound"], ["Alias", "Trading style"]]);

describe("withoutNames", () => {
  it("says that a person does not answer the question", () => {
    expect(withoutNames(CONDITION_REASON.missing("Fax"), TEXTS)).toBe("The condition names a question that the build does not have, or one that a person does not answer in the quote.");
  });

  it("gives the text of a question, and leaves the answers and the other words", () => {
    expect(withoutNames(CONDITION_REASON.option("Siren", "AlarmType", ["None", "Bell"]), TEXTS)).toBe('"Siren" is not an answer of "Alarm type". Its answers are: None, Bell.');
  });

  it("leaves a usual word in the words of the model", () => {
    expect(withoutNames("Alias is right, and AlarmType too.", TEXTS, true)).toBe('Alias is right, and "Alarm type" too.');
  });
});
