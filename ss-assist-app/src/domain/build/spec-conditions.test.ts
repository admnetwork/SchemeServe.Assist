import { describe, expect, it } from "vitest";
import { addColumns, addPage, addQuestion, addTable, item, type SectionReplyJson } from "../../../test/spec-build";
import { questionsInPlay } from "../ingest/in-play";
import type { QuestionSet, QuestionTrigger } from "../question-set/types";
import { newSchemeSet } from "./new-scheme-set";
import { SECTION_REPLY_SCHEMA, conditionRecords, parseSectionReply, recordSection, startBuild, type SpecBuild } from "./spec-build";
import { CONDITION_REASON, type ConditionTest } from "./spec-conditions";
import { specResult, specReview } from "./spec-result";

// The conditions of a specification build (slice 11 Task 31): the question that controls another one, and the answers that
// show it. questionsInPlay follows the check of Core line by line, so it proves that a question shows and hides. All values
// are synthetic.

const A = "section-1";
const B = "section-2";
const DROP = (...values: string[]) => ({ controlType: "DropDown", options: values.map((value) => ({ key: value, value })) });
const YES_NO = { controlType: "YesNo" };

type ConditionJson = { show: string[]; question: string; test: ConditionTest; answers: string[] };
const when = (question: string, answers: string[], show: string[], test: ConditionTest = "is"): ConditionJson => ({ show, question, test, answers });

function record(build: SpecBuild, sectionId: string, reply: SectionReplyJson & { conditions?: ConditionJson[] }): SpecBuild {
  const parsed = parseSectionReply(reply);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return recordSection(build, sectionId, { reply: parsed.reply });
}

const start = (base: QuestionSet = newSchemeSet()) => startBuild(base, [{ title: "Client Details", sectionIds: [A, B] }]);
const build = (operations: object[], ...conditions: ConditionJson[]) => record(start(), A, { operations, conditions, notBuilt: null });

const triggersOf = ({ set }: SpecBuild): QuestionTrigger[] => set.questionPages.flatMap((page) => page.questionTriggers);
const testsOf = (of: SpecBuild) => triggersOf(of).map(({ targetQuestion, rules }) => [targetQuestion, ...rules.map((rule) => `${rule.testQuestionName} ${rule.testType} ${rule.testValue} ${rule.testValueType}`)].join(": "));
const questionOf = ({ set }: SpecBuild, name: string) => set.questionPages.flatMap((page) => page.questions).find(({ formName }) => formName === name)!;
const columnOf = (of: SpecBuild, table: string, name: string) => questionOf(of, table).columns.find(({ formName }) => formName === name)!;
const reasonsOf = (of: SpecBuild) => conditionRecords(of).map((found) => (found.state === "built" ? "built" : found.reason));
// The names that Core asks for, and of those the names that it needs an answer for.
function inPlay({ set }: SpecBuild, answers: Record<string, string>) {
  const { questions, unknown, issues } = questionsInPlay(set, answers, "FirstPremium");
  expect([unknown, issues]).toEqual([[], []]);
  return { shown: questions.map(({ name }) => name), required: questions.filter(({ required }) => required).map(({ name }) => name) };
}

const HULL = [addQuestion("Page1", "MooredYN", YES_NO), addQuestion("Page1", "MooringName", { required: true })];

