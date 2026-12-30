import { describe, expect, it } from "vitest";
import { baseSet, makeUnits, type UnitFields } from "../../../test/acturis-units";
import { deepFreeze } from "../../../test/deep-freeze";
import { ON_LOOKUPS } from "../../../test/lookup-choices";
import type { QuestionSet } from "../question-set/types";
import { buildFromUnits } from "./acturis-build";
import { LONG_LIST_ABOVE, type BuildChoices } from "./choices";
import { coverageOf } from "./coverage";
import { ANSWER_REASONS, LOOKUP_ANSWER_LIMIT, LOOKUP_NAME_LIMIT } from "./lookups";

// The long lists of an Acturis build as lookups (slice 11 Task 12).

function build(rows: UnitFields[], choices: BuildChoices = ON_LOOKUPS) {
  return buildFromUnits({ units: makeUnits(...rows), base: baseSet(), choices });
}

// The largest int, which is the type of an id of Core.
const MAX_ID = 2_147_483_647;
const id = (row: number) => `risk-capture:${row}`;
const TRADE: UnitFields = { question: "Trade", type: "Power List", answers: ["Baker", "Butcher"] };
const TEXT: BuildChoices = { groups: { "long-list": "text" }, questions: {} };
const items = (set: QuestionSet) => set.questionPages.flatMap((page) => page.questions);
const names = (built: ReturnType<typeof build>) => built.lookups.map((lookup) => lookup.name);
const rowsOf = (built: ReturnType<typeof build>) => built.lookups.map((lookup) => (lookup.record.body as { rows: { items: string[] }[] }).rows.map((row) => row.items[0]));

describe("power-list-lookup and long-drop-down-lookup", () => {
  it("makes a lookup of a Power List, and a drop-down on it", () => {
    const { set, lookups, records } = build([TRADE]);
    const [lookup] = lookups;
    expect(items(set)).toMatchObject([{ formName: "SynthProductTrade", controlType: "FileLookup", fileLookup: String(lookup.sourceId), options: [], required: false }]);
    expect(lookup).toMatchObject({ name: "Synth Product - Trade", unitIds: [id(2)] });
    expect(lookup.record).toEqual({
      unit: { kind: "lookup", sourceId: lookup.sourceId },
      sourceIds: [{ path: "dataLookupId", idKind: "lookup", sourceId: lookup.sourceId }],
      body: {
        displayName: "Synth Product - Trade",
        organiseDirectory: null,
        columns: [{ position: 1, name: "Answer", dataType: "VarChar" }],
        rows: [{ rowNumber: 1, items: ["Baker"] }, { rowNumber: 2, items: ["Butcher"] }],
      },
    });
    expect(records).toEqual([{ unitId: id(2), state: "built" }]);
  });

  it("makes a lookup of a Drop Down with more than 100 answers only", () => {
    const list = (count: number): UnitFields => ({ question: "Kind", type: "Drop Down", answers: Array.from({ length: count }, (_, n) => `A${n}`) });
    expect(build([list(LONG_LIST_ABOVE)]).lookups).toEqual([]);
    expect(rowsOf(build([list(LONG_LIST_ABOVE + 1)]))[0]).toHaveLength(LONG_LIST_ABOVE + 1);
  });

  it("makes a column on the lookup, and each instance of a nested repeat uses the same lookup", () => {
    const { set, lookups } = build([{ part: ["Premises"], max: 5, question: "Name" }, { ...TRADE, part: ["Premises", "Occupant"], max: 3 }]);
    const own = { controlType: "FileLookup", fileLookup: String(lookups[0].sourceId), options: [] };
    expect(lookups).toHaveLength(1);
    expect(items(set)[0].columns.slice(1)).toMatchObject([own, own, own]);
    expect(items(set)[0].columns[0]).not.toHaveProperty("fileLookup");
  });

  it("gives a Text question and a Text column no lookup id", () => {
    expect(items(build([TRADE], TEXT).set)[0]).not.toHaveProperty("fileLookup");
    expect(items(build([{ ...TRADE, part: ["Premises"], max: 5 }], TEXT).set)[0].columns[0]).not.toHaveProperty("fileLookup");
  });
});

