import { describe, expect, it } from "vitest";
import { question } from "../../../../test/question-set-builder";
import { yesNo } from "../../../../test/rating-fixed";
import { answers, anyAnswer, givenCell, givenItem, type UnitId } from "../../../../test/rating-read";
import { caseOf, netsOf, review, school, set as schoolSet } from "../../../../test/rating-school";
import type { QuestionSet } from "../../question-set/types";
import { checkResult } from "../rules/result";
import { changeResult } from "./edits";
import type { GivenItem, GivenMatch } from "./reply";
import { ratingOf, reviewRating, withTax } from "./review";
import { RATING_SETTINGS } from "./settings";

// A loading by the number of rows of a table, such as the accidents that the client lists (slice 12 Part B Task 24). The hand calculations
// are in the comments.

const TEXT = "- Ticket income: £3.00 for each £1,000 of the ticket sales\n- Accidents in the last three years. No accident gives 5% off. One accident, no change. Two accidents, add 20%";
const COUNT = "Accidents_RowCount";
const setOf = (text: string, more: string[] = []): QuestionSet => ({
  ...schoolSet,
  questionPages: schoolSet.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, yesNo("AccidentsYN"), { ...question("Accidents", "TableControl"), text }, ...more.map((one) => ({ ...question(`Other${one.length}`, "TableControl"), text: one }))] } : page)),
});
const SAME = setOf("Details of each accident in the last 3 years");
const NO_TABLE: QuestionSet = { ...SAME, questionPages: SAME.questionPages.map((page) => ({ ...page, questions: page.questions.map((one) => (one.formName === "Accidents" ? { ...one, formName: "Horses2", text: "Details of each horse" } : one)) })) };
const count = (from: string | null, to = from): GivenMatch => ({ answers: null, from, to });
const accidents = (id: UnitId, more: Partial<GivenItem> = {}) =>
  givenItem("Accidents", "loading", [
    givenCell(id("- Accidents"), "None", "5", [answers("No"), anyAnswer], { isDiscount: true }),
    givenCell(id("- Accidents"), "One", null, [answers("Yes"), count("1")], { result: "no-change" }),
    givenCell(id("- Accidents"), "Two", "20", [answers("Yes"), count("2")]),
  ], { factors: [{ question: "AccidentsYN", fact: "Any accidents" }, { question: null, fact: "The number of accidents in the last three years" }], ...more });
const read = (set = SAME, item: (id: UnitId) => GivenItem = accidents, text = TEXT) => school((items, id) => [...items, item(id)], text, undefined, set);
const own = ({ spec }: ReturnType<typeof read>, set = SAME) => reviewRating({ read: withTax(spec), set, edits: [], settings: RATING_SETTINGS, cases: [], rules: { levels: [7] } });
const periodAsk = (found: ReturnType<typeof own>) => found.open.filter(({ reason }) => /counts each row/.test(reason)).map(({ blocks, reason }) => [blocks ?? false, reason]);

