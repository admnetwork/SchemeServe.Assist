import { describe, expect, it } from "vitest";
import { scoreDictation } from "./dictation-score";

const SOURCE = "The excess goes up when the client had a claim, and we refer the case.";

describe("scoreDictation", () => {
  it("finds no change for the same words with other marks, capitals, and fillers", () => {
    expect(scoreDictation(SOURCE, "the excess goes up, erm, when the client had a claim and we refer the case")).toEqual({ source: 15, wrong: 0, lost: 0, added: 0, longestAdded: 0, longestLost: 0 });
  });

  it("counts a wrong, a lost, and an added word", () => {
    expect(scoreDictation(SOURCE, "The access goes up when the client had claim, and we refer the case today.")).toMatchObject({ wrong: 1, lost: 1, added: 1, longestAdded: 1, longestLost: 1 });
  });

  it("finds the stretch that the text invents, also with a chance match in it", () => {
    const made = "to give a better plan and then the better plan to reflect";
    expect(scoreDictation(SOURCE, `The excess goes up ${made} when the client had a claim, and we refer the case.`)).toMatchObject({ longestAdded: 12, longestLost: 0 });
  });

  it("finds the stretch that the text lost", () => {
    expect(scoreDictation(SOURCE, "The excess goes up. We refer the case.")).toMatchObject({ lost: 7, longestLost: 7, longestAdded: 0 });
  });
});
