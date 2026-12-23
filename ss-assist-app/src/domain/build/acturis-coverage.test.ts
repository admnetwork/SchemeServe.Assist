import { describe, expect, it } from "vitest";
import { REFERENCE_SOURCE, referenceSet } from "../../../test/acturis-reference";
import { ACTURIS_FIXTURES, baseSet, loadActurisFixture, makeUnits, type UnitFields } from "../../../test/acturis-units";
import { buildFromUnits } from "./acturis-build";
import { acturisCoverage } from "./acturis-coverage";
import { readActurisWorkbook } from "./acturis-read";
import { CHOICE_GROUPS, NO_CHOICES, type BuildChoices } from "./choices";
import { COVERAGE_TEXT } from "./coverage";
import { buildWithFixedPages } from "./fixed-pages";
import { NO_ANSWER } from "./lookups";
import { TRIGGER_REASON } from "./triggers";
import type { ActurisSource, QuestionUnit } from "./units";

// The coverage of a whole Acturis build (slice 11 Task 14).

const NO_COUNTS = { built: 0, merged: 0, "not-built": 0, failed: 0 };

function sourceOf(units: QuestionUnit[]): ActurisSource {
  const cover = { category: null, policyType: null, productTarget: null };
  return { cover, units, failed: [], blank: [], counts: { questionRows: units.length, answerRows: units.flatMap((unit) => unit.answerRows).length } };
}

const buildOf = (source: ActurisSource, choices: BuildChoices = NO_CHOICES) => buildFromUnits({ units: source.units, base: baseSet(), choices });

const ROWS: UnitFields[] = [
  { question: "Trade" },
  { part: ["Money"], question: "Insurer", type: "Power List", answers: ["Ace", " ace ", "", "Best"] },
  { question: "Detail", triggers: ["Trade = Baker", "Trade = Grocer"] },
  { part: ["Money"], question: "", type: null },
];

describe("acturisCoverage", () => {
  const source = sourceOf(makeUnits(...ROWS));

  it("counts the questions, the answer rows of the lookups, and the triggers, each apart", () => {
    const coverage = acturisCoverage(source, buildOf(source));
    expect(coverage.questions).toMatchObject({ total: 4, counts: { ...NO_COUNTS, built: 3, "not-built": 1 }, errors: [] });
    expect(coverage.answers).toMatchObject({ total: 4, counts: { ...NO_COUNTS, built: 2, merged: 1, "not-built": 1 }, errors: [] });
    expect(coverage.triggers).toMatchObject({ total: 2, counts: { ...NO_COUNTS, "not-built": 2 }, errors: [] });
  });

  it("does not block for a unit that is not built with a reason", () => {
    expect(acturisCoverage(source, buildOf(source)).importBlock).toEqual({ blocked: false, reasons: [] });
  });

  it("gives the counts of each part, for each kind", () => {
    const { questions, answers, triggers } = acturisCoverage(source, buildOf(source));
    expect(questions.parts).toEqual([
      { path: ["Synth Product"], total: 2, counts: { ...NO_COUNTS, built: 2 } },
      { path: ["Synth Product", "Money"], total: 2, counts: { ...NO_COUNTS, built: 1, "not-built": 1 } },
    ]);
    expect(answers.parts).toEqual([{ path: ["Synth Product", "Money"], total: 4, counts: answers.counts }]);
    expect(triggers.parts).toEqual([{ path: ["Synth Product"], total: 2, counts: triggers.counts }]);
  });

  it("lists each open unit in the order of the source, with the data that a view shows", () => {
    const { open } = acturisCoverage(source, buildOf(source));
    const top = { partPath: ["Synth Product"], part: "Synth Product" };
    const money = { partPath: ["Synth Product", "Money"], part: "Money" };
    expect(open).toEqual([
      { kind: "answer", unitId: "with-answers:3002", state: "not-built", reason: NO_ANSWER, sheet: "with-answers", row: 3002, ...money, question: "Insurer", text: "" },
      { kind: "trigger", unitId: "risk-capture:4/trigger:1", state: "not-built", reason: TRIGGER_REASON, sheet: "risk-capture", row: 4, ...top, question: "Detail", text: "Trade = Baker" },
      { kind: "trigger", unitId: "risk-capture:4/trigger:2", state: "not-built", reason: TRIGGER_REASON, sheet: "risk-capture", row: 4, ...top, question: "Detail", text: "Trade = Grocer" },
      { kind: "question", unitId: "risk-capture:5", state: "not-built", reason: "the row has no question", sheet: "risk-capture", row: 5, ...money, question: "" },
    ]);
  });

  it("puts a question before its answer rows and its triggers", () => {
    const failing = buildOf(source);
    const { open } = acturisCoverage(source, { ...failing, records: [], answers: [] });
    expect(open.map((unit) => unit.unitId)).toEqual([
      "risk-capture:2",
      "risk-capture:3",
      "with-answers:3000",
      "with-answers:3001",
      "with-answers:3002",
      "with-answers:3003",
      "risk-capture:4",
      "risk-capture:4/trigger:1",
      "risk-capture:4/trigger:2",
      "risk-capture:5",
    ]);
  });

  it("has no answer rows when a choice uses no lookup", () => {
    const { answers } = acturisCoverage(source, buildOf(source, { groups: { "long-list": "text" }, questions: {} }));
    expect(answers).toMatchObject({ total: 0, parts: [], blocked: false });
  });

  it("blocks for a question, an answer row, and a trigger with no record, and gives each reason with its count", () => {
    const build = buildOf(source);
    const { importBlock } = acturisCoverage(source, { ...build, records: build.records.slice(2), answers: build.answers.slice(1), triggers: [] });
    expect(importBlock.blocked).toBe(true);
    expect(importBlock.reasons).toEqual([
      `2 units failed: ${COVERAGE_TEXT.notPlaced}`,
      // The second answer row is merged into the first one.
      `1 answer row failed: ${COVERAGE_TEXT.notPlaced}`,
      `1 answer row failed: ${COVERAGE_TEXT.mergedNotHeld("with-answers:3000")}`,
      `2 triggers failed: ${COVERAGE_TEXT.notPlaced}`,
    ]);
  });

  it("blocks for a record of an unknown unit and for a second record", () => {
    const build = buildOf(source);
    const { importBlock } = acturisCoverage(source, { ...build, records: [...build.records, build.records[0], { unitId: "x9", state: "built" }] });
    expect(importBlock).toEqual({ blocked: true, reasons: [COVERAGE_TEXT.twice("risk-capture:2"), COVERAGE_TEXT.unknownUnit("x9")] });
  });

  it("blocks when the units do not hold each row of the sheets", () => {
    const { importBlock } = acturisCoverage({ ...source, counts: { ...source.counts, questionRows: 5 } }, buildOf(source));
    expect(importBlock).toEqual({ blocked: true, reasons: ['The places do not hold the 5 rows of the sheet "Risk capture".'] });
  });
});

