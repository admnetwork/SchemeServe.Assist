import { describe, expect, it } from "vitest";
import { REFERENCE_SOURCE, referenceSet } from "../../../test/acturis-reference";
import { ACTURIS_FIXTURES, baseSet, loadActurisFixture, makeUnits, type UnitFields } from "../../../test/acturis-units";
import { ON_LOOKUPS } from "../../../test/lookup-choices";
import { buildFromUnits } from "./acturis-build";
import { COVERAGE_FAULTS, acturisCoverage } from "./acturis-coverage";
import { readActurisWorkbook } from "./acturis-read";
import { CHOICE_GROUPS, NO_CHOICES, type BuildChoices } from "./choices";
import { COVERAGE_TEXT } from "./coverage";
import { buildWithFixedPages } from "./fixed-pages";
import { ANSWER_REASONS, NO_ANSWER } from "./lookups";
import { TRIGGER_REASON } from "./triggers";
import type { ActurisSource, QuestionUnit } from "./units";

// The coverage of a whole Acturis build (slice 11 Task 14).

const NO_COUNTS = { built: 0, merged: 0, "not-built": 0, failed: 0 };

function sourceOf(units: QuestionUnit[]): ActurisSource {
  const cover = { category: null, policyType: null, productTarget: null };
  return { cover, units, failed: [], blank: [], counts: { questionRows: units.length, answerRows: units.flatMap((unit) => unit.answerRows).length } };
}

const buildOf = (source: ActurisSource, choices: BuildChoices = ON_LOOKUPS) => buildFromUnits({ units: source.units, base: baseSet(), choices });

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
      { kind: "answer", unitId: "with-answers:3002", state: "not-built", reason: NO_ANSWER, questionId: "risk-capture:3", sheet: "with-answers", row: 3002, ...money, question: "Insurer", text: "" },
      { kind: "trigger", unitId: "risk-capture:4/trigger:1", state: "not-built", reason: TRIGGER_REASON, questionId: "risk-capture:4", sheet: "risk-capture", row: 4, ...top, question: "Detail", text: "Trade = Baker" },
      { kind: "trigger", unitId: "risk-capture:4/trigger:2", state: "not-built", reason: TRIGGER_REASON, questionId: "risk-capture:4", sheet: "risk-capture", row: 4, ...top, question: "Detail", text: "Trade = Grocer" },
      { kind: "question", unitId: "risk-capture:5", state: "not-built", reason: "the row has no question", questionId: "risk-capture:5", sheet: "risk-capture", row: 5, ...money, question: "" },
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

  it("counts the open units of each question by reason", () => {
    const { openGroups } = acturisCoverage(source, buildOf(source, { groups: { "long-list": "text" }, questions: {} }));
    const top = { partPath: ["Synth Product"], part: "Synth Product" };
    const money = { partPath: ["Synth Product", "Money"], part: "Money" };
    const insurer = { kind: "answer", state: "not-built", questionId: "risk-capture:3", sheet: "with-answers", ...money, question: "Insurer" };
    expect(openGroups).toEqual([
      { ...insurer, row: 3000, reason: ANSWER_REASONS.heldAsText, count: 3 },
      { ...insurer, row: 3002, reason: NO_ANSWER, count: 1 },
      { kind: "trigger", state: "not-built", questionId: "risk-capture:4", sheet: "risk-capture", row: 4, ...top, question: "Detail", reason: TRIGGER_REASON, count: 2 },
      { kind: "question", state: "not-built", questionId: "risk-capture:5", sheet: "risk-capture", row: 5, ...money, question: "", reason: "the row has no question", count: 1 },
    ]);
  });
});