describe("a condition on a question of a page", () => {
  const moored = build(HULL, when("MooredYN", ["Yes"], ["MooringName"]));

  it("gives the trigger in the form that Core reads back, on the page of the question that it shows", () => {
    expect(moored.set.questionPages.find(({ questionPageId }) => questionPageId === "Page1")!.questionTriggers).toEqual([
      {
        action: "Show",
        targetQuestion: "MooringName",
        rules: [{ testQuestionName: "MooredYN", warningText: null, testValue: "Yes", testParameter: "", testParameterColumnIndex: 1, testType: "EQUAL", testValueType: "String", actionType: "DisplayTrigger" }],
      },
    ]);
    expect(conditionRecords(moored)).toEqual([{ id: `${A}/condition:1`, sectionId: A, target: "MooringName", question: "MooredYN", test: "is", answers: ["Yes"], state: "built" }]);
  });

  it("shows the question for the answer only, and Core needs no answer for the hidden question", () => {
    expect(inPlay(moored, { MooredYN: "No" }).shown).not.toContain("MooringName");
    expect(inPlay(moored, {}).required).not.toContain("MooringName");
    expect(inPlay(moored, { MooredYN: "Yes" }).required).toContain("MooringName");
  });

  it("clears the answer of a question that hides, and changes no question without a condition", () => {
    expect(questionOf(moored, "MooringName")).toMatchObject({ required: true, resetIfHidden: true });
    expect(questionOf(moored, "MooredYN")).toMatchObject({ required: false, resetIfHidden: false });
  });

  it("shows a question for each of more answers, with one trigger for each, because Core joins Show triggers with or", () => {
    const kinds = build([addQuestion("Page1", "HullKind", DROP("Steel", "Wood", "Glass fibre")), addQuestion("Page1", "HullNote")], when("HullKind", ["steel ", "Glass  Fibre"], ["HullNote"]));
    expect(testsOf(kinds)).toEqual(["HullNote: HullKind EQUAL Steel String", "HullNote: HullKind EQUAL Glass fibre String"]);
    for (const [answer, shows] of [["Steel", true], ["Wood", false], ["Glass fibre", true]] as const) expect(inPlay(kinds, { HullKind: answer }).shown.includes("HullNote"), answer).toBe(shows);
  });

  // Core reads the test value of EQUAL as a number, a date, or a boolean when it can (SER:881-899).
  it("compares an option that Core can read as a number or a date as a text", () => {
    const berths = build([addQuestion("Page1", "Berths", DROP("0", "3", "3+", "1-5")), addQuestion("Page1", "BerthNote")], when("Berths", ["0", "3", "1-5"], ["BerthNote"]));
    expect(testsOf(berths)).toEqual(["BerthNote: Berths REGEX ^0$ String", "BerthNote: Berths REGEX ^3$ String", "BerthNote: Berths REGEX ^1-5$ String"]);
    for (const [answer, shows] of [["", false], ["0", true], ["3", true], ["3+", false], ["1-5", true]] as const) expect(inPlay(berths, { Berths: answer }).shown.includes("BerthNote"), answer).toBe(shows);
    const plus = build([addQuestion("Page1", "Berths", DROP("3", "3+")), addQuestion("Page1", "BerthNote")], when("Berths", ["3+"], ["BerthNote"]));
    expect(testsOf(plus)).toEqual(["BerthNote: Berths REGEX ^3\\+$ String"]);
    expect(inPlay(plus, { Berths: "3" }).shown).not.toContain("BerthNote");
  });

  it("tests a tick box for the value that Core gives a tick", () => {
    const tick = build([addQuestion("Page1", "RacingUse", { controlType: "CheckBox" }), addQuestion("Page1", "RacingClub")], when("RacingUse", ["Yes"], ["RacingClub"]));
    expect(testsOf(tick)).toEqual(["RacingClub: RacingUse EQUAL checked String"]);
  });

  it("compares a number with one number, also at the limit", () => {
    const number = (test: ConditionTest, answer: string) => build([addQuestion("Page1", "EnginePower", { controlType: "Number" }), addQuestion("Page1", "EngineNote")], when("EnginePower", [answer], ["EngineNote"], test));
    expect(testsOf(number("is", "2"))).toEqual(["EngineNote: EnginePower EQUAL 2 Decimal"]);
    const more = number("more-than", "0");
    expect(testsOf(more)).toEqual(["EngineNote: EnginePower GREATER_THAN 0 Decimal"]);
    for (const [answer, shows] of [["", false], ["0", false], ["1", true]] as const) expect(inPlay(more, { EnginePower: answer }).shown.includes("EngineNote"), answer).toBe(shows);
    const least = number("at-least", "£2,500.50");
    expect(testsOf(least)).toEqual(["EngineNote: EnginePower GREATER_THAN 2500.50 Decimal", "EngineNote: EnginePower EQUAL 2500.50 Decimal"]);
    for (const [answer, shows] of [["", false], ["2500", false], ["2500.5", true], ["9000", true]] as const) expect(inPlay(least, { EnginePower: answer }).shown.includes("EngineNote"), answer).toBe(shows);
  });

  it("tests a question of an earlier section on another page, and finds a name in another case", () => {
    const first = build([addQuestion("Page1", "MooredYN", YES_NO)]);
    const second = record(first, B, { operations: [addPage("PageHull", "Hull"), addQuestion("PageHull", "MooringName", { required: true })], conditions: [when("mooredyn", ["yes"], ["MooringName"])], notBuilt: null });
    expect(second.set.questionPages.find(({ questionPageId }) => questionPageId === "PageHull")!.questionTriggers).toHaveLength(1);
    expect(testsOf(second)).toEqual(["MooringName: MooredYN EQUAL Yes String"]);
    expect(inPlay(second, { MooredYN: "Yes" }).shown).toContain("MooringName");
    expect(inPlay(second, { MooredYN: "No" }).shown).not.toContain("MooringName");
  });

  it("shows a question when one of two conditions is true, and hides a chain when its first question hides", () => {
    const either = build([...HULL, addQuestion("Page1", "RacingYN", YES_NO)], when("MooredYN", ["Yes"], ["MooringName"]), when("RacingYN", ["Yes"], ["MooringName"]));
    expect(inPlay(either, { RacingYN: "Yes" }).shown).toContain("MooringName");
    const chain = build([addQuestion("Page1", "RacingYN", YES_NO), ...HULL], when("RacingYN", ["Yes"], ["MooredYN"]), when("MooredYN", ["Yes"], ["MooringName"]));
    expect(inPlay(chain, { RacingYN: "No", MooredYN: "Yes" }).shown).not.toContain("MooringName");
  });
});

