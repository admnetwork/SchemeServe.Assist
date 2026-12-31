import { describe, expect, it } from "vitest";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import { questionsInPlay } from "../ingest/in-play";
import type { QuestionSet } from "../question-set/types";
import { CONDITION_REASON, conditionsSchema, MAX_TRIGGERS, readConditions, recordsOf, withConditions, type AskedCondition, type TestedAnswer } from "./spec-conditions";
import { conditionWords, testWords } from "./spec-fault-words";

// The triggers of a warning (slice 18 Task 12): "less than", and two or more conditions that must all be true. A reply of slice 11 cannot
// ask for them. questionsInPlay follows the check of Core line by line, so it proves that a question shows and hides. All values are
// synthetic.

const optional = <T extends object>(field: T) => ({ ...field, required: false });
const table = (name: string, controlType: string) =>
  optional(question(name, controlType, [...[column("Name"), column("Built", "Number"), column("Value", "Money"), column("ValuedYN", "YesNo")].map(optional), { ...column("Warning", "TextArea"), required: true }]));

const PAGES = setWithPages(
  [...[question("Dogs", "Number"), question("LicenceYN", "YesNo"), question("VetYN", "YesNo")].map(optional), { ...question("Warning", "TextArea"), required: true }],
  [table("Kennels", "MultiPage"), table("Runs", "TableControl")],
);
const SET: QuestionSet = { ...PAGES, questionPages: PAGES.questionPages.map((page) => ({ ...page, questionTriggers: [] })), pageTriggers: [] };

const is = (name: string, ...answers: string[]): TestedAnswer => ({ question: name, test: "is", answers });
const over = (name: string, limit: string): TestedAnswer => ({ question: name, test: "more-than", answers: [limit] });
const under = (name: string, limit: string): TestedAnswer => ({ question: name, test: "less-than", answers: [limit] });
const asked = (target: string, first: TestedAnswer, ...and: TestedAnswer[]): AskedCondition => ({ target, hasTarget: true, required: true, ...first, ...(and.length === 0 ? {} : { and }) });

const sectionsOf = (conditions: AskedCondition[]) => [{ sectionId: "warnings", conditions }];
const reasonsOf = (conditions: AskedCondition[], set = SET) => recordsOf(set, sectionsOf(conditions)).map((record) => (record.state === "built" ? "built" : record.reason));
const built = (...conditions: AskedCondition[]) => withConditions(SET, sectionsOf(conditions));
const triggersOf = (set: QuestionSet) => set.questionPages.flatMap(({ questionTriggers }) => questionTriggers).map(({ rules }) => rules.map((rule) => `${rule.testQuestionName} ${rule.testType} "${rule.testValue}" ${rule.testValueType}`));
function inPlay(set: QuestionSet, answers: Record<string, string>) {
  const { questions, unknown, issues } = questionsInPlay(set, answers, "FirstPremium");
  expect([unknown, issues]).toEqual([[], []]);
  return { shown: questions.map(({ name }) => name), required: questions.filter(({ required }) => required).map(({ name }) => name) };
}

describe("a condition with less than", () => {
  const old = built(asked("Kennels_Warning", under("Kennels_Built", "1,900")));

  it("also tests that the answer is not empty, in the same trigger", () => {
    expect(triggersOf(old)).toEqual([['Kennels_Built LESS_THAN "1900" Decimal', 'Kennels_Built NOT_EQUAL "" String']]);
  });

  it("does not show the warning for an empty year of build", () => {
    for (const [year, shows] of [["", false], ["1899", true], ["1900", false], ["2001", false], ["0", true]] as const) {
      expect(inPlay(old, { "Kennels_Built_Row#0": year }).shown.includes("Kennels_Warning_Row#0"), year).toBe(shows);
    }
    expect(inPlay(old, {}).shown).not.toContain("Kennels_Warning_Row#0");
  });

  it("tests each row for itself", () => {
    const { shown, required } = inPlay(old, { "Kennels_Built_Row#0": "1850", "Kennels_Built_Row#1": "", "Kennels_Built_Row#2": "1950", "Kennels_Built_Row#3": "1700" });
    expect(shown.filter((name) => name.startsWith("Kennels_Warning"))).toEqual(["Kennels_Warning_Row#0", "Kennels_Warning_Row#3"]);
    expect(required).toEqual(expect.arrayContaining(["Kennels_Warning_Row#0", "Kennels_Warning_Row#3"]));
  });

  it("needs one number, and a question that holds a number", () => {
    expect(reasonsOf([asked("Warning", under("LicenceYN", "5"))])).toEqual([CONDITION_REASON.notNumber("LicenceYN")]);
    expect(reasonsOf([asked("Warning", { ...under("Dogs", "5"), answers: ["5", "9"] })])).toEqual([CONDITION_REASON.number]);
  });

  it("is not a test that a section reply can give", () => {
    expect(JSON.stringify(conditionsSchema())).not.toContain("less-than");
    expect(readConditions([{ show: ["Warning"], ...under("Dogs", "5") }], "$").issues).toEqual([{ path: "$[0].test", message: "expected one of: is, more-than, at-least" }]);
  });
});