describe("A loading by the number of rows of a table", () => {
  it("prices the count, and both calculations agree", () => {
    const got = read();
    expect([got.aside, got.wrong]).toEqual([[], []]);
    expect(got.spec.items.find(({ label }) => label === "Accidents")!.factors.map(({ question: name }) => name)).toEqual(["AccidentsYN", COUNT]);
    const cases = [["No", "0"], ["Yes", "1"], ["Yes", "2"]].map(([AccidentsYN, rows]) => caseOf({ SaddlesYN: "No", TicketsYN: "No", AccidentsYN: AccidentsYN!, [COUNT]: rows! }));
    // The stables are 400: 400 x 0.95, 400, 400 x 1.20.
    expect(netsOf(review(cases, got, RATING_SETTINGS, SAME))).toEqual(["380.00", "400.00", "480.00"]);
    expect([own(got).faults, own(got).notEqual]).toEqual([[], []]);
  });

  it("writes the condition that SchemeServe has for the rows of a table", () => {
    const { rating } = ratingOf(withTax(read().spec), SAME, RATING_SETTINGS, "12");
    const conditions = rating.ok ? rating.built.body.tables.flatMap(({ rows }) => rows.flatMap((row) => row.conditions)) : [];
    expect(conditions.filter(({ parameter }) => parameter?.startsWith("Accidents") && parameter !== "AccidentsYN").map(({ name, parameter, value }) => [name, parameter, value])).toEqual([["TableRowCount", "Accidents", "NOT_USED"], ["TableRowCount", "Accidents", "2-2"]]);
  });

  it("does not ask about the period when the table has the same one", () => {
    expect(periodAsk(own(read()))).toEqual([[false, 'Assist counts each row of "Details of each accident in the last 3 years".']]);
  });

  it.each([
    ["the table has no period", "Details of each accident"],
    ["the table has another period", "Details of each accident in the past 5 years"],
  ])("asks the person when %s", (_, text) => {
    const set = setOf(text);
    expect(periodAsk(own(read(set), set))).toEqual([[true, expect.stringMatching(new RegExp(`^Assist counts each row of "${text}"\\. The specification says: ".*Say if each row counts\\.$`))]]);
  });

  it("asks when only the table has a period", () => {
    const text = TEXT.replace(" in the last three years", "");
    const got = read(SAME, (id) => accidents(id, { factors: [{ question: "AccidentsYN", fact: "Any accidents" }, { question: null, fact: "The number of accidents" }] }), text);
    expect(periodAsk(own(got))).toEqual([[true, expect.stringMatching(/^Assist counts each row of "Details of each accident in the last 3 years"\. The specification says: /)]]);
  });

  it.each([
    ["no table has the thing", NO_TABLE, "The number of accidents in the last three years"],
    ["two tables have it", setOf("Details of each accident", ["Accident reports"]), "The number of accidents in the last three years"],
    ["the fact is not a count", SAME, "The cost of the accidents in the last three years"],
    ["the thing is another one", SAME, "The number of riders with an accident"],
  ])("stays out of the rating when %s", (_, set, fact) => {
    const got = read(set, (id) => accidents(id, { factors: [{ question: "AccidentsYN", fact: "Any accidents" }, { question: null, fact }] }));
    expect(got.aside.map(({ reasons }) => reasons)).toEqual([[`No question asks this: ${fact}`]]);
  });
});