describe("a condition on a table and its columns", () => {
  const COLUMNS = ["Make", "LockYN", "LockType"];
  const table = (controlType: string, question = "Trailers_LockYN", fields: object = {}) =>
    build(
      [
        addQuestion("Page1", "TowingYN", YES_NO),
        addTable("Page1", "Trailers", [], { controlType, columns: COLUMNS.map((name) => item(name, name === "LockYN" ? { controlType: "YesNoDropDown" } : name === "LockType" ? { required: true, ...fields } : {})) }),
      ],
      when(question, ["Yes"], ["Trailers_LockType"]),
    );

  it("tests a column of the same table for each row", () => {
    const pages = table("MultiPage");
    expect(testsOf(pages)).toEqual(["Trailers_LockType: Trailers_LockYN EQUAL Yes String"]);
    expect(columnOf(pages, "Trailers", "LockType")).toMatchObject({ required: true, resetIfHidden: true });
    const { shown } = inPlay(pages, { "Trailers_LockYN_Row#0": "No", "Trailers_LockYN_Row#1": "Yes" });
    expect(shown).toContain("Trailers_LockType_Row#1");
    expect(shown).not.toContain("Trailers_LockType_Row#0");
  });

  it.each(["MultiPage", "TableControl"])("does not block a quote for a required column of a %s with no row", (type) => {
    expect(inPlay(table(type), {}).required).toEqual([]);
  });

  it("takes the bare name of a column in the same table, for both ends of the condition", () => {
    const bare = build([addTable("Page1", "Trailers", [], { columns: [item("Make"), item("LockYN", { controlType: "YesNoDropDown" }), item("LockType")] })], when("LockYN", ["Yes"], ["LockType"]));
    expect(testsOf(bare)).toEqual(["Trailers_LockType: Trailers_LockYN EQUAL Yes String"]);
  });

  it("tests a question outside the table for each row", () => {
    const outside = table("MultiPage", "TowingYN");
    const rows = { "Trailers_Make_Row#1": "x" };
    expect(inPlay(outside, { TowingYN: "Yes", ...rows }).shown).toEqual(expect.arrayContaining(["Trailers_LockType_Row#0", "Trailers_LockType_Row#1"]));
    expect(inPlay(outside, { TowingYN: "No", ...rows }).shown.filter((name) => name.startsWith("Trailers_LockType"))).toEqual([]);
  });

  it("shows or hides a whole table, with each of its required columns", () => {
    const whole = build([addQuestion("Page1", "TowingYN", YES_NO), addTable("Page1", "Trailers", [], { columns: [item("Make", { required: true })] })], when("TowingYN", ["Yes"], ["Trailers"]));
    expect(inPlay(whole, { TowingYN: "No" }).required).toEqual([]);
    expect(inPlay(whole, { TowingYN: "Yes" }).required).toEqual(["Trailers_Make_Row#0"]);
  });

  it("tests each row of a MultiPage for a question outside it", () => {
    const any = build([addTable("Page1", "Trailers", [], { columns: [item("Make"), item("LockYN", YES_NO)] }), addQuestion("Page1", "LockNote")], when("Trailers_LockYN", ["Yes"], ["LockNote"]));
    expect(inPlay(any, { "Trailers_LockYN_Row#1": "Yes" }).shown).toContain("LockNote");
    expect(inPlay(any, { "Trailers_LockYN_Row#1": "No" }).shown).not.toContain("LockNote");
  });

  it("builds a condition for a column that a later section adds, and keeps the order in which Core reads the triggers", () => {
    const first = build([addQuestion("Page1", "TowingYN", YES_NO), addTable("Page1", "Trailers", [], { columns: [item("Make"), item("LockYN", YES_NO)] })], when("TowingYN", ["Yes"], ["Trailers"]));
    const second = record(first, B, { operations: [addColumns("Trailers", "LockType")], conditions: [when("Trailers_LockYN", ["Yes"], ["Trailers_LockType"])], notBuilt: null });
    // Core reads the triggers of the columns first, then the trigger of the table (SER:727, :731).
    expect(triggersOf(second).map(({ targetQuestion }) => targetQuestion)).toEqual(["Trailers_LockType", "Trailers"]);
  });
});