describe("the answer rows of a long list", () => {
  const source = sourceOf(makeUnits(...ROWS));
  const reasons = (from: ActurisSource, choices: BuildChoices) => {
    const { answers, importBlock } = acturisCoverage(from, buildOf(from, choices));
    return { total: answers.total, states: answers.units.map((unit) => unit.reason ?? unit.state), blocked: importBlock.blocked };
  };

  it("are not built when the question is a Text", () => {
    const { heldAsText } = ANSWER_REASONS;
    const text = { total: 4, states: [heldAsText, heldAsText, NO_ANSWER, heldAsText], blocked: false };
    expect(reasons(source, { groups: { "long-list": "text" }, questions: {} })).toEqual(text);
    expect(reasons(source, { groups: {}, questions: { "risk-capture:3": { kind: "option", option: "text" } } })).toEqual(text);
  });

  it("are not built when a lookup cannot hold the list", () => {
    const list = sourceOf(makeUnits({ question: "Kind", type: "Power List", answers: ["Baker", "Baker [retail]"] }));
    const { states, blocked } = reasons(list, ON_LOOKUPS);
    expect(states).toEqual(Array(2).fill(ANSWER_REASONS.noLookup('An answer has the character "]". SchemeServe refuses a quote with that answer on a lookup.')));
    expect(blocked).toBe(false);
    // The person chose Text, so the limit of the lookup is not the reason.
    expect(reasons(list, { groups: { "long-list": "text" }, questions: {} }).states).toEqual(Array(2).fill(ANSWER_REASONS.heldAsText));
  });

  it("are not built when the question is left out", () => {
    const leftOut = ANSWER_REASONS.questionNotBuilt("Not used.");
    expect(reasons(source, { groups: {}, questions: { "risk-capture:3": { kind: "leave-out", reason: "Not used." } } })).toEqual({ total: 4, states: [leftOut, leftOut, NO_ANSWER, leftOut], blocked: false });
  });

  it("are failed when the question is failed in the build, or later", () => {
    const failed = Array(4).fill(ANSWER_REASONS.questionFailed);
    // No row gives the repeat limit of the part "Safe", so the build fails the question.
    const unknown = sourceOf(makeUnits({ question: "Trade" }, { part: ["Safe", "Inner"], question: "Kind", type: "Power List", answers: ["A", "B", "", "C"] }));
    expect(buildOf(unknown).answers.map((answer) => answer.state)).toEqual(Array(4).fill("failed"));
    expect(reasons(unknown, ON_LOOKUPS)).toEqual({ total: 4, states: failed, blocked: true });
    const build = buildOf(source);
    const records = build.records.map((record) => (record.unitId === "risk-capture:3" ? { unitId: record.unitId, state: "failed" as const, reason: "A name clashes." } : record));
    expect(acturisCoverage(source, { ...build, records }).answers.units.map((unit) => unit.reason)).toEqual(failed);
  });

  it("do not include the answers of a short list", () => {
    const short = sourceOf(makeUnits({ question: "Basis", type: "Drop Down", answers: ["A", "B"] }));
    expect(reasons(short, ON_LOOKUPS)).toEqual({ total: 0, states: [], blocked: false });
  });
});

describe("a build that does not hold what its records say", () => {
  const source = sourceOf(makeUnits(...ROWS));
  const build = buildOf(source);
  const block = (change: Partial<typeof build>) => acturisCoverage(source, { ...build, ...change }).importBlock;
  const atAnswer = (row: number) => `row ${row} of the sheet "Risk capture with answers".`;

  it("blocks when the lookups and the answer records are missing", () => {
    expect(block({ lookups: [], answers: [] })).toEqual({ blocked: true, reasons: [`4 answer rows failed. ${COVERAGE_TEXT.notPlaced} The first one is in ${atAnswer(3000)}`] });
  });

  it.each([
    ["no items", { items: [] }],
    ["no pages", { set: { ...build.set, questionPages: [] } }],
    ["no items and no pages", { items: [], set: { ...build.set, questionPages: [] } }],
  ])("blocks for each built question when the build has %s", (_, change) => {
    expect(block(change)).toEqual({
      blocked: true,
      reasons: [
        `3 question rows failed. ${COVERAGE_FAULTS.notInSet} The first one is in row 2 of the sheet "Risk capture".`,
        `4 answer rows failed. ${ANSWER_REASONS.questionFailed} The first one is in ${atAnswer(3000)}`,
      ],
    });
  });

  it("blocks for a question with one item that is not in the set", () => {
    const items = [...build.items, { ...build.items[0], formName: "NotInTheSet" }];
    expect(block({ items }).reasons).toEqual([`1 question row failed. ${COVERAGE_FAULTS.notInSet} The question row is in row 2 of the sheet "Risk capture".`]);
  });

  const lookup = build.lookups[0];
  const body = lookup.record.body as { rows: { rowNumber: number; items: string[] }[] };
  const otherSlot = { ...build.set, questionPages: build.set.questionPages.map((page) => ({ ...page, questions: page.questions.map((question) => (question.fileLookup === String(lookup.sourceId) ? { ...question, fileLookup: "1" } : question)) })) };
  it.each([
    // The merged row leads to a failed row, or it is not held. The row with no answer stays not built.
    ["the lookup does not exist", { lookups: [] }, 3],
    ["the lookup has no rows", { lookups: [{ ...lookup, record: { ...lookup.record, body: { ...body, rows: [] } } }] }, 3],
    ["the lookup has another answer in one row", { lookups: [{ ...lookup, record: { ...lookup.record, body: { ...body, rows: body.rows.map((row) => (row.items[0] === "Best" ? { ...row, items: ["Worst"] } : row)) } } }] }, 1],
    ["the question uses another lookup", { set: otherSlot }, 3],
  ])("blocks for the built answer rows when %s", (_, change, count) => {
    const { reasons } = block(change);
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toContain(`${count} answer row${count === 1 ? "" : "s"} failed. ${COVERAGE_FAULTS.notInLookup}`);
  });
});

