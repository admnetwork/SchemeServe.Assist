import { describe, expect, it } from "vitest";
import type { AnswerType, QuestionUnit } from "../../domain/build/units";
import { partTree, repeatText, typeCounts } from "./read-view";

// Slice 11 Task 7: the parts tree of the read view. The units are synthetic. No value comes from inputs/.

let nextRow = 2;
function unit(partPath: string[], question: string, answerType: AnswerType | null, max = 1, answers: string[] = []): QuestionUnit {
  const row = nextRow++;
  return {
    id: `risk-capture:${row}`,
    row,
    partPath,
    depth: partPath.length - 1,
    questionDepth: 0,
    question,
    repeat: { min: max === 1 ? 1 : 0, max },
    answerType,
    answerRows: [],
    answers,
    triggers: [],
  };
}

describe("partTree", () => {
  it("nests the parts by their path, in the order of the rows", () => {
    const tree = partTree([
      unit(["Cover"], "", null, 1),
      unit(["Cover"], "Start date", "Date"),
      unit(["Cover", "Premises"], "", null, 280),
      unit(["Cover", "Premises", "Occupants"], "Trade", "Power List", 20, ["A", "B", "C"]),
      unit(["Cover", "Premises"], "Sum insured", "Currency 0.dp", 280),
      unit(["Claims"], "Any claims", "Drop Down", 1, ["Yes", "No"]),
    ]);
    expect(tree.map((node) => node.name)).toEqual(["Cover", "Claims"]);
    const cover = tree[0]!;
    expect(cover.questions.map((q) => q.question)).toEqual(["Start date"]);
    expect(cover.children.map((node) => node.name)).toEqual(["Premises"]);
    const premises = cover.children[0]!;
    expect(premises.depth).toBe(1);
    expect(premises.repeats).toEqual([{ min: 0, max: 280 }]);
    expect(premises.questions.map((q) => q.question)).toEqual(["Sum insured"]);
    expect(premises.children[0]!.name).toBe("Occupants");
    expect(premises.children[0]!.repeats).toEqual([{ min: 0, max: 20 }]);
  });

  it("keeps a part that has no unit of its own, with no repeat limits", () => {
    const tree = partTree([unit(["Top", "Inner"], "Question", "Text", 5)]);
    expect(tree[0]!.name).toBe("Top");
    expect(tree[0]!.repeats).toEqual([]);
    expect(tree[0]!.children[0]!.repeats).toEqual([{ min: 0, max: 5 }]);
  });

  it("gives each distinct repeat limit of a part once", () => {
    const tree = partTree([unit(["Part"], "One", "Text", 3), unit(["Part"], "Two", "Text", 3), unit(["Part"], "Three", "Text", 4)]);
    expect(tree[0]!.repeats).toEqual([
      { min: 0, max: 3 },
      { min: 0, max: 4 },
    ]);
  });

  it("keeps the same question text in different parts apart", () => {
    const tree = partTree([unit(["A"], "Title 1", "Text"), unit(["B"], "Title 1", "Text")]);
    expect(tree.map((node) => node.questions.length)).toEqual([1, 1]);
  });
});

describe("typeCounts", () => {
  it("counts the answer types of the questions, with a row with no type as null", () => {
    const counts = typeCounts([unit(["P"], "a", "Text"), unit(["P"], "b", "Drop Down"), unit(["P"], "c", "Text"), unit(["P"], "d", null)]);
    expect(counts).toEqual([
      { type: "Text", count: 2 },
      { type: "Drop Down", count: 1 },
      { type: null, count: 1 },
    ]);
  });
});

describe("repeatText", () => {
  it("gives the minimum and the maximum", () => {
    expect(repeatText({ min: 0, max: 280 })).toBe("0 to 280");
    expect(repeatText({ min: 1, max: 1 })).toBe("1 to 1");
  });
});