describe("a condition that Assist cannot build", () => {
  const BASE = [
    ...HULL,
    addQuestion("Page1", "HullKind", DROP("Steel", "Wood")),
    addQuestion("Page1", "HullNote"),
    addQuestion("Page1", "EnginePower", { controlType: "Number" }),
    addQuestion("Page1", "RacingUse", { controlType: "CheckBox" }),
    addQuestion("Page1", "RenewalYN", { ...YES_NO, showOnFirstPremiumQuote: false }),
    addTable("Page1", "Trailers", [], { controlType: "TableControl", columns: [item("Make"), item("LockYN", { controlType: "YesNoDropDown" }), item("LockType")] }),
    addTable("Page1", "Crew", [], { columns: [item("Surname"), item("PaidYN", YES_NO)] }),
  ];
  const SHOW = ["MooringName"];

  it.each<[string, ConditionJson, string]>([
    ["names a question that does not exist", when("Berth", ["Yes"], SHOW), CONDITION_REASON.missing("Berth")],
    ["names an answer that is not an option", when("HullKind", ["Steel", "Paper"], SHOW), CONDITION_REASON.option("Paper", "HullKind", ["Steel", "Wood"])],
    ["names an answer that is not yes or no", when("MooredYN", ["Maybe"], SHOW), CONDITION_REASON.option("Maybe", "MooredYN", ["Yes", "No"])],
    ["names its own question", when("MooringName", ["Yes"], SHOW), CONDITION_REASON.self],
    ["has no answer", when("MooredYN", [], SHOW), CONDITION_REASON.noAnswer],
    ["tests a text", when("HullNote", ["Yes"], SHOW), CONDITION_REASON.type("HullNote", "Text")],
    ["tests a whole table", when("Crew", ["Yes"], SHOW), CONDITION_REASON.type("Crew", "MultiPage")],
    ["compares a choice as a number", when("HullKind", ["1"], SHOW, "more-than"), CONDITION_REASON.notNumber("HullKind")],
    ["compares a number with a word", when("EnginePower", ["many"], SHOW), CONDITION_REASON.number],
    ["compares a number with 0, which Core also reads for no answer", when("EnginePower", ["0"], SHOW), CONDITION_REASON.zero],
    ["compares a number with two limits", when("EnginePower", ["1", "2"], SHOW, "more-than"), CONDITION_REASON.number],
    ["tests a tick box that has no tick", when("RacingUse", ["No"], SHOW), CONDITION_REASON.tick],
    ["tests a question that is off for a quote type", when("RenewalYN", ["Yes"], SHOW), CONDITION_REASON.quoteTypes("RenewalYN")],
    ["tests a column of a TableControl from outside it", when("Trailers_LockYN", ["Yes"], SHOW), CONDITION_REASON.tableRow("Trailers_LockYN")],
    ["tests a column of another table", when("Crew_PaidYN", ["Yes"], ["Trailers_LockType"]), CONDITION_REASON.otherTable("Crew_PaidYN")],
    ["shows a question that the section did not build", when("MooredYN", ["Yes"], ["Berth"]), CONDITION_REASON.target("Berth")],
  ])("builds the question and gives the reason when the condition %s", (_name, condition, reason) => {
    const made = build(BASE, condition);
    expect(reasonsOf(made)).toEqual([reason]);
    expect(triggersOf(made)).toEqual([]);
    // The question always shows then, so a person must be able to leave it empty.
    const { shown, required } = inPlay(made, {});
    expect(shown).toContain("MooringName");
    if (condition.show === SHOW) expect(required).not.toContain("MooringName");
  });

  it("builds each other condition of the section", () => {
    const made = build(BASE, when("Berth", ["Yes"], ["HullNote"]), when("MooredYN", ["Yes"], ["MooringName"]));
    expect(testsOf(made)).toEqual(["MooringName: MooredYN EQUAL Yes String"]);
    expect(made.pages[0]!.sections[0]!.state).toBe("built");
  });

  it("builds no condition of a question that has a wrong one, because the others would hide it too often", () => {
    const made = build(BASE, when("MooredYN", ["Yes"], SHOW), when("Berth", ["Yes"], SHOW));
    expect(reasonsOf(made)).toEqual([CONDITION_REASON.other("MooringName"), CONDITION_REASON.missing("Berth")]);
    expect(triggersOf(made)).toEqual([]);
  });

  it("builds no condition of a loop, and keeps a condition that only leads to the loop", () => {
    const names = ["OneYN", "TwoYN", "ThreeYN"].map((name) => addQuestion("Page1", name, YES_NO));
    const made = build([...names, addQuestion("Page1", "LastNote")], when("ThreeYN", ["Yes"], ["OneYN"]), when("OneYN", ["Yes"], ["TwoYN"]), when("TwoYN", ["Yes"], ["ThreeYN"]), when("OneYN", ["Yes"], ["LastNote"]));
    expect(reasonsOf(made)).toEqual([CONDITION_REASON.loop, CONDITION_REASON.loop, CONDITION_REASON.loop, "built"]);
    expect(inPlay(made, {}).shown).toEqual(expect.arrayContaining(["OneYN", "TwoYN", "ThreeYN"]));
  });

  it("finds a loop through a table and its column", () => {
    const made = build([addQuestion("Page1", "CrewYN", YES_NO), addTable("Page1", "Crew", [], { columns: [item("Surname"), item("PaidYN", YES_NO)] })], when("CrewYN", ["Yes"], ["Crew"]), when("Crew_PaidYN", ["Yes"], ["CrewYN"]));
    expect(reasonsOf(made)).toEqual([CONDITION_REASON.loop, CONDITION_REASON.loop]);
  });

  // Core changes the name of a test question to a column when a column has that name (ValidationData.cs:801-809).
  it("removes an earlier condition when a later section adds a column with the name of its question", () => {
    const first = build(HULL, when("MooredYN", ["Yes"], ["MooringName"]));
    const second = record(first, B, { operations: [addTable("Page1", "Boats", [], { columns: [item("Make"), item("MooredYN", YES_NO)] })], notBuilt: null });
    expect(reasonsOf(second)).toEqual([CONDITION_REASON.sameName("MooredYN")]);
    expect(triggersOf(second)).toEqual([]);
    expect(questionOf(second, "MooringName")).toMatchObject({ required: false, resetIfHidden: false });
  });

  it("builds the condition when a later section adds its question", () => {
    const first = build([addQuestion("Page1", "MooringName", { required: true })], when("MooredYN", ["Yes"], ["MooringName"]));
    expect(questionOf(first, "MooringName").required).toBe(false);
    const second = record(first, B, { operations: [addQuestion("Page1", "MooredYN", YES_NO)], notBuilt: null });
    expect(reasonsOf(second)).toEqual(["built"]);
    expect(questionOf(second, "MooringName").required).toBe(true);
  });
});

