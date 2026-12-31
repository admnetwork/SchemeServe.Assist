import { describe, expect, it } from "vitest";
import { column, question, setWithPages } from "../../../../test/question-set-builder";
import type { QuestionSet } from "../../question-set/types";
import type { CoverNeeds, PriceCovers, PricedQuestions } from "../ratings/priced-questions";
import { withConditions } from "../spec-conditions";
import { BLANK_TEXT, decisionQuestions, decisionQuestionsText, ofBuild, settledPart, type SettingChoice } from "./decision-questions";
import type { RuleSource } from "./record";
import { shownWhen } from "./shown-when";
import { withWarnings } from "./warning-questions";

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

type Given = { set?: QuestionSet; rules?: RuleSource[]; choices?: Record<string, SettingChoice>; optional?: string[]; limited?: Record<string, string>; priced?: PricedQuestions; needs?: CoverNeeds; covers?: PriceCovers; sections?: Record<string, string> };
const inputOf = ({ rules = [], choices = {}, optional = [], limited = {}, priced, needs, covers, sections = {} }: Given) => ({ covers, sections: new Map(Object.entries(sections)), rules, added: [], choices: new Map(Object.entries(choices)), optional: new Set(optional), limited: new Map(Object.entries(limited)), priced, needs });
const requiredOf = (set: QuestionSet) =>
  set.questionPages.flatMap(({ questions }) => questions).flatMap((one) => [...(one.required ? [one.formName!] : []), ...one.columns.filter(({ required }) => required).map(({ formName }) => `${one.formName}_${formName}`)]);
function run(given: Given) {
  const made = decisionQuestions({ set: given.set ?? setOf(), ...inputOf(given) });
  return { ...made, required: requiredOf(made.set).filter((name) => name !== "Yard_Postcode"), line: (name: string) => made.lines.find((one) => one.name === name) };
}
type Made = ReturnType<typeof run>;
const of = (made: Made, name: string) => made.group?.questions.find((one) => one.name === name);
const optionalFor = (made: Made, name: string): SettingChoice => (of(made, name) ?? made.line(name))!.optionalFor!;
const GUARD_NAME = "Yard_NightGuardYN";
// A cover that the answer Yes takes, and the questions that only its price reads.
const coversOf = (question: string, onlyWith: string[], sum?: string): PriceCovers => ({ onlyWith: new Map(onlyWith.map((name) => [name, [{ question, answer: "Yes" }]])), covers: [{ choice: { question, answer: "Yes" }, questions: [question, ...(sum === undefined ? [] : [sum])] }] });
const shows = (set: QuestionSet, name: string) => shownWhen(set).filter((one) => one.name === name).flatMap(({ anyOf }) => anyOf.map((tests) => tests.map((one) => `${one.question} ${one.test} ${one.answer}`).join(" and ")));
const guard = rule("decline", test("Level", "Expert"), test("Yard_NightGuardYN", "No"));