describe("the reasons of the import block", () => {
  const source = sourceOf(makeUnits(...ROWS));
  const build = buildOf(source);
  const reasonsOf = (change: Partial<typeof build>) => acturisCoverage(source, { ...build, ...change }).importBlock;
  const QUESTIONS = 'of the sheet "Risk capture".';
  const ANSWERS = 'of the sheet "Risk capture with answers".';

  it("give each failed kind with its count and the first row", () => {
    expect(reasonsOf({ records: build.records.slice(1), answers: build.answers.slice(1), triggers: [] })).toEqual({
      blocked: true,
      reasons: [
        `1 question row failed. ${COVERAGE_TEXT.notPlaced} The question row is in row 2 ${QUESTIONS}`,
        // The second answer row is merged into the first one.
        `1 answer row failed. ${COVERAGE_TEXT.notPlaced} The answer row is in row 3000 ${ANSWERS}`,
        `1 answer row failed. ${COVERAGE_TEXT.mergedNotHeld} The answer row is in row 3001 ${ANSWERS}`,
        `2 triggers failed. ${COVERAGE_TEXT.notPlaced} The first one is in row 4 ${QUESTIONS}`,
      ],
    });
  });

  it.each([
    ["question", { records: [...build.records, build.records[0]] }, `1 question row more than one state. The question row is in row 2 ${QUESTIONS}`],
    ["answer", { answers: [...build.answers, build.answers[0]] }, `1 answer row more than one state. The answer row is in row 3000 ${ANSWERS}`],
    ["trigger", { triggers: [...build.triggers, build.triggers[0]] }, `1 trigger more than one state. The trigger is in row 4 ${QUESTIONS}`],
  ])("name a second state of a %s", (_, change, text) => {
    expect(reasonsOf(change)).toEqual({ blocked: true, reasons: [`Assist has a fault: it gave ${text}`] });
  });

  it.each([
    ["question", { records: [...build.records, { unitId: "risk-capture:99", state: "built" as const }] }, `1 question row that it did not expect. The question row is in row 99 ${QUESTIONS}`],
    ["answer", { answers: [...build.answers, { ...build.answers[0], unitId: "with-answers:99" }] }, `1 answer row that it did not expect. The answer row is in row 99 ${ANSWERS}`],
    ["trigger", { triggers: [...build.triggers, { ...build.triggers[0], id: "risk-capture:2/trigger:9" }] }, `1 trigger that it did not expect. The trigger is in row 2 ${QUESTIONS}`],
  ])("name an unknown %s", (_, change, text) => {
    const result = reasonsOf(change);
    expect(result.blocked).toBe(true);
    expect(result.reasons).toEqual([`Assist has a fault: it gave a state to ${text}`]);
  });

  it("give one reason for all the repeated states of a kind", () => {
    expect(reasonsOf({ answers: [...build.answers, ...build.answers, ...build.answers] }).reasons).toEqual([`Assist has a fault: it gave 4 answer rows more than one state. The first one is in row 3000 ${ANSWERS}`]);
  });

  it("hold no word of the code", () => {
    const texts = [...Object.values(COVERAGE_TEXT), ...Object.values(COVERAGE_FAULTS)];
    for (const text of texts) {
      expect(text).toMatch(/^Assist has a fault: /);
      expect(text).not.toMatch(/record|unit/);
    }
  });

  it("name the sheet when the rows of the sheet and the counted rows differ", () => {
    const { importBlock } = acturisCoverage({ ...source, counts: { ...source.counts, questionRows: 5 } }, build);
    expect(importBlock).toEqual({ blocked: true, reasons: ['Assist has a fault: the sheet "Risk capture" has 5 rows, but Assist counted 4.'] });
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

  it("is a failed unit that blocks the import, and its trigger is not built", () => {
    expect(coverage.questions).toMatchObject({ total: 5, counts: { ...NO_COUNTS, built: 2, failed: 3 } });
    expect(coverage.triggers).toMatchObject({ total: 1, counts: { ...NO_COUNTS, "not-built": 1 }, errors: [] });
    expect(coverage.importBlock).toEqual({
      blocked: true,
      reasons: [
        '1 question row failed. The answer type is not one that the read knows. The question row is in row 3 of the sheet "Risk capture".',
        '1 question row failed. The spaces before the part are not a multiple of six. The question row is in row 5 of the sheet "Risk capture".',
        '1 group of answer rows failed. These answer rows match no row of the sheet "Risk capture". The group of answer rows is in row 3 of the sheet "Risk capture with answers".',
      ],
    });
  });

  it("is in the open list in the order of the rows, and the answer rows with no question come last", () => {
    expect(coverage.open.map((unit) => [unit.unitId, unit.part, unit.question, unit.sheet, unit.row])).toEqual([
      ["risk-capture:3", "Money", "Sum", "risk-capture", 3],
      ["risk-capture:3/trigger:1", "Money", "Sum", "risk-capture", 3],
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

  it("is not built, and does not block, when the person marks it with a reason", () => {
    const refusedRows = { "risk-capture:3": "Not needed.", "risk-capture:5": "Not needed.", "with-answers:3": "Old rows." };
    const choices: BuildChoices = { ...NO_CHOICES, refusedRows };
    const marked = acturisCoverage(source, buildOf(source, choices), choices);
    expect(marked.questions).toMatchObject({ total: 5, counts: { ...NO_COUNTS, built: 2, "not-built": 3 } });
    expect(marked.importBlock).toEqual({ blocked: false, reasons: [] });
    // The trigger of the row stays in the list with its text.
    expect(marked.open.map((unit) => [unit.unitId, unit.state, unit.reason, unit.text])).toEqual([
      ["risk-capture:3", "not-built", "Not needed.", undefined],
      ["risk-capture:3/trigger:1", "not-built", TRIGGER_REASON, "Trade = Baker"],
      ["risk-capture:5", "not-built", "Not needed.", undefined],
      ["with-answers:3", "not-built", "Old rows.", undefined],
    ]);
    const one: BuildChoices = { ...NO_CHOICES, refusedRows: { "risk-capture:3": "Not needed." } };
    expect(acturisCoverage(source, buildOf(source, one), one).importBlock.reasons).toHaveLength(2);
  });

  it("stays failed when the build also has a record for it", () => {
    const build = buildOf(source);
    const { questions } = acturisCoverage(source, { ...build, records: [...build.records, { unitId: "risk-capture:3", state: "built" }] });
    expect(questions.counts.failed).toBe(3);
    expect(questions.errors).toEqual([{ kind: "twice", unitId: "risk-capture:3" }]);
  });
});

describe.each([
  { file: ACTURIS_FIXTURES.propertyOwners, total: 190, noQuestion: 1, answerRows: 2368, merged: 0 },
  { file: ACTURIS_FIXTURES.commercialCombined, total: 338, noQuestion: 4, answerRows: 14_503, merged: 52 },
])("the coverage of $file", ({ file, total, noQuestion, answerRows, merged }) => {
  const source = loadActurisFixture(file);
  const parts = buildOf(source).parts;
  const oneOfEach = Object.fromEntries(parts.flatMap((part) => [part, ...part.nested]).map((part) => [part.firstUnitId, 1]));
  // Each third unit that has a question. The lookups and the repeated parts have some of them.
  const leftOut = source.units.filter((unit) => unit.question !== "").filter((_, index) => index % 3 === 0).map((unit) => unit.id);
  const questions = Object.fromEntries(leftOut.map((id) => [id, { kind: "leave-out" as const, reason: "Not used." }]));
  const lastOptions = Object.fromEntries(CHOICE_GROUPS.map((group) => [group.id, group.options[group.options.length - 1].id]));

  it.each<[string, BuildChoices, number]>([
    ["the defaults", NO_CHOICES, 0],
    ["the long lists on lookups", ON_LOOKUPS, 0],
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

    const triggers = source.units.reduce((sum, unit) => sum + unit.triggers.length, 0);
    const notBuilt = left + noQuestion;
    expect(coverage.questions).toMatchObject({ total, counts: { built: total - notBuilt, merged: 0, "not-built": notBuilt, failed: 0 } });
    // The total of the answer rows does not depend on the choices.
    expect(coverage.answers).toMatchObject({ total: answerRows, counts: { failed: 0 } });
    expect(coverage.triggers).toMatchObject({ total: triggers, counts: { built: 0, merged: 0, "not-built": triggers, failed: 0 } });

    for (const kind of [coverage.questions, coverage.answers, coverage.triggers]) {
      expect(Object.values(kind.counts).reduce((sum, count) => sum + count, 0)).toBe(kind.total);
      expect(kind.parts.reduce((sum, part) => sum + part.total, 0)).toBe(kind.total);
    }
    const answersNotBuilt = coverage.answers.counts["not-built"];
    expect(coverage.open).toHaveLength(notBuilt + triggers + answersNotBuilt);
    expect(coverage.openGroups.reduce((sum, group) => sum + group.count, 0)).toBe(coverage.open.length);
    expect(coverage.openGroups.length).toBeLessThanOrEqual(source.units.length * 2);
    if (choices === ON_LOOKUPS) expect(coverage.answers.counts).toEqual({ ...NO_COUNTS, built: answerRows - merged, merged });
    if (choices === NO_CHOICES || choices.groups["long-list"] === "text") expect(coverage.answers.counts).toEqual({ ...NO_COUNTS, "not-built": answerRows });
  });
});