describe("the result of the build", () => {
  const made = build(HULL, when("MooredYN", ["Yes"], ["MooringName"]), when("Berth", ["Yes"], ["MooredYN"]));
  const result = specResult({ sections: [], plan: { pages: [], notUsed: [] }, build: made, leftOut: {} });

  it("counts each condition in the coverage, with the reason of each one that is not built", () => {
    expect(result.conditions).toMatchObject({ total: 2, counts: { built: 1, "not-built": 1, failed: 0 }, errors: [] });
    expect(result.conditions.open).toEqual([{ unitId: `${A}/condition:2`, state: "not-built", reason: CONDITION_REASON.missing("Berth") }]);
  });

  it("gives each condition to the review", () => {
    expect(specReview(made, newSchemeSet()).conditions).toEqual(conditionRecords(made));
  });

  it("keeps the triggers of the base set, and never changes the base set", () => {
    const base = newSchemeSet();
    const old = { ...triggersOf(build(HULL, when("MooredYN", ["Yes"], ["MooringName"])))[0]!, targetQuestion: "Unrelated" };
    base.questionPages[0]!.questionTriggers.push(old);
    const copy = structuredClone(base);
    const after = record(start(base), A, { operations: HULL, conditions: [when("MooredYN", ["Yes"], ["MooringName"])], notBuilt: null });
    expect(triggersOf(after).map(({ targetQuestion }) => targetQuestion)).toEqual(["MooringName", "Unrelated"]);
    expect(base).toEqual(copy);
  });
});