describe("the choice of Text", () => {
  it("makes no lookup when the group is Text", () => {
    const { set, lookups, answers, records } = build([TRADE], TEXT);
    expect(items(set)).toMatchObject([{ controlType: "Text", options: [] }]);
    expect(lookups).toEqual([]);
    expect(answers.map((answer) => [answer.questionId, answer.state, answer.reason])).toEqual(TRADE.answers?.map(() => [id(2), "not-built", ANSWER_REASONS.heldAsText]));
    expect(records).toEqual([{ unitId: id(2), state: "built" }]);
  });

  it("keeps the lookup while one question uses it, with the same name and id", () => {
    const rows = [TRADE, { ...TRADE, question: "Other trade" }];
    const both = build(rows);
    const one = build(rows, { ...ON_LOOKUPS, questions: { [id(2)]: { kind: "option", option: "text" } } });
    expect(both.lookups[0].unitIds).toEqual([id(2), id(3)]);
    expect(one.lookups).toEqual([{ ...both.lookups[0], unitIds: [id(3)] }]);
    expect(items(one.set).map((item) => item.controlType)).toEqual(["Text", "FileLookup"]);
  });

  it.each([
    ["left out", [TRADE], { [id(2)]: { kind: "leave-out", reason: "Not used." } }, "not-built", ANSWER_REASONS.questionNotBuilt("Not used.")],
    ["not built, because its place is unknown", [{ ...TRADE, part: ["Premises", "Contents"] }], {}, "failed", ANSWER_REASONS.questionFailed],
  ] as [string, UnitFields[], BuildChoices["questions"], string, string][])("makes no lookup when the question is %s", (_, rows, questions, state, reason) => {
    const { lookups, answers } = build(rows, { groups: {}, questions });
    expect(lookups).toEqual([]);
    expect(answers.map((answer) => [answer.state, answer.reason])).toEqual(TRADE.answers?.map(() => [state, reason]));
  });
});

describe("lookup-shape", () => {
  it("makes one lookup for equal lists, and one for each different list", () => {
    const { lookups, set } = build([
      TRADE,
      { ...TRADE, question: "Second trade" },
      { ...TRADE, question: "Other order", answers: ["Butcher", "Baker"] },
      { ...TRADE, question: "One more", answers: ["Baker", "Butcher", "Grocer"] },
    ]);
    expect(lookups.map((lookup) => [lookup.name, lookup.unitIds])).toEqual([
      ["Synth Product - Trade", [id(2), id(3)]],
      ["Synth Product - Other order", [id(4)]],
      ["Synth Product - One more", [id(5)]],
    ]);
    const [first, second, third] = lookups.map((lookup) => String(lookup.sourceId));
    expect(items(set).map((item) => item.fileLookup)).toEqual([first, first, second, third]);
  });

  it("numbers the name of a different list with the same product and question, without case", () => {
    expect(names(build([TRADE, { ...TRADE, answers: ["A"] }, { ...TRADE, question: "TRADE", answers: ["B"] }]))).toEqual([
      "Synth Product - Trade",
      "Synth Product - Trade 2",
      "Synth Product - TRADE 3",
    ]);
  });

  it("keeps whole words of a long name in the limit, with its number", () => {
    const question = "word ".repeat(40).trim();
    const found = names(build([{ ...TRADE, question }, { ...TRADE, question, answers: ["A"] }, { ...TRADE, question: "x".repeat(200), answers: ["B"] }]));
    expect(found[0]).toMatch(/^Synth Product -( word)+$/);
    expect(found[1]).toMatch(/^Synth Product -( word)+ 2$/);
    expect(new Set(found).size).toBe(3);
    for (const name of found) expect(name.length).toBeLessThanOrEqual(LOOKUP_NAME_LIMIT);
  });

  it("gives each lookup a source id that no environment can have", () => {
    const ids = build([TRADE, { ...TRADE, answers: ["A"] }]).lookups.map((lookup) => lookup.sourceId);
    expect(new Set(ids).size).toBe(2);
    for (const sourceId of ids) {
      expect(Number.isSafeInteger(sourceId)).toBe(true);
      expect(sourceId).toBeGreaterThan(MAX_ID);
    }
  });
});

