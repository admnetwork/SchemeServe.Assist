import { describe, expect, it } from "vitest";
import { column, question, setWithPages } from "../../../../test/question-set-builder";
import type { QuestionSet } from "../../question-set/types";
import type { CoverNeeds, PricedQuestions } from "../ratings/priced-questions";
import { withConditions } from "../spec-conditions";
import { decisionQuestions, decisionQuestionsText, GROUP_ID, ofBuild, settledPart, type RequiredChoice } from "./decision-questions";
import type { RuleSource } from "./record";

// The questions of the specification that a decline, a referral, or a price reads, and that the pages built as optional (slice 18). The scheme is
// made up: a riding school with a list of its yards.

const list = (...values: string[]) => values.map((value) => ({ key: value, value }));
const LIMITS = list("£2,000", "£4,000");
function setOf(yardType = "MultiPage", hasRequired = true): QuestionSet {
  const yard = question("Yard", yardType, [
    column("Postcode"),
    column("NightGuardYN", "YesNo"),
    column("HayValue", "Money"),
    { ...column("TackLimit", "DropDown"), options: LIMITS },
    column("LockAge", "Number"),
  ]);
  const own = [question("LessonsYN", "YesNo"), { ...question("Level", "DropDown"), options: list("Novice", "Expert") }, question("JumpHeight", "Number"), question("Agreed", "CheckBox")];
  const plain = <T extends { formName: string | null }>(one: T) => ({ ...one, text: one.formName, required: hasRequired && one.formName === "Postcode" });
  return setWithPages([...own, yard].map((one) => ({ ...plain(one), columns: one.columns.map(plain) })));
}
type Tests = RuleSource["result"]["rules"];
const test = (name: string, testValue: string, operator: "Equal_To" | "Greater_Than" = "Equal_To"): Tests[number][number] => {
  const [table, own] = name.split("_");
  return { measure: "answer", question: table!, column: own ?? null, operator, testValue };
};
const rule = (kind: RuleSource["result"]["kind"], ...tests: Tests[number]): RuleSource => ({
  result: { unitId: "u", kind, reason: "A reason", authorityLevel: null, endorsement: null, untested: null, untestedKinds: [], rules: [tests] },
  reference: null,
});
const when = (set: QuestionSet, target: string, on: string, ...answers: string[]) =>
  withConditions(set, [{ sectionId: "one", conditions: [{ target, hasTarget: true, required: false, question: on, test: "is", answers }] }]);

type Given = { set?: QuestionSet; rules?: RuleSource[]; choices?: Record<string, RequiredChoice>; optional?: string[]; limited?: Record<string, string>; priced?: PricedQuestions; needs?: CoverNeeds };
const inputOf = ({ rules = [], choices = {}, optional = [], limited = {}, priced, needs }: Given) => ({ rules, added: [], choices: new Map(Object.entries(choices)), optional: new Set(optional), limited: new Map(Object.entries(limited)), priced, needs });
const requiredOf = (set: QuestionSet) =>
  set.questionPages.flatMap(({ questions }) => questions).flatMap((one) => [...(one.required ? [one.formName!] : []), ...one.columns.filter(({ required }) => required).map(({ formName }) => `${one.formName}_${formName}`)]);
function run(given: Given) {
  const made = decisionQuestions({ set: given.set ?? setOf(), ...inputOf(given) });
  return { ...made, required: requiredOf(made.set).filter((name) => name !== "Yard_Postcode"), line: (name: string) => made.lines.find((one) => one.name === name) };
}
const guard = rule("decline", test("Level", "Expert"), test("Yard_NightGuardYN", "No"));