describe("a trigger with two or more conditions", () => {
  it("shows the question only when all of them are true", () => {
    const both = built(asked("Kennels_Warning", over("Kennels_Value", "1000000"), is("Kennels_ValuedYN", "No")));
    expect(triggersOf(both)).toEqual([['Kennels_Value GREATER_THAN "1000000" Decimal', 'Kennels_ValuedYN EQUAL "No" String']]);
    for (const [value, valued, shows] of [["2000000", "No", true], ["2000000", "Yes", false], ["2000000", "", false], ["5", "No", false], ["", "No", false]] as const) {
      expect(inPlay(both, { "Kennels_Value_Row#0": value, "Kennels_ValuedYN_Row#0": valued }).shown.includes("Kennels_Warning_Row#0"), `${value} ${valued}`).toBe(shows);
    }
    // The value of one row and the valuation of another row show no warning.
    expect(inPlay(both, { "Kennels_Value_Row#0": "2000000", "Kennels_ValuedYN_Row#0": "Yes", "Kennels_ValuedYN_Row#1": "No" }).shown.filter((name) => name.startsWith("Kennels_Warning"))).toEqual([]);
  });

  it("joins a column with a question of the policy, and takes three conditions", () => {
    const three = built(asked("Kennels_Warning", is("LicenceYN", "No"), under("Kennels_Built", "1900"), over("Kennels_Value", "5")));
    const answers = { LicenceYN: "No", "Kennels_Built_Row#0": "1850", "Kennels_Value_Row#0": "6" };
    expect(inPlay(three, answers).shown).toContain("Kennels_Warning_Row#0");
    for (const name of Object.keys(answers)) expect(inPlay(three, { ...answers, [name]: "" }).shown, name).not.toContain("Kennels_Warning_Row#0");
  });

  it("gives one trigger for each combination of the ways to be true", () => {
    const ways = built(asked("Warning", { question: "Dogs", test: "at-least", answers: ["5"] }, is("LicenceYN", "Yes", "No")));
    expect(triggersOf(ways)).toEqual([
      ['Dogs GREATER_THAN "5" Decimal', 'LicenceYN EQUAL "Yes" String'],
      ['Dogs GREATER_THAN "5" Decimal', 'LicenceYN EQUAL "No" String'],
      ['Dogs EQUAL "5" Decimal', 'LicenceYN EQUAL "Yes" String'],
      ['Dogs EQUAL "5" Decimal', 'LicenceYN EQUAL "No" String'],
    ]);
    expect(inPlay(ways, { Dogs: "5", LicenceYN: "" }).shown).not.toContain("Warning");
    expect(inPlay(ways, { Dogs: "5", LicenceYN: "No" }).shown).toContain("Warning");
  });

  it("keeps the names and the answers of the set in the record", () => {
    expect(recordsOf(SET, sectionsOf([asked("Kennels_Warning", over("value", "£5"), is("kennels_valuedyn", "no"))]))).toEqual([
      { id: "warnings/condition:1", sectionId: "warnings", target: "Kennels_Warning", state: "built", ...over("Kennels_Value", "5"), and: [is("Kennels_ValuedYN", "No")] },
    ]);
  });

  it("is not built when one of the conditions is wrong, and the question then always shows and is optional", () => {
    const wrong = asked("Warning", over("Dogs", "5"), is("Cats", "Yes"));
    expect(reasonsOf([wrong])).toEqual([CONDITION_REASON.missing("Cats")]);
    expect(triggersOf(built(wrong))).toEqual([]);
    expect(inPlay(built(wrong), {}).shown).toContain("Warning");
    expect(inPlay(built(wrong), {}).required).not.toContain("Warning");
  });

  it("cannot test a row of another table, also in its second condition", () => {
    expect(reasonsOf([asked("Kennels_Warning", over("Kennels_Value", "5"), under("Runs_Built", "1900"))])).toEqual([CONDITION_REASON.otherTable("Runs_Built")]);
  });

  // For a question outside the table, Core looks for a row that matches each condition by itself (RES:47-67). An empty year in one row and
  // a new building in another row would then show the warning for a building before 1900.
  it("cannot test the rows of a table two times from outside it, also for less than", () => {
    expect(reasonsOf([asked("Warning", over("Kennels_Value", "5"), is("Kennels_ValuedYN", "No"))])).toEqual([CONDITION_REASON.rowsTwice("Kennels")]);
    expect(reasonsOf([asked("Warning", under("Kennels_Built", "1900"))])).toEqual([CONDITION_REASON.rowsTwice("Kennels")]);
    expect(reasonsOf([asked("Warning", over("Kennels_Value", "5"), is("LicenceYN", "No"))])).toEqual(["built"]);
  });

  it("is in a loop when one of its conditions leads back to the question", () => {
    expect(reasonsOf([asked("VetYN", is("LicenceYN", "Yes"), over("Dogs", "5")), asked("Dogs", is("VetYN", "Yes"))])).toEqual([CONDITION_REASON.loop, CONDITION_REASON.loop]);
  });

  it("is not built on a column when the table has a condition of its own, also in its second condition", () => {
    const conditions = [asked("Kennels", is("LicenceYN", "Yes")), asked("Warning", over("Dogs", "5"), over("Kennels_Value", "5"))];
    expect(reasonsOf(conditions)).toEqual(["built", CONDITION_REASON.hiddenTable("Kennels")]);
  });

  it("keeps a column of a TableControl required when one condition reads its row, because a table with no row does not pass it", () => {
    const requiredWith = (answers: Record<string, string>, ...conditions: [TestedAnswer, ...TestedAnswer[]]) => inPlay(built(asked("Runs_Warning", ...conditions)), answers).required.filter((name) => name.startsWith("Runs_"));
    const before1900 = [is("LicenceYN", "No"), under("Runs_Built", "1900")] as const;
    expect(requiredWith({ LicenceYN: "No" }, ...before1900)).toEqual([]);
    expect(requiredWith({ LicenceYN: "No", "Runs_Built_Row#1": "1850" }, ...before1900)).toEqual(["Runs_Warning_Row#1"]);
    // With two questions outside the table, the column would stop a quote with no row, so it is optional.
    expect(requiredWith({ LicenceYN: "No", VetYN: "No" }, is("LicenceYN", "No"), is("VetYN", "No"))).toEqual([]);
  });

  it("is not built when it needs too many triggers, and the limit is for all conditions of the question", () => {
    const wide = (count: number) => ({ question: "Dogs", test: "is" as const, answers: Array.from({ length: count }, (_, index) => String(index + 1)) });
    const both = is("LicenceYN", "Yes", "No");
    expect(reasonsOf([asked("Warning", wide(MAX_TRIGGERS / 2), both)])).toEqual(["built"]);
    expect(reasonsOf([asked("Warning", wide(MAX_TRIGGERS / 2 + 1), both)])).toEqual([CONDITION_REASON.tooMany(MAX_TRIGGERS + 2)]);
    // Without the check before the join, this one would make 10^12 triggers.
    const huge = wide(1000);
    expect(reasonsOf([asked("Warning", huge, huge, huge, huge)])).toEqual([CONDITION_REASON.tooMany(1e12)]);
    const half = asked("Warning", wide(MAX_TRIGGERS / 2), is("LicenceYN", "Yes"));
    expect(reasonsOf([half, half, half])).toEqual(Array(3).fill(CONDITION_REASON.tooMany((MAX_TRIGGERS * 3) / 2)));
    // A condition of slice 11 has one trigger for each answer, and it has no limit.
    expect(reasonsOf([asked("Warning", wide(MAX_TRIGGERS * 2))])).toEqual(["built"]);
  });

  it("has words that name each condition", () => {
    const records = recordsOf(SET, sectionsOf([asked("Kennels_Warning", under("Kennels_Built", "1900"), is("LicenceYN", "No")), asked("Kennels_Warning", over("Dogs", "5"))]));
    expect(conditionWords(records, (name) => name)).toBe('"Kennels_Built" is less than 1900 and "LicenceYN" is No, or "Dogs" is more than 5');
  });
});