describe("A count above the last band", () => {
  const higher = (item: ReturnType<typeof read>["spec"]["items"][number] | undefined) => item?.cells.filter(({ noRate }) => noRate !== undefined);
  const accidentsOf = (got: ReturnType<typeof read>) => got.spec.items.find(({ label }) => label === "Accidents");
  const withCells = (change: (cells: GivenItem["cells"], id: UnitId) => GivenItem["cells"], text = TEXT) => read(SAME, (id) => { const item = accidents(id); return { ...item, cells: change(item.cells, id) }; }, text);

  it("refers by default, with a rule that counts the rows", () => {
    const got = read();
    expect(higher(accidentsOf(got))).toEqual([expect.objectContaining({ label: "3 or more", state: "refer", when: [{ kind: "answers", answers: ["Yes"] }, { kind: "range", from: "3" }], noRate: 'The specification gives no loading for 3 or more rows of "Details of each accident in the last 3 years".' })]);
    const found = own(got);
    expect([found.faults, found.notEqual]).toEqual([[], []]);
    expect(found.referCells.filter(({ itemLabel }) => itemLabel === "Accidents")).toMatchObject([{ label: "3 or more", state: "refers", level: 7 }]);
    expect(found.open.filter(({ reason }) => reason.includes("3 or more"))).toEqual([expect.objectContaining({ does: "Refer these cases" })]);
    const at = (rows: string) => caseOf({ SaddlesYN: "No", TicketsYN: "No", AccidentsYN: "Yes", [COUNT]: rows });
    expect(review([at("2"), at("4")], got, RATING_SETTINGS, SAME).examples.map(({ now }) => now.text)).toEqual([null, "Refers."]);
  });

  it("takes a loading that the person types", () => {
    const text = TEXT.replace(" in the last three years", "");
    const got = read(SAME, (id) => accidents(id, { factors: [{ question: "AccidentsYN", fact: "Any accidents" }, { question: null, fact: "The number of accidents" }] }), text);
    const all = withTax(got.spec);
    const item = accidentsOf({ ...got, spec: all })!;
    const edits = changeResult(all, [], item.id, item.cells.length - 1, { state: "built", value: "35" });
    const found = reviewRating({ read: all, set: SAME, edits, settings: RATING_SETTINGS, cases: [{ id: "a", label: "", priced: caseOf({ SaddlesYN: "No", TicketsYN: "No", AccidentsYN: "Yes", [COUNT]: "4" }) }], rules: { levels: [7] } });
    expect([found.faults, found.notEqual]).toEqual([[], []]);
    // 400 x 1.35
    expect(netsOf(found)).toEqual(["540.00"]);
  });

  it("is not there when a cell of the specification covers it", () => {
    const text = `${TEXT}. Three or more accidents refer`;
    const got = withCells((cells, id) => [...cells, givenCell(id("- Accidents"), "Three or more", null, [answers("Yes"), count("3", null)], { result: "refer" })], text);
    expect([got.aside, got.wrong, higher(accidentsOf(got))]).toEqual([[], [], []]);
    const open = (words: string) => withCells((cells) => cells.map((cell) => (cell.label === "Two" ? { ...cell, when: [answers("Yes"), count("2", null)] } : cell)), words);
    expect(higher(accidentsOf(open(TEXT.replace("Two accidents", "Two or more accidents"))))).toEqual([]);
    // The text has no word for an open end, so three accidents have no loading in it.
    expect(higher(accidentsOf(open(TEXT)))?.map(({ label, state }) => [label, state])).toEqual([["3 or more", "refer"]]);
  });

  it("is for each other answer by itself", () => {
    const text = "- Ticket income: £3.00 for each £1,000 of the ticket sales\n- Accidents in the last three years. For dressage, one accident adds 10%. For jumping, one accident adds 15% and two accidents add 20%";
    const got = read(SAME, (id) => accidents(id, {
      factors: [{ question: "Discipline", fact: "The kind" }, { question: null, fact: "The number of accidents in the last three years" }],
      cells: [givenCell(id("- Accidents"), "Dressage", "10", [answers("Dressage"), count("1")]), givenCell(id("- Accidents"), "Jumping, one", "15", [answers("Jumping"), count("1")]), givenCell(id("- Accidents"), "Jumping, two", "20", [answers("Jumping"), count("2")])],
    }), text);
    expect(higher(accidentsOf(got))?.map(({ label, when }) => [label, when[0]])).toEqual([["Dressage, 2 or more", { kind: "answers", answers: ["Dressage"] }], ["Jumping, 3 or more", { kind: "answers", answers: ["Jumping"] }]]);
  });

  it("gets no second rule when the specification refers it in a rule", () => {
    const checked = checkResult({ unitId: "u", kind: "refer", anyOf: [[{ question: "Accidents", measure: "row-count", test: "more-than", answers: ["2"] }]], reason: "r", authorityLevel: 5, endorsement: null, untested: null, untestedKinds: [] }, { set: SAME, endorsements: [] });
    if (!checked.ok) throw new Error(JSON.stringify(checked.faults));
    const found = reviewRating({ read: withTax(read().spec), set: SAME, edits: [], settings: RATING_SETTINGS, cases: [], rules: { levels: [7], accepted: [{ result: checked.result, reference: "R8" }] } });
    expect(found.referCells.filter(({ itemLabel }) => itemLabel === "Accidents")).toMatchObject([{ state: "refers-already", references: ["R8"] }]);
  });
});