describe("a question of the pages that a decline, a referral, or a price reads", () => {
  it("becomes required, for each question of the rule, and the hand over says it", () => {
    const made = run({ rules: [guard, rule("refer", test("Yard_HayValue", "5000", "Greater_Than"))] });
    expect(made.required).toEqual(["Level", "Yard_NightGuardYN", "Yard_HayValue"]);
    expect(made.line("Yard_NightGuardYN")).toEqual({ id: ofBuild("Yard_NightGuardYN"), name: "Yard_NightGuardYN", text: "NightGuardYN", table: "Yard", uses: ["decline"], empty: ["rule"], state: "required" });
    expect(made.notes).toEqual([decisionQuestionsText.requiredOfPages(['"Level"', '"NightGuardYN" in "Yard"', '"HayValue" in "Yard"'])]);
    expect(made.group).toBeUndefined();
  });

  it("becomes required for a price, also a factor of a cover that each client sees", () => {
    const priced: PricedQuestions = new Map([["Yard_NightGuardYN", "price"]]);
    const needs: CoverNeeds = new Map([["Yard_NightGuardYN", { covers: [{ question: "LessonsYN", answer: "Yes" }], isSum: false, isNumber: false, refers: false }]]);
    expect(run({ priced }).line("Yard_NightGuardYN")).toMatchObject({ state: "required", uses: ["price"], empty: ["price"] });
    expect(run({ priced, needs }).line("Yard_NightGuardYN")).toMatchObject({ state: "required", mustAnswer: "each" });
    // An empty answer that refers the case is no silent result.
    expect(run({ needs }).lines).toEqual([]);
  });

  it("is optional by the choice of the person", () => {
    const made = run({ rules: [guard], choices: { [ofBuild("Yard_NightGuardYN")]: "optional" } });
    expect(made.required).toEqual(["Level"]);
    expect(made.line("Yard_NightGuardYN")).toMatchObject({ state: "optional" });
    expect(made.notes).toContain(decisionQuestionsText.optional(['"NightGuardYN" in "Yard"']));
  });

  it("is required only for a client who sees it, when it has a condition", () => {
    const made = run({ set: when(setOf(), "JumpHeight", "LessonsYN", "Yes"), rules: [rule("refer", test("JumpHeight", "1", "Greater_Than"))] });
    expect(made.required).toEqual(["JumpHeight"]);
    expect(made.line("JumpHeight")).toMatchObject({ state: "required", mustAnswer: "shown" });
  });

  it("keeps a tick box, a required question, and a question of a warning", () => {
    expect(run({ rules: [rule("decline", test("Agreed", "checked")), rule("decline", test("Yard_Postcode", "X")), rule("warning", test("Level", "Expert"))] })).toMatchObject({ required: [], lines: [] });
  });

  it("changes nothing when the caller does not give the limited questions", () => {
    const { limited: _limited, ...input } = inputOf({ rules: [guard] });
    expect(decisionQuestions({ set: setOf(), ...input })).toMatchObject({ set: setOf(), lines: [], notes: [decisionQuestionsText.optional(['"Level"', '"NightGuardYN" in "Yard"'])] });
  });

  it("changes the set after the rating", () => {
    const part = settledPart(() => ({}), inputOf({ rules: [guard] }));
    expect(requiredOf(part({ set: setOf(), parts: undefined as never, withoutRules: false }).set!)).toContain("Yard_NightGuardYN");
  });
});

describe("a column that Core would check in an empty list", () => {
  it("stays optional, and has a line that says why", () => {
    expect(run({ set: setOf("TableControl"), rules: [guard] }).line("Yard_NightGuardYN")).toMatchObject({ state: "table" });
    expect(run({ set: setOf("MultiPage", false), rules: [guard] }).line("Yard_NightGuardYN")).toMatchObject({ state: "can-be-empty" });
  });

  it("becomes required when an answer of the same row shows it", () => {
    const rules = [rule("refer", test("Yard_LockAge", "10", "Greater_Than"))];
    expect(run({ set: when(setOf("MultiPage", false), "Yard_LockAge", "Yard_NightGuardYN", "No"), rules }).line("Yard_LockAge")).toMatchObject({ state: "required" });
    // The question of the policy can show the column in an empty list too.
    expect(run({ set: when(setOf("MultiPage", false), "Yard_LockAge", "LessonsYN", "Yes"), rules }).line("Yard_LockAge")).toMatchObject({ state: "can-be-empty" });
  });
});