describe("a row that the reader refuses", () => {
  // The columns: minimum, maximum, part, question, answers, type, follows.
  const header = ["PART_MIN_INSTANCES", "PART_MAX_INSTANCES", "PART", "QUESTION", "AVAILABLE_ANSWERS", "ANSWER_DATA_TYPE", "FOLLOWS"];
  const sheet = (name: string, rows: string[][]) => ({ name, rows: [header, ...rows].map((cells, index) => ({ number: index + 1, cells })) });
  const row = (part: string, question: string, type: string, follows = "") => ["1", "1", part, question, "", type, follows];
  const MONEY = "      Money";
  const read = readActurisWorkbook({
    sheets: [
      sheet("Risk capture", [row("Product", "Trade", "Text"), row(MONEY, "Sum", "Slider"), row(MONEY, "Limit", "Text"), row("  Glass", "Sign", "Text")]),
      sheet("Risk capture with answers", [
        row("Product", "Trade", "Text"),
        row("Product", "Lost", "Text"),
        row(MONEY, "Sum", "Slider", "Trade = Baker"),
        row(MONEY, "Limit", "Text"),
        row("  Glass", "Sign", "Text"),
      ]),
    ],
  });
  if (!read.ok) throw new Error(`refused: ${read.refusal}`);
  const { source } = read;
  const coverage = acturisCoverage(source, buildOf(source));

  it("is a failed unit that blocks the import, and has no trigger", () => {
    expect(coverage.questions).toMatchObject({ total: 5, counts: { ...NO_COUNTS, built: 2, failed: 3 } });
    expect(coverage.triggers.total).toBe(0);
    expect(coverage.importBlock).toEqual({
      blocked: true,
      reasons: [
        "1 unit failed: The answer type is not one that the read knows.",
        "1 unit failed: The spaces before the part are not a multiple of six.",
        '1 unit failed: These answer rows match no row of the sheet "Risk capture".',
      ],
    });
  });

  it("is in the open list in the order of the rows, and the answer rows with no question come last", () => {
    expect(coverage.open.map((unit) => [unit.unitId, unit.part, unit.question, unit.sheet, unit.row])).toEqual([
      ["risk-capture:3", "Money", "Sum", "risk-capture", 3],
      ["risk-capture:5", "Glass", "Sign", "risk-capture", 5],
      ["with-answers:3", "Product", "Lost", "with-answers", 3],
    ]);
  });

  it("counts in its part, or in the part with no path when the read does not know the place of the part", () => {
    expect(coverage.questions.parts.map((part) => [part.path, part.counts.built, part.counts.failed])).toEqual([
      [["Product"], 1, 1],
      [["Product", "Money"], 1, 1],
      [[], 0, 1],
    ]);
  });

  it("stays failed when the build also has a record for it", () => {
    const build = buildOf(source);
    const { questions } = acturisCoverage(source, { ...build, records: [...build.records, { unitId: "risk-capture:3", state: "built" }] });
    expect(questions.counts.failed).toBe(3);
    expect(questions.errors).toEqual([COVERAGE_TEXT.twice("risk-capture:3")]);
  });
});