describe("the limits of SchemeServe", () => {
  it("keeps the first of two answers that differ only in case", () => {
    const built = build([{ ...TRADE, answers: ["Baker", "BAKER", "Butcher"] }]);
    expect(rowsOf(built)).toEqual([["Baker", "Butcher"]]);
    expect(built.answers.map(({ state, into, lookupRow }) => [state, into, lookupRow])).toEqual([
      ["built", undefined, 1],
      ["merged", "with-answers:2000", 1],
      ["built", undefined, 2],
    ]);
  });

  it.each([
    ["an answer that is too long", "x".repeat(LOOKUP_ANSWER_LIMIT + 1)],
    ["a character that a VarChar column cannot hold", "Caf\u0113"],
    ["the character ], which Core refuses in the check of an answer", "Baker [retail]"],
  ])("uses Text and reports it for %s", (_, answer) => {
    const { set, lookups, problems } = build([{ ...TRADE, answers: ["Baker", answer] }]);
    expect(items(set)[0].controlType).toBe("Text");
    expect(lookups).toEqual([]);
    expect(problems).toMatchObject([{ kind: "lookup-not-possible", unitId: id(2), group: "long-list", option: "lookup" }]);
  });

  it("holds an answer at the limit, and the characters of Windows-1252", () => {
    const answers = ["x".repeat(LOOKUP_ANSWER_LIMIT), "Caf\u00e9 \u2013 \u20ac5 \u2019s"];
    const built = build([{ ...TRADE, answers }]);
    expect(built.problems).toEqual([]);
    expect(rowsOf(built)).toEqual([answers]);
  });

  it("uses Text for a list with no answers, and reports it", () => {
    const { set, lookups, problems } = build([{ ...TRADE, answers: [] }]);
    expect(items(set)[0].controlType).toBe("Text");
    expect(lookups).toEqual([]);
    expect(problems).toMatchObject([{ kind: "needs-answers", unitId: id(2), group: "long-list" }]);
  });
});

describe("the coverage of the answer rows", () => {
  it("gives each answer row of each lookup question a record, with its row in the lookup", () => {
    const units = makeUnits({ question: "Name" }, TRADE, TRADE);
    units[1].answerRows = [" Baker ", "Butcher", "", "Baker"].map((answer, at) => ({ row: 10 + at, answer, follows: "" }));
    const { answers, lookups } = buildFromUnits({ units, base: baseSet(), choices: ON_LOOKUPS });
    const [{ sourceId }] = lookups;
    const own = { questionId: id(3), lookupId: sourceId };
    expect(answers.slice(0, 4)).toEqual([
      { unitId: "with-answers:10", state: "built", ...own, lookupRow: 1 },
      { unitId: "with-answers:11", state: "built", ...own, lookupRow: 2 },
      { unitId: "with-answers:12", state: "not-built", reason: "The row has no answer.", questionId: id(3) },
      { unitId: "with-answers:13", state: "merged", into: "with-answers:10", ...own, lookupRow: 1 },
    ]);
    // The second question uses the same lookup. Its rows do not merge into the rows of the first question.
    expect(answers.slice(4).map(({ questionId, state, lookupRow }) => [questionId, state, lookupRow])).toEqual([[id(4), "built", 1], [id(4), "built", 2]]);
    expect(coverageOf(answers.map((answer) => answer.unitId), answers)).toMatchObject({ total: 6, errors: [], blocked: false, counts: { built: 4, merged: 1, "not-built": 1, failed: 0 } });
  });

  it("does not change its input", () => {
    const units = deepFreeze(makeUnits(TRADE));
    expect(buildFromUnits({ units, base: baseSet(), choices: ON_LOOKUPS }).lookups).toHaveLength(1);
  });
});