// Only code gives these two tests, for a warning (slice 18 Task 13).
describe("the tests is-not and at-most", () => {
  const test = (name: string, kind: "is-not" | "at-most", ...answers: string[]): TestedAnswer => ({ question: name, test: kind, answers });
  const showsFor = (condition: AskedCondition, name: string, answers: readonly string[]) => answers.filter((answer) => inPlay(built(condition), { [name]: answer }).shown.includes(condition.target));

  it("shows the question for each other answer of a list, and not for an empty answer", () => {
    expect(triggersOf(built(asked("Warning", test("LicenceYN", "is-not", "Yes"))))).toEqual([['LicenceYN EQUAL "No" String']]);
    expect(showsFor(asked("Warning", test("LicenceYN", "is-not", "Yes")), "LicenceYN", ["", "Yes", "No"])).toEqual(["No"]);
    expect(reasonsOf([asked("Warning", test("LicenceYN", "is-not", "Yes", "No"))])).toEqual([CONDITION_REASON.noOther("LicenceYN")]);
    expect(reasonsOf([asked("Warning", test("LicenceYN", "is-not", "Maybe"))])).toEqual([CONDITION_REASON.option("Maybe", "LicenceYN", ["Yes", "No"])]);
  });

  it("excludes each number, and an empty answer", () => {
    expect(triggersOf(built(asked("Warning", test("Dogs", "is-not", "5", "7"))))).toEqual([['Dogs NOT_EQUAL "5" Decimal', 'Dogs NOT_EQUAL "7" Decimal', 'Dogs NOT_EQUAL "" String']]);
    expect(showsFor(asked("Warning", test("Dogs", "is-not", "5", "7")), "Dogs", ["", "0", "5", "6", "7"])).toEqual(["0", "6"]);
  });

  it("includes the limit of at-most, and not an empty answer", () => {
    expect(showsFor(asked("Warning", test("Dogs", "at-most", "5")), "Dogs", ["", "0", "4", "5", "6"])).toEqual(["0", "4", "5"]);
    expect(showsFor(asked("Warning", test("Dogs", "at-most", "0")), "Dogs", ["", "0", "1"])).toEqual(["0"]);
    expect(inPlay(built(asked("Kennels_Warning", test("Kennels_Built", "at-most", "1900"))), { "Kennels_Built_Row#0": "1900", "Kennels_Built_Row#1": "" }).shown.filter((name) => name.startsWith("Kennels_Warning"))).toEqual(["Kennels_Warning_Row#0"]);
  });

  it("builds a limit of 0 for a condition of code, because the trigger also tests for an empty answer", () => {
    const byCode = (kind: "is" | "at-least", ...answers: string[]): AskedCondition => ({ ...asked("Warning", { question: "Dogs", test: kind, answers }), and: [] });
    expect(triggersOf(built(byCode("is", "0", "7")))).toEqual([['Dogs EQUAL "0" Decimal', 'Dogs NOT_EQUAL "" String'], ['Dogs EQUAL "7" Decimal']]);
    expect(showsFor(byCode("is", "0"), "Dogs", ["", "0", "1"])).toEqual(["0"]);
    expect(showsFor(byCode("at-least", "0"), "Dogs", ["", "0", "1"])).toEqual(["0", "1"]);
    // A section reply gives no "and", so its condition is as before.
    expect(reasonsOf([asked("Warning", is("Dogs", "0"))])).toEqual([CONDITION_REASON.zero]);
    expect(reasonsOf([asked("Warning", { question: "Dogs", test: "at-least", answers: ["0"] })])).toEqual([CONDITION_REASON.zero]);
  });

  it("tests for a box with no tick only beside a condition that needs an answer", () => {
    const box = <T extends object>(field: T): T => ({ ...field, controlType: "CheckBox" });
    const set: QuestionSet = {
      ...SET,
      questionPages: SET.questionPages.map((page) => ({
        ...page,
        questions: page.questions.map((one) => (one.formName === "VetYN" ? box(one) : { ...one, columns: one.columns.map((cell) => (cell.formName === "ValuedYN" ? box(cell) : cell)) })),
      })),
    };
    const make = (...conditions: AskedCondition[]) => withConditions(set, sectionsOf(conditions));
    const unticked = test("VetYN", "is-not", "ticked");
    const both = make(asked("Warning", unticked, is("LicenceYN", "Yes")));
    expect(triggersOf(both)).toEqual([['VetYN NOT_EQUAL "checked" String', 'LicenceYN EQUAL "Yes" String']]);
    for (const [answers, shows] of [[{}, false], [{ LicenceYN: "Yes" }, true], [{ LicenceYN: "Yes", VetYN: "checked" }, false], [{ LicenceYN: "No" }, false]] as const) expect(inPlay(both, answers).shown.includes("Warning"), JSON.stringify(answers)).toBe(shows);
    expect(reasonsOf([asked("Warning", unticked)], set)).toEqual([CONDITION_REASON.fromStart]);
    expect(reasonsOf([asked("Kennels_Warning", unticked, test("Kennels_ValuedYN", "is-not", "ticked"))], set)).toEqual([CONDITION_REASON.fromStart]);
    // With no row, Core tests a column of a TableControl one time. A required one would then stop the quote.
    const cell = test("Runs_ValuedYN", "is-not", "ticked");
    expect(inPlay(make(asked("Runs_Warning", cell, is("LicenceYN", "Yes"))), { LicenceYN: "Yes" }).required).not.toContain("Runs_Warning");
    expect(inPlay(make(asked("Runs_Warning", cell, over("Runs_Value", "5"))), { "Runs_Value_Row#1": "6" }).required).toContain("Runs_Warning_Row#1");
  });

  it("has words for a person", () => {
    expect(["is-not", "at-most"].map((kind) => testWords(test("Dogs", kind as "is-not", "5")))).toEqual(["not 5", "5 or less"]);
  });
});