describe.each([
  { file: ACTURIS_FIXTURES.propertyOwners, total: 190, noQuestion: 1 },
  { file: ACTURIS_FIXTURES.commercialCombined, total: 338, noQuestion: 4 },
])("the coverage of $file", ({ file, total, noQuestion }) => {
  const source = loadActurisFixture(file);
  const parts = buildOf(source).parts;
  const oneOfEach = Object.fromEntries(parts.flatMap((part) => [part, ...part.nested]).map((part) => [part.firstUnitId, 1]));
  // Each third unit that has a question. The lookups and the repeated parts have some of them.
  const leftOut = source.units.filter((unit) => unit.question !== "").filter((_, index) => index % 3 === 0).map((unit) => unit.id);
  const questions = Object.fromEntries(leftOut.map((id) => [id, { kind: "leave-out" as const, reason: "Not used." }]));
  const lastOptions = Object.fromEntries(CHOICE_GROUPS.map((group) => [group.id, group.options[group.options.length - 1].id]));

  it.each<[string, BuildChoices, number]>([
    ["the defaults", NO_CHOICES, 0],
    ["questions that are left out", { groups: {}, questions }, leftOut.length],
    ["one of each repeat", { groups: {}, questions: {}, repeats: oneOfEach }, 0],
    ["the last option of each group", { groups: lastOptions, questions: {} }, 0],
    ["all of these choices", { groups: lastOptions, questions, repeats: oneOfEach }, leftOut.length],
  ])("has totals that equal the counts of the source with %s, and does not block", (_, choices, left) => {
    const build = buildWithFixedPages({ units: source.units, reference: { source: REFERENCE_SOURCE, set: referenceSet() }, choices });
    const coverage = acturisCoverage(source, build);
    expect(build.problems).toEqual([]);
    expect(coverage.importBlock).toEqual({ blocked: false, reasons: [] });
    expect(total).toBe(source.counts.questionRows - source.blank.filter((row) => row.sheet === "risk-capture").length);

    // The answer rows of the units whose question or column in the set is a FileLookup. No two of them have one form name.
    const controls = build.set.questionPages.flatMap((page) => page.questions.flatMap((question) => [question, ...question.columns]));
    const lookupNames = new Set(controls.filter((control) => control.controlType === "FileLookup").map((control) => control.formName));
    const onLookup = new Set(build.items.filter((item) => lookupNames.has(item.formName)).flatMap((item) => item.unitIds));
    const answerRows = source.units.filter((unit) => onLookup.has(unit.id)).flatMap((unit) => unit.answerRows).length;
    const triggers = source.units.reduce((sum, unit) => sum + unit.triggers.length, 0);
    const notBuilt = left + noQuestion;
    expect(coverage.questions).toMatchObject({ total, counts: { built: total - notBuilt, merged: 0, "not-built": notBuilt, failed: 0 } });
    expect(coverage.answers).toMatchObject({ total: answerRows, counts: { "not-built": 0, failed: 0 } });
    expect(coverage.triggers).toMatchObject({ total: triggers, counts: { built: 0, merged: 0, "not-built": triggers, failed: 0 } });

    for (const kind of [coverage.questions, coverage.answers, coverage.triggers]) {
      expect(Object.values(kind.counts).reduce((sum, count) => sum + count, 0)).toBe(kind.total);
      expect(kind.parts.reduce((sum, part) => sum + part.total, 0)).toBe(kind.total);
    }
    expect(coverage.open).toHaveLength(notBuilt + triggers);
  });
});