describe("a question that the specification does not ask of each client", () => {
  const rules = [guard, rule("refer", test("Yard_HayValue", "5000", "Greater_Than"))];
  const given = { rules, optional: ["Yard_HayValue"], limited: { Yard_NightGuardYN: "For a yard with a night watch" } };

  it("is not forced, and all of them are in one group question", () => {
    const made = run(given);
    expect(made.required).toEqual(["Level"]);
    expect(made.lines.map(({ name }) => name)).toEqual(["Level"]);
    expect(made.group).toMatchObject({ id: GROUP_ID, state: "optional", questions: [{ name: "Yard_NightGuardYN", onlyFor: "For a yard with a night watch" }, { name: "Yard_HayValue", why: "specification" }] });
    expect(made.group).not.toHaveProperty("choice");
    expect(made.notes).toContain(decisionQuestionsText.optionalOfGroup(['"NightGuardYN" in "Yard"', '"HayValue" in "Yard"']));
  });

  it("follows the one answer of the person", () => {
    const made = run({ ...given, choices: { [GROUP_ID]: "required" } });
    expect(made.required).toEqual(["Level", "Yard_NightGuardYN", "Yard_HayValue"]);
    expect(made.group).toMatchObject({ state: "required", choice: "required" });
    expect(run({ ...given, choices: { [GROUP_ID]: "optional" } })).toMatchObject({ required: ["Level"], group: { state: "optional", choice: "optional" }, lost: [] });
  });

  it("is no doubt when the build has a condition for it", () => {
    const made = run({ ...given, optional: [], set: when(setOf(), "Yard_NightGuardYN", "LessonsYN", "Yes") });
    expect([made.group, made.line("Yard_NightGuardYN")?.state]).toEqual([undefined, "required"]);
  });
});

describe("an answer that shows that the client wants a cover", () => {
  const rules = [rule("decline", test("Yard_TackLimit", "£4,000"), test("Yard_LockAge", "10", "Greater_Than"))];
  const shown = when(setOf(), "Yard_LockAge", "Yard_TackLimit", "£2,000", "£4,000");

  it("stays optional and says so, when each answer of the list shows another question", () => {
    const made = run({ set: shown, rules });
    expect(made.required).toEqual(["Yard_LockAge"]);
    expect(made.line("Yard_TackLimit")).toMatchObject({ state: "optional", isCoverChoice: true });
    expect(made.notes).toContain(decisionQuestionsText.optionalForCover(['"TackLimit" in "Yard"']));
    expect(made.notes.filter((note) => note.includes("TackLimit"))).toHaveLength(1);
  });

  it("stays optional when the price takes it as the choice of a cover", () => {
    const priced: PricedQuestions = new Map([["Yard_TackLimit", "cover"]]);
    expect(run({ rules, priced }).line("Yard_TackLimit")).toMatchObject({ state: "optional", isCoverChoice: true });
    // Only the price reads it, so its empty answer has no hidden result.
    expect(run({ priced }).lines).toEqual([]);
  });

  it("is required when one answer shows nothing, or when the client can answer No", () => {
    expect(run({ set: when(setOf(), "Yard_LockAge", "Yard_TackLimit", "£4,000"), rules }).line("Yard_TackLimit")).toMatchObject({ state: "required" });
    const priced: PricedQuestions = new Map([["LessonsYN", "cover"]]);
    expect(run({ priced, rules: [rule("refer", test("LessonsYN", "Yes"))] }).line("LessonsYN")).toMatchObject({ state: "required" });
  });

  it("is required by the choice of the person", () => {
    const made = run({ set: shown, rules, choices: { [ofBuild("Yard_TackLimit")]: "required" } });
    expect(made.required).toContain("Yard_TackLimit");
    expect(made.line("Yard_TackLimit")).not.toHaveProperty("isCoverChoice");
  });
});
