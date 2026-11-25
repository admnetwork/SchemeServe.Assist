import { describe, expect, it } from "vitest";
import { question, setWithPages } from "../../../test/question-set-builder";
import { buildNameIndex } from "../question-set/names";
import { serializerCollisions } from "./name-collisions";

describe("serializerCollisions", () => {
  it("counts the calculation-page names from an index of a set with no page PageCalculation", () => {
    const index = buildNameIndex(setWithPages([question("IPT"), question("Commission")]));
    expect(serializerCollisions(index).map(({ entry, first, addedByCore }) => [entry.name, first.pageIndex, addedByCore])).toEqual([
      ["IPT", 0, true],
      ["Commission", 0, true],
    ]);
  });

  it("does not count the calculation-page names from an index of a set with the page PageCalculation", () => {
    const set = setWithPages([question("Alpha")], [question("IPT")]);
    set.questionPages[1] = { ...set.questionPages[1], questionPageId: "PageCalculation" };
    expect(serializerCollisions(buildNameIndex(set))).toEqual([]);
  });
});