describe("a question of the pages that a decline, a referral, or a price reads", () => {
  it("becomes required, for each question of the rule, and the hand over says it", () => {
    const made = run({ rules: [guard, rule("refer", test("Yard_HayValue", "5000", "Greater_Than"))] });
    expect(made.required).toEqual(["Level", "Yard_NightGuardYN", "Yard_HayValue"]);
    expect(made.line("Yard_NightGuardYN")).toEqual({ optionalFor: { optional: [expect.stringMatching(/^\["decline"/)] }, id: ofBuild("Yard_NightGuardYN"), name: "Yard_NightGuardYN", text: "NightGuardYN", table: "Yard", uses: ["decline"], empty: ["rule"], state: "required" });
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
  it.each([["TableControl", true, "table"], ["MultiPage", false, "can-be-empty"]] as const)("needs a choice in a %s, and cannot be required", (type, hasRequired, cannotRequire) => {
    const given = { set: setOf(type, hasRequired), rules: [guard] };
    const made = run(given);
    // The condition is not in the row, so Core would check the first row of an empty list too.
    expect(of(made, GUARD_NAME)).toMatchObject({ state: "optional", cannotRequire });
    expect(of(made, GUARD_NAME)).not.toHaveProperty("when");
    expect(made.reasons).toHaveLength(1);
    expect(of(run({ ...given, choices: { [ofBuild(GUARD_NAME)]: "required" } }), GUARD_NAME)).not.toHaveProperty("choice");
    expect(run({ ...given, choices: { [ofBuild(GUARD_NAME)]: optionalFor(made, GUARD_NAME) } }).reasons).toEqual([]);
  });

  it("needs no choice for the choice of a cover, when an empty answer is the same as No", () => {
    const given = { set: setOf("MultiPage", false), covers: coversOf("Yard_NightGuardYN", []) };
    const made = run({ ...given, rules: [rule("refer", test("Yard_NightGuardYN", "Yes"), test("Level", "Expert"))] });
    expect(made.line("Yard_NightGuardYN")).toMatchObject({ state: "can-be-empty" });
    expect(made.reasons).toEqual([]);
    // A rule for "No" does not start for an empty answer.
    expect(run({ ...given, rules: [guard] }).reasons).toHaveLength(1);
    // A price can also read "No", so an empty answer can lose a part of the price.
    const priced: PricedQuestions = new Map([["Yard_NightGuardYN", "price"]]);
    expect(of(run({ ...given, priced }), "Yard_NightGuardYN")).toMatchObject({ cannotRequire: "can-be-empty", blank: [BLANK_TEXT.price] });
  });

  it("can be asked with a cover of the same row", () => {
    const covers = coversOf("Yard_NightGuardYN", ["Yard_HayValue"]);
    const made = run({ set: setOf("MultiPage", false), covers, priced: new Map([["Yard_HayValue", "price"]]) });
    expect(made.line("Yard_HayValue")).toMatchObject({ state: "required", isWithCover: true });
    expect(made.required).toEqual(["Yard_HayValue"]);
  });

  it("becomes required when an answer of the same row shows it", () => {
    const rules = [rule("refer", test("Yard_LockAge", "10", "Greater_Than"))];
    expect(run({ set: when(setOf("MultiPage", false), "Yard_LockAge", "Yard_NightGuardYN", "No"), rules }).line("Yard_LockAge")).toMatchObject({ state: "required" });
    // The question of the policy can show the column in an empty list too.
    expect(run({ set: when(setOf("MultiPage", false), "Yard_LockAge", "LessonsYN", "Yes"), rules }).group?.questions).toMatchObject([{ name: "Yard_LockAge", cannotRequire: "can-be-empty" }]);
  });
});

describe("a question that the specification does not ask of each client", () => {
  const rules = [guard, rule("refer", test("Yard_HayValue", "5000", "Greater_Than"))];
  const given = { rules, optional: ["Yard_HayValue"], limited: { Yard_NightGuardYN: "For a yard with a night watch" } };
  const [GUARD, HAY] = [ofBuild("Yard_NightGuardYN"), ofBuild("Yard_HayValue")];

  it("is not forced, and blocks the import until the person chooses, with the name of each rule", () => {
    const made = run(given);
    expect(made.required).toEqual(["Level"]);
    expect(made.lines.map(({ name }) => name)).toEqual(["Level"]);
    expect(made.group).toMatchObject({ toMake: 2, questions: [{ id: GUARD, onlyFor: "For a yard with a night watch", state: "optional", blank: [BLANK_TEXT.rule("decline", ['"A reason"'])] }, { id: HAY, why: "specification", blank: [BLANK_TEXT.rule("refer", ['"A reason"'])] }] });
    expect(of(made, "Yard_HayValue")).not.toHaveProperty("choice");
    expect(made.reasons).toEqual([
      decisionQuestionsText.open('"NightGuardYN" in "Yard"', [BLANK_TEXT.rule("decline", ['"A reason"'])]),
      decisionQuestionsText.open('"HayValue" in "Yard"', [BLANK_TEXT.rule("refer", ['"A reason"'])]),
    ]);
    const part = settledPart(() => ({ reasons: ["first"] }), inputOf(given));
    expect(part({ set: setOf(), parts: undefined as never, withoutRules: false }).reasons).toEqual(["first", ...made.reasons]);
  });

  it("follows the choice for each question", () => {
    const optional = optionalFor(run(given), "Yard_HayValue");
    const made = run({ ...given, choices: { [GUARD]: "required", [HAY]: optional } });
    expect(made.required).toEqual(["Level", "Yard_NightGuardYN"]);
    expect(made.group).toMatchObject({ toMake: 0, questions: [{ choice: "required", state: "required" }, { choice: "optional", state: "optional" }] });
    expect([made.reasons, made.lost]).toEqual([[], []]);
    expect(run({ ...given, choices: { [HAY]: optional } }).reasons).toHaveLength(1);
  });

  // The person did not see what the new rule does with an empty answer.
  it("opens the choice Optional again for a new decline or referral, and keeps each other choice", () => {
    const optional = optionalFor(run(given), "Yard_HayValue");
    const more = [...rules, rule("decline", test("Yard_HayValue", "9000", "Greater_Than"))];
    const made = run({ ...given, rules: more, choices: { [GUARD]: "required", [HAY]: optional } });
    expect(of(made, "Yard_HayValue")).not.toHaveProperty("choice");
    expect(made.group?.toMake).toBe(1);
    expect(run({ ...given, rules: more, choices: { [GUARD]: "required", [HAY]: "required" } }).reasons).toEqual([]);
    // With other words for the reason, and with one rule less, the choice stays.
    const reworded = rules.map((one) => ({ ...one, result: { ...one.result, reason: "Other words" } }));
    expect(of(run({ ...given, rules: reworded, choices: { [HAY]: optional } }), "Yard_HayValue")).toMatchObject({ choice: "optional" });
    // Outside the group, the question is then required again.
    const level = { [ofBuild("Level")]: optionalFor(run(given), "Level") };
    expect(run({ ...given, choices: level }).line("Level")).toMatchObject({ state: "optional" });
    expect(run({ ...given, rules: [...rules, rule("decline", test("Level", "Novice"))], choices: level }).line("Level")).toMatchObject({ state: "required" });
  });

  it("blocks for a price without that part, and not for a price that refers the empty answer", () => {
    const limited = { Yard_NightGuardYN: "Some" };
    const made = run({ limited, priced: new Map([["Yard_NightGuardYN", "price"]]) });
    expect(of(made, "Yard_NightGuardYN")).toMatchObject({ blank: [BLANK_TEXT.price] });
    expect(made.reasons).toHaveLength(1);
    const needs: CoverNeeds = new Map([["Yard_NightGuardYN", { covers: [{ question: "LessonsYN", answer: "Yes" }], isSum: false, isNumber: false, refers: true }]]);
    expect(run({ limited, needs })).toMatchObject({ reasons: [], lines: [] });
  });

  it("is no doubt when the build has a condition for it", () => {
    const made = run({ ...given, optional: [], set: when(setOf(), "Yard_NightGuardYN", "LessonsYN", "Yes") });
    expect([made.group, made.line("Yard_NightGuardYN")?.state]).toEqual([undefined, "required"]);
  });

  describe("that is asked only when it matters", () => {
    const chosen = { ...given, choices: { [GUARD]: "when-it-matters" as const, [HAY]: optionalFor(run(given), "Yard_HayValue") } };

    it("takes its condition from the other tests of the rule, on a question of the policy", () => {
      const made = run(chosen);
      expect(of(made, "Yard_NightGuardYN")).toMatchObject({ when: '"Level" is Expert', choice: "when-it-matters", state: "required", mustAnswer: "shown" });
      expect(made.required).toEqual(["Level", "Yard_NightGuardYN"]);
      expect(shows(made.set, "Yard_NightGuardYN")).toEqual(["Level is Expert"]);
      expect(made.notes).toContain(decisionQuestionsText.requiredWhen(['"NightGuardYN" in "Yard"']));
      expect(made.reasons).toEqual([]);
      // Before the choice, nothing hides.
      expect(shows(run(given).set, "Yard_NightGuardYN")).toEqual([]);
    });

    it("shows for each rule that reads it, and leaves out a test on a row", () => {
      const other = rule("refer", test("LessonsYN", "Yes"), test("JumpHeight", "1", "Greater_Than"), test("Yard_LockAge", "3", "Greater_Than"), test("Yard_NightGuardYN", "No"));
      const made = run({ ...chosen, rules: [...rules, other] });
      expect(shows(made.set, "Yard_NightGuardYN")).toEqual(["Level is Expert", "LessonsYN is Yes and JumpHeight more-than 1"]);
      expect(of(made, "Yard_NightGuardYN")?.when).toBe('"Level" is Expert, or "LessonsYN" is Yes and "JumpHeight" is more than 1');
    });

    // Two controlling questions can have the same words. Each one keeps its condition.
    it("keeps the condition of each question with the same words, and names its page", () => {
      const base = setOf();
      const [page] = base.questionPages;
      const words = page!.questions.map((one) => (one.formName === "LessonsYN" ? { ...one, text: "Does it apply?" } : one));
      const other = { ...page!.questions[0]!, formName: "OtherYN", text: "Does it apply?" };
      const both = [rule("decline", test("LessonsYN", "Yes"), test("Yard_NightGuardYN", "No")), rule("refer", test("OtherYN", "Yes"), test("Yard_NightGuardYN", "No"))];
      const samePage = run({ ...chosen, rules: both, optional: [], set: { ...base, questionPages: [{ ...page!, questions: [other, ...words] }] } });
      expect(shows(samePage.set, "Yard_NightGuardYN")).toEqual(["LessonsYN is Yes", "OtherYN is Yes"]);
      expect(of(samePage, "Yard_NightGuardYN")?.when).toBe('"Does it apply?" (LessonsYN) is Yes, or "Does it apply?" (OtherYN) is Yes');
      const first = { ...page!, questionPageId: "PageFirst", pageTitle: "Horses", questions: [other] };
      const twoPages = run({ ...chosen, rules: both, optional: [], set: { ...base, questionPages: [first, { ...page!, pageTitle: "Yards", questions: words }] } });
      expect(of(twoPages, "Yard_NightGuardYN")?.when).toBe('"Does it apply?" on the page "Yards" is Yes, or "Does it apply?" on the page "Horses" is Yes');
      expect(shows(twoPages.set, "Yard_NightGuardYN")).toHaveLength(2);
    });

    // A hidden question would stop these. The choice then does not count, so the question is open again.
    it.each<[string, Given]>([
      ["a rule reads it alone", { rules: [...rules, rule("refer", test("Yard_NightGuardYN", "No"))] }],
      ["a warning reads it alone", { rules: [...rules, rule("warning", test("Yard_NightGuardYN", "No"))] }],
      ["an endorsement reads it alone", { rules: [...rules, rule("endorsement-trigger", test("Yard_NightGuardYN", "No"))] }],
      ["the other test is on a row", { rules: [rules[1]!, rule("decline", test("Yard_LockAge", "3", "Greater_Than"), test("Yard_NightGuardYN", "No"))] }],
      ["a price reads it", { priced: new Map([["Yard_NightGuardYN", "price"]]) }],
      ["it shows another question", { set: when(setOf(), "Yard_LockAge", "Yard_NightGuardYN", "No") }],
      ["the other question waits for a choice", { limited: { Yard_NightGuardYN: "Some", Level: "Some" } }],
    ])("is not possible when %s", (_name, more) => {
      const made = run({ ...chosen, ...more });
      expect(of(made, "Yard_NightGuardYN")).toMatchObject({ state: "optional" });
      expect(of(made, "Yard_NightGuardYN")).not.toHaveProperty("when");
      expect(of(made, "Yard_NightGuardYN")).not.toHaveProperty("choice");
      expect(made.reasons.length).toBeGreaterThan(0);
    });

    // The hand over decides on a set that has the questions of the warnings, and the page on a set without them. The two must agree.
    it("stays possible after the question of a warning is in the set", () => {
      const warning = rule("warning", test("LessonsYN", "Yes"), test("Yard_NightGuardYN", "No"));
      const { set, added } = withWarnings(setOf(), [{ id: "w", result: warning.result, answer: "confirm" }]);
      expect(added).toHaveLength(1);
      for (const one of [setOf(), set]) expect(of(run({ ...chosen, set: one, rules: [...rules, warning] }), "Yard_NightGuardYN")).toMatchObject({ choice: "when-it-matters", when: '"Level" is Expert, or "LessonsYN" is Yes' });
    });

    it("is not possible when the other question is on a later page", () => {
      const set = setOf();
      const [page] = set.questionPages;
      const isLevel = ({ formName }: { formName: string | null }) => formName === "Level";
      const later = { ...set, questionPages: [{ ...page!, questions: page!.questions.filter((one) => !isLevel(one)) }, { ...page!, questionPageId: "Page2", questions: page!.questions.filter(isLevel) }] };
      const before = { ...later, questionPages: [later.questionPages[1]!, later.questionPages[0]!] };
      expect(of(run({ ...chosen, set: later }), "Yard_NightGuardYN")).not.toHaveProperty("when");
      expect(of(run({ ...chosen, set: before }), "Yard_NightGuardYN")).toHaveProperty("when");
    });
  });
});

describe("a question that only the price of a cover reads", () => {
  const priced: PricedQuestions = new Map([["Yard_LockAge", "price"]]);
  const covers = coversOf("Yard_NightGuardYN", ["Yard_LockAge"], "Yard_HayValue");
  const age = rule("refer", test("Yard_LockAge", "10", "Greater_Than"));

  it("shows and is required only for a client who takes the cover", () => {
    const made = run({ priced, covers });
    expect(made.line("Yard_LockAge")).toMatchObject({ state: "required", isWithCover: true });
    expect(made.line("Yard_LockAge")).not.toHaveProperty("mustAnswer");
    expect(shows(made.set, "Yard_LockAge")).toEqual(["Yard_NightGuardYN is Yes"]);
    expect(made.notes).toEqual([decisionQuestionsText.requiredForCover(['"LockAge" in "Yard"']), decisionQuestionsText.shownWithCover(['"LockAge" in "Yard"'])]);
    const optional = run({ priced, covers, choices: { [ofBuild("Yard_LockAge")]: optionalFor(made, "Yard_LockAge") } });
    expect([optional.required, shows(optional.set, "Yard_LockAge")]).toEqual([[], []]);
  });

  it("shows also for a rule that needs it for another client", () => {
    const made = run({ priced, covers, rules: [rule("refer", test("Level", "Expert"), test("Yard_LockAge", "10", "Greater_Than"))] });
    expect(shows(made.set, "Yard_LockAge")).toEqual(["Yard_NightGuardYN is Yes", "Level is Expert"]);
    expect(made.line("Yard_LockAge")).toMatchObject({ state: "required", mustAnswer: "shown" });
  });

  it("needs a choice when a rule reads it for each client, and the condition of the cover is only a proposal", () => {
    const made = run({ priced, covers, rules: [age] });
    expect(of(made, "Yard_LockAge")).toMatchObject({ when: '"NightGuardYN" is Yes', isAssumed: true, blank: [BLANK_TEXT.rule("refer", ['"A reason"']), BLANK_TEXT.price] });
    const chosen = run({ priced, covers, rules: [age], choices: { [ofBuild("Yard_LockAge")]: "when-it-matters" } });
    expect([shows(chosen.set, "Yard_LockAge"), chosen.required, chosen.reasons]).toEqual([["Yard_NightGuardYN is Yes"], ["Yard_LockAge"], []]);
  });

  // The referral of the rating for an empty number of a row would fire for each row that hides the number.
  it("cannot hide a sum of a cover that a decline reads for each client", () => {
    const needs: CoverNeeds = new Map([["Yard_HayValue", { covers: [{ question: "Yard_NightGuardYN", answer: "Yes" }], isSum: true, isNumber: true, refers: false }]]);
    const given = { priced: new Map([["Yard_HayValue", "price"]]) as PricedQuestions, needs, covers: coversOf("Yard_NightGuardYN", ["Yard_HayValue"], "Yard_HayValue") };
    expect(run(given).line("Yard_HayValue")).toMatchObject({ state: "required", isWithCover: true });
    const made = run({ ...given, rules: [rule("decline", test("Yard_HayValue", "5000", "Greater_Than"))] });
    expect(of(made, "Yard_HayValue")).toMatchObject({ state: "optional" });
    expect(of(made, "Yard_HayValue")).not.toHaveProperty("when");
    expect(made.reasons).toHaveLength(1);
  });

  it("has no sign of a cover that the client takes for each item, when the question is outside the list", () => {
    const sections = { Level: "all", Yard_HayValue: "all", Yard_NightGuardYN: "all" };
    const made = run({ covers: { ...covers, onlyWith: new Map() }, sections, rules: [rule("refer", test("Level", "Expert"))] });
    expect(made.line("Level")).toMatchObject({ state: "required" });
    expect(made.reasons).toEqual([]);
  });

  it("needs a choice when only its section shows that it is about the cover", () => {
    const sections = { Yard_HayValue: "stock", Yard_LockAge: "stock", Yard_NightGuardYN: "covers" };
    const made = run({ covers: { ...covers, onlyWith: new Map() }, sections, rules: [age] });
    expect(of(made, "Yard_LockAge")).toMatchObject({ when: '"NightGuardYN" is Yes', isAssumed: true });
    expect(run({ covers: { ...covers, onlyWith: new Map() }, sections: { ...sections, Yard_LockAge: "other" }, rules: [age] }).line("Yard_LockAge")).toMatchObject({ state: "required" });
  });
});

describe("an answer that shows that the client wants a cover", () => {
  const rules = [rule("decline", test("Yard_TackLimit", "£4,000"), test("Yard_LockAge", "10", "Greater_Than"))];
  const shown = when(setOf(), "Yard_LockAge", "Yard_TackLimit", "£2,000", "£4,000");

  it("needs a choice when each answer of the list shows another question, because that is no proof", () => {
    const made = run({ set: shown, rules });
    expect(made.required).toEqual(["Yard_LockAge"]);
    expect(of(made, "Yard_TackLimit")).toMatchObject({ state: "optional", isCoverChoice: true });
    expect(made.reasons).toHaveLength(1);
  });

  // The hand over has the questions of the warnings in its set, and the page does not. The two must agree, or the import blocks with no choice.
  it("does not count the question of a warning as another question", () => {
    const one = rule("warning", test("Level", "Novice"));
    const warning = { ...one, result: { ...one.result, reason: "Ask for the level again", rules: [[test("Level", "Novice")], [test("Level", "Expert")]] } };
    const { set, added } = withWarnings(setOf(), [{ id: "w", result: warning.result, answer: "confirm" }]);
    expect(added).toHaveLength(1);
    for (const each of [setOf(), set]) {
      const made = run({ set: each, rules: [rule("refer", test("Level", "Expert")), warning] });
      expect(made.line("Level")).toMatchObject({ state: "required" });
      expect([made.group, made.reasons]).toEqual([undefined, []]);
    }
  });

  it("stays optional when the price takes it as the choice of a cover", () => {
    const priced: PricedQuestions = new Map([["Yard_TackLimit", "cover"]]);
    const made = run({ rules, priced });
    expect(made.line("Yard_TackLimit")).toMatchObject({ state: "optional", isCoverChoice: true });
    expect(made.notes).toContain(decisionQuestionsText.optionalForCover(['"TackLimit" in "Yard"']));
    expect(made.notes.filter((note) => note.includes("TackLimit"))).toHaveLength(1);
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
    expect(made.reasons).toEqual([]);
  });
});
