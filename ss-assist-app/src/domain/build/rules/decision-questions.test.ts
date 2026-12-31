import { describe, expect, it } from "vitest";
import { kennelRuleSet, ruleResult, test } from "../../../../test/rule-result";
import type { QuestionSet } from "../../question-set/types";
import type { AcceptedQuestion } from "../spec-suggest";
import { decisionQuestions, decisionQuestionsText, type RequiredChoice } from "./decision-questions";
import type { RuleSource } from "./record";
import { checkResult, type RuleResult, type RuleResultCondition } from "./result";

// The questions that a decline or a referral uses, and that the broker can leave empty (slice 18). All values are synthetic.

type Field = { formName: string | null; required: boolean };
// The names in required are required. Each other question and column is optional.
function setWith(...required: string[]): QuestionSet {
  const set = kennelRuleSet();
  const flag = <T extends Field>(field: T, name: string): T => ({ ...field, text: `The ${field.formName}`, required: required.includes(name) });
  return { ...set, questionPages: set.questionPages.map((page) => ({ ...page, questions: page.questions.map((one) => ({ ...flag(one, one.formName!), columns: one.columns.map((column) => flag(column, `${one.formName}_${column.formName}`)) })) })) };
}
const suggested = (name: string, table: string | null = null): AcceptedQuestion => ({ id: `id-${name}`, sectionId: "s1", quote: "A rule", text: `The ${name}`, name, table, page: null });

function rule(set: QuestionSet, anyOf: RuleResultCondition[][], more: Partial<RuleResult> = {}): RuleSource {
  const checked = checkResult(ruleResult(anyOf, more), { set, endorsements: [] });
  if (!checked.ok) throw new Error(checked.faults.map(({ text }) => text).join(" "));
  return { result: checked.result, reference: null };
}
const DECLINE = { kind: "decline", authorityLevel: null } as const;
const fuel = [[test("Dogs", "more-than", "50")]];

function run(set: QuestionSet, rules: readonly RuleSource[], added: readonly AcceptedQuestion[], choices: Record<string, RequiredChoice> = {}) {
  const made = decisionQuestions({ set, rules, added, choices: new Map(Object.entries(choices)) });
  const required = made.set.questionPages.flatMap(({ questions }) => questions).flatMap((one) => [...(one.required ? [one.formName!] : []), ...one.columns.filter((column) => column.required).map((column) => `${one.formName}_${column.formName}`)]);
  return { ...made, required };
}

describe("a suggested question that a decline or a referral uses", () => {
  const set = setWith();

  it.each([["a decline", DECLINE, "decline"], ["a referral", {}, "refer"]] as const)("becomes required for %s", (_name, more, use) => {
    const { required, lines, notes } = run(set, [rule(set, fuel, more)], [suggested("Dogs"), suggested("Fee")]);
    expect(required).toEqual(["Dogs"]);
    expect(lines).toEqual([{ id: "id-Dogs", name: "Dogs", text: "The Dogs", table: null, uses: [use], state: "required" }]);
    expect(notes).toEqual([decisionQuestionsText.required(['"The Dogs"'])]);
  });

  it("names both uses one time", () => {
    const { lines } = run(set, [rule(set, fuel, DECLINE), rule(set, fuel), rule(set, fuel)], [suggested("Dogs")]);
    expect(lines.map(({ uses }) => uses)).toEqual([["decline", "refer"]]);
  });

  it("stays optional for a warning or an endorsement, and when the last rule is out", () => {
    const trigger = { ...rule(set, fuel), result: { ...rule(set, fuel).result, kind: "endorsement-trigger" as const } };
    for (const rules of [[], [trigger]]) expect(run(set, rules, [suggested("Dogs")])).toMatchObject({ required: [], lines: [], notes: [] });
  });

  it("does as the person chose: optional wins over a rule, and required stays with no rule", () => {
    const optional = run(set, [rule(set, fuel, DECLINE)], [suggested("Dogs")], { "id-Dogs": "optional" });
    expect(optional).toMatchObject({ required: [], lines: [{ state: "optional" }], notes: [decisionQuestionsText.optional(['"The Dogs"'])] });
    const required = run(set, [], [suggested("Dogs")], { "id-Dogs": "required" });
    expect(required).toMatchObject({ required: ["Dogs"], lines: [{ state: "required", uses: [] }], notes: [] });
  });

  it("does not change a condition or another question", () => {
    const { set: after } = run(set, [rule(set, fuel)], [suggested("Dogs")]);
    const back = { ...after, questionPages: after.questionPages.map((page) => ({ ...page, questions: page.questions.map((one) => (one.formName === "Dogs" ? { ...one, required: false } : one)) })) };
    expect(back).toEqual(set);
  });
});

describe("a suggested column", () => {
  const uses = (set: QuestionSet, table: string) => [rule(set, [[test(`${table}_Value`, "more-than", "50")]], DECLINE)];

  it("becomes required in a MultiPage that needs an item already", () => {
    const set = setWith("Kennels_Name");
    expect(run(set, uses(set, "Kennels"), [suggested("Kennels_Value", "Kennels")]).required).toEqual(["Kennels_Name", "Kennels_Value"]);
  });

  // Core always checks the first row of a MultiPage, so the first required column would refuse each quote with no item.
  it("stays optional in a MultiPage that can be empty, also when the person chose required", () => {
    const set = setWith();
    const { required, lines, notes } = run(set, uses(set, "Kennels"), [suggested("Kennels_Value", "Kennels")], { "id-Kennels_Value": "required" });
    expect([required, lines.map(({ state }) => state)]).toEqual([[], ["can-be-empty"]]);
    expect(notes).toEqual([decisionQuestionsText.optional(['"The Value" in "The Kennels"'])]);
  });

  // A column with a condition on its row is not checked in a row with no answer, so it does not show that the table needs an item.
  it("does not count a required column that has a condition", () => {
    const base = setWith("Kennels_Name");
    const trigger = { targetQuestion: "Kennels_Name", action: "Show", rules: [{ testQuestionName: "Kennels_Built", testType: "EQUAL", testValue: "1" }] } as unknown as QuestionSet["questionPages"][number]["questionTriggers"][number];
    const set = { ...base, questionPages: base.questionPages.map((page) => (page.questions.some(({ formName }) => formName === "Kennels") ? { ...page, questionTriggers: [trigger] } : page)) };
    expect(run(set, uses(base, "Kennels"), [suggested("Kennels_Value", "Kennels")]).lines[0]!.state).toBe("can-be-empty");
  });

  it("stays optional in a TableControl, and has a name for the person", () => {
    const set = setWith("Claims_Name");
    const { required, lines } = run(set, uses(set, "Claims"), [suggested("Claims_Value", "Claims")]);
    expect([required, lines.map(({ state }) => state)]).toEqual([["Claims_Name"], ["table"]]);
  });
});

describe("a question of the specification", () => {
  it("keeps its setting, and the hand over names it only when it is optional", () => {
    const set = setWith("Fee");
    const { required, lines, notes } = run(set, [rule(set, fuel), rule(set, [[test("Fee", "more-than", "5")]])], []);
    expect([required, lines]).toEqual([["Fee"], []]);
    expect(notes).toEqual([decisionQuestionsText.optional(['"The Dogs"'])]);
  });

  it("has no line for a tick box or for the count of the rows, because an empty one is an answer", () => {
    const set = setWith();
    const count: RuleResultCondition = { question: "Kennels", measure: "row-count", test: "more-than", answers: ["5"] };
    expect(run(set, [rule(set, [[test("FireCover", "is", "ticked")]]), rule(set, [[count]])], []).notes).toEqual([]);
  });
});