describe("the conditions of a reply", () => {
  const reply = (conditions: unknown) => ({ operations: HULL, conditions, notBuilt: null });

  it("reads each condition, and reads a reply of an earlier version that has none", () => {
    const conditions = [when("MooredYN", ["Yes"], ["MooringName"])];
    expect(parseSectionReply(reply(conditions))).toMatchObject({ ok: true, reply: { conditions } });
    for (const value of [reply([]), { operations: HULL, notBuilt: null }]) {
      const parsed = parseSectionReply(value);
      expect(parsed.ok && !("conditions" in parsed.reply)).toBe(true);
    }
  });

  it.each([
    ["that is not a list", {}, "$.conditions"],
    ["with an extra field", [{ ...when("A", ["Yes"], ["B"]), note: "x" }], "$.conditions[0]"],
    ["with an unknown test", [{ ...when("A", ["Yes"], ["B"]), test: "less-than" }], "$.conditions[0].test"],
    ["with an answer that is not text", [{ ...when("A", ["Yes"], ["B"]), answers: [1] }], "$.conditions[0].answers"],
  ])("refuses a value %s, and names its place", (_name, value, path) => {
    expect(parseSectionReply(reply(value))).toMatchObject({ ok: false, issues: [{ path }] });
  });

  it("has a strict schema with no optional field, and adds little to it", () => {
    const { properties, required } = SECTION_REPLY_SCHEMA as { properties: Record<string, { items: { properties: object; required: string[]; additionalProperties: boolean } }>; required: string[] };
    expect(required).toEqual(["operations", "conditions", "notBuilt"]);
    const { items } = properties.conditions!;
    expect(items.required).toEqual(["show", "question", "test", "answers"]);
    expect(Object.keys(items.properties)).toEqual(items.required);
    expect(items.additionalProperties).toBe(false);
    expect(JSON.stringify(properties.conditions).length).toBeLessThan(900);
  });
});
