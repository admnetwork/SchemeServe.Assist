import { describe, expect, it } from "vitest";
import { column } from "../../../../test/question-set-builder";
import { caseOf, cover, COVERS, netsOf, review, school, set as schoolSet } from "../../../../test/rating-school";
import type { QuestionSet } from "../../question-set/types";
import { coverNeeds, priceCovers, pricedQuestions } from "../ratings/priced-questions";
import { RATING_SETTINGS } from "../ratings/settings";
import { withConditions } from "../spec-conditions";
import { withFlags } from "../spec-required";
import { decisionQuestions, decisionQuestionsText, followed, ofBuild, type RequiredChoice } from "./decision-questions";
import { coverGate } from "./cover-condition";
import type { RuleSource } from "./record";
import { shownWhen } from "./shown-when";

// A question that the price of a cover needs, and that came from the specification (slice 18). The scheme is made up: the stables are an item of
// each yard, and the saddles and the tickets are of the policy.

type Change = (set: QuestionSet) => QuestionSet;
const STABLES = "Yard_StableSI";
// Each question is optional, and each yard has a question for the cover of the stables.
const SET: QuestionSet = {
  ...schoolSet,
  questionPages: schoolSet.questionPages.map((page) => ({
    ...page,
    questions: page.questions.map((one) => ({ ...one, text: one.formName, required: false, columns: one.formName !== "Yard" ? one.columns : [column("StableYN", "YesNo"), ...one.columns].map((own) => ({ ...own, required: false })) })),
  })),
};
const covers = [cover("Stables", STABLES, "Yard_StableYN"), COVERS[1]!, COVERS[2]!];
const none = { SaddlesYN: "No", SaddleValue: "", TicketsYN: "No", TicketSales: "" };
const yard = (StableYN: string, StableSI: string) => ({ Yard_StableYN: StableYN, Yard_StableSI: StableSI, Yard_Alarm: "None" });
const condition = (target: string, question: string, answer = "Yes"): Change => (set) =>
  withConditions(set, [{ sectionId: "one", conditions: [{ target, hasTarget: true, required: false, question, test: "is", answers: [answer] }] }]);

const rated = (set: QuestionSet, cases = [caseOf(none, [yard("Yes", "100000")])]) => review(cases, school(undefined, undefined, covers, set), RATING_SETTINGS, set);
function run({ change = (set) => set, choices = {}, optional = [], added = [], rules = [] }: { rules?: RuleSource[]; change?: Change; choices?: Record<string, RequiredChoice>; optional?: string[]; added?: string[] } = {}) {
  const set = change(SET);
  const { spec, referCells } = rated(set);
  const made = decisionQuestions({
    set,
    rules,
    added: added.map((name) => ({ id: `s-${name}`, sectionId: "s", quote: "", text: name, name, table: null, page: null })),
    choices: new Map(Object.entries(choices)),
    priced: pricedQuestions({ spec, referCells, settings: RATING_SETTINGS }),
    needs: coverNeeds({ spec, referCells }),
    optional: new Set(optional),
  });
  const fields = made.set.questionPages.flatMap(({ questions }) => questions).flatMap((one) => [{ name: one.formName!, required: one.required }, ...one.columns.map((own) => ({ name: `${one.formName}_${own.formName}`, required: own.required }))]);
  const shown = shownWhen(made.set);
  return {
    ...made,
    required: fields.flatMap(({ name, required }) => (required ? [name] : [])).sort(),
    line: (name: string) => made.lines.find((one) => one.name === name),
    shows: (name: string) => shown.filter((one) => one.name === name).flatMap(({ anyOf }) => anyOf.map((tests) => tests.map(({ question, answer }) => `${question} ${answer}`).join(" and "))),
  };
}

describe("the price of a cover with no sum insured", () => {
  // 100,000 at 2.00 for each 1,000 is 200. The empty yard has no premium, and the case has a price.
  it("is too low for an item of a list, so a rule refers the case", () => {
    const found = rated(SET, [caseOf(none, [yard("Yes", ""), yard("Yes", "100000")])]);
    expect(netsOf(found)).toEqual(["200.00"]);
    const [stables] = [found.referCells.filter(({ item }) => found.spec.items.find(({ id }) => id === item)?.label === "Stables")];
    expect(stables).toMatchObject([{ cell: -1, state: "refers" }]);
  });

  it("refers the case for a sum of the policy too", () => {
    expect(coverNeeds(rated(SET)).get("SaddleValue")).toEqual({ covers: [{ question: "SaddlesYN", answer: "Yes" }], isSum: true, isNumber: true, refers: true });
    expect(coverNeeds(rated(SET)).get(STABLES)).toMatchObject({ isSum: true, refers: true });
  });
});

describe("the covers of a price", () => {
  const { spec } = rated(SET);
  const saddles = { question: "SaddlesYN", answer: "Yes" };

  it("gives the choice of the cover for a question that only its price reads", () => {
    const { onlyWith, covers: found } = priceCovers({ spec, settings: RATING_SETTINGS });
    expect(onlyWith.get("SaddleValue")).toEqual([saddles]);
    // A loading of each cover reads the alarm too, so each client needs the answer.
    expect(onlyWith.get("Yard_Alarm")).toBeUndefined();
    expect(found).toContainEqual({ choice: saddles, questions: ["SaddlesYN", "SaddleValue"] });
  });

  it("takes the covers of a loading from the rating, and leaves out a question that a price reads for each client", () => {
    const claims = spec.items.find(({ label }) => label === "Previous claims")!;
    const withItem = (more: object, from = spec) => priceCovers({ spec: { ...from, items: [...from.items.filter((one) => one !== claims), { ...claims, ...more }] }, settings: RATING_SETTINGS }).onlyWith.get("ClaimsYN");
    expect(withItem({ covers: ["Saddles"] })).toEqual([saddles]);
    // With no named cover, the settings give the covers, and that is no fact about the question.
    const settings = { ...RATING_SETTINGS, loadingCovers: ["Saddles"] };
    expect(priceCovers({ spec: { ...spec, items: spec.items.map((one) => (one === claims ? { ...one, covers: undefined } : one)) }, settings }).onlyWith.get("ClaimsYN")).toBeUndefined();
    const noChoice = { ...spec, covers: spec.covers.map((one) => (one.name === "Saddles" ? { ...one, selectedBy: undefined } : one)) };
    expect(withItem({ covers: ["Saddles", "Stables"] }, noChoice)).toBeUndefined();
  });
});

describe("a sum insured from the specification", () => {
  it("becomes required for a client who takes the cover, and only that client sees it", () => {
    const made = run();
    expect(made.required).toEqual(["SaddleValue", "TicketSales", STABLES]);
    expect([made.shows(STABLES), made.shows("SaddleValue")]).toEqual([["Yard_StableYN Yes"], ["SaddlesYN Yes"]]);
    expect(made.line(STABLES)).toMatchObject({ id: ofBuild(STABLES), state: "required", isWithCover: true, uses: ["price"], empty: ["refer"] });
    expect(made.line("SaddleValue")).toMatchObject({ empty: ["refer"] });
    const names = ['"Stables" in "Yard"', '"SaddleValue"', '"TicketSales"'];
    expect(made.notes).toEqual([decisionQuestionsText.requiredForCover(names), decisionQuestionsText.shownWithCover(names), decisionQuestionsText.optionalForPrice(['"Alarm" in "Yard"', '"ClaimsYN"'])]);
  });

  it("keeps the condition of the build when it needs the cover", () => {
    const made = run({ change: condition("SaddleValue", "SaddlesYN") });
    expect(made.required).toContain("SaddleValue");
    expect(made.shows("SaddleValue")).toEqual(["SaddlesYN Yes"]);
  });

  it("stays optional when its condition does not need the cover, and says why", () => {
    const made = run({ change: condition("SaddleValue", "ClaimsYN") });
    expect(made.required).not.toContain("SaddleValue");
    expect(made.shows("SaddleValue")).toEqual(["ClaimsYN Yes"]);
    expect(made.line("SaddleValue")).toMatchObject({ state: "optional", why: "condition", empty: ["refer"] });
    // The person can still make it required.
    expect(run({ change: condition("SaddleValue", "ClaimsYN"), choices: { [ofBuild("SaddleValue")]: "required" } }).required).toContain("SaddleValue");
  });

  it("stays optional when the specification or the person says so", () => {
    const text = run({ optional: [STABLES] });
    expect(text.line(STABLES)).toMatchObject({ state: "optional", why: "specification" });
    const person = run({ choices: { [ofBuild(STABLES)]: "optional" } });
    expect(person.line(STABLES)).toEqual({ id: ofBuild(STABLES), name: STABLES, text: "Stables", table: "Yard", uses: ["price"], empty: ["refer"], state: "optional" });
    for (const made of [text, person]) {
      expect(made.required).not.toContain(STABLES);
      expect(made.shows(STABLES)).toEqual([]);
      expect(made.notes).toContain(decisionQuestionsText.optionalForPrice(['"Alarm" in "Yard"', '"ClaimsYN"']));
    }
    expect(run({ optional: [STABLES], choices: { [ofBuild(STABLES)]: "required" } }).required).toContain(STABLES);
  });

  it("changes no question that is already required", () => {
    const made = run({ change: (set) => withFlags(set, new Map([["SaddleValue", true]])) });
    expect(made.line("SaddleValue")).toBeUndefined();
    expect(made.shows("SaddleValue")).toEqual([]);
  });

  it("gives an accepted suggestion the same condition", () => {
    const made = run({ added: ["SaddleValue"] });
    expect(made.line("SaddleValue")).toMatchObject({ id: "s-SaddleValue", state: "required", isWithCover: true });
    expect(made.shows("SaddleValue")).toEqual(["SaddlesYN Yes"]);
  });

  it("gets no condition when the question of the cover waits for it, or is on a later page", () => {
    expect(run({ change: condition("SaddlesYN", "ClaimsYN") }).line("SaddleValue")).toMatchObject({ state: "required" });
    const later: Change = (set) => {
      const [first, second, ...rest] = set.questionPages;
      const moved = first!.questions.filter(({ formName }) => formName === "SaddlesYN");
      return { ...set, questionPages: [{ ...first!, questions: first!.questions.filter((one) => !moved.includes(one)) }, { ...first!, questionPageId: "PageLater", questions: moved, questionTriggers: [] }, second!, ...rest] };
    };
    expect(run({ change: later }).line("SaddleValue")).toMatchObject({ state: "optional", why: "everyone" });
  });

  // A client with 60,000 and no cover is declined now. With the condition, the sum has no answer and the case would continue.
  const test = (question: string, operator: "Greater_Than" | "Equal_To", testValue: string) => ({ measure: "answer" as const, question, column: null, operator, testValue });
  const ruleOf = (kind: RuleSource["result"]["kind"], tests: RuleSource["result"]["rules"], more: Partial<RuleSource["result"]> = {}): RuleSource => ({
    result: { unitId: "u", kind, reason: kind === "endorsement-trigger" ? null : "The saddles have a high value.", authorityLevel: null, endorsement: kind === "endorsement-trigger" ? "SAD1" : null, untested: null, untestedKinds: [], rules: tests, ...more },
    reference: null,
  });
  const high = test("SaddleValue", "Greater_Than", "50000");
  const withCover = test("SaddlesYN", "Equal_To", "Yes");

  it.each([["decline", "The saddles have a high value."], ["refer", "The saddles have a high value."], ["warning", "The saddles have a high value."], ["endorsement-trigger", "SAD1"]] as const)("does not hide a sum that a rule of the kind %s reads without the cover", (kind, name) => {
    const made = run({ rules: [ruleOf(kind, [[withCover, high], [high]])] });
    expect(made.shows("SaddleValue")).toEqual([]);
    expect(made.required).not.toContain("SaddleValue");
    expect(made.line("SaddleValue")).toMatchObject({ state: "optional", why: "rule", readBy: [name] });
    // Each way of the rule tests the cover too.
    expect(run({ rules: [ruleOf(kind, [[withCover, high]])] }).shows("SaddleValue")).toEqual(["SaddlesYN Yes"]);
  });

  it("does not hide a column that a total reads, or a sum that shows another question", () => {
    const total = ruleOf("refer", [[{ measure: "total", question: "Yard", column: "StableSI", operator: "Greater_Than", testValue: "900000" }]], { reason: "The stables have a high total." });
    expect(run({ rules: [total] }).line(STABLES)).toMatchObject({ state: "can-be-empty", readBy: ["The stables have a high total."] });
    const shows: Change = (set) => withConditions(set, [{ sectionId: "one", conditions: [{ target: "Horses", hasTarget: true, required: false, question: "SaddleValue", test: "more-than", answers: ["50000"] }] }]);
    expect(run({ change: shows }).line("SaddleValue")).toMatchObject({ why: "rule", readBy: ["Horses"] });
  });

  // The question is hidden for a client who takes the cover, so its required setting does not help.
  it("stays optional when its condition is too narrow for a cover", () => {
    const tests = (...ways: [string, string][][]): Change => (set) => ({
      ...set,
      questionPages: set.questionPages.map((page, index) => (index > 0 ? page : { ...page, questionTriggers: [...page.questionTriggers, ...ways.map((own) => ({ action: "Show" as const, targetQuestion: "SaddleValue", rules: own.map(([question, answer]) => ({ testQuestionName: question, warningText: null, testParameter: "", testParameterColumnIndex: 1, actionType: "DisplayTrigger" as const, testType: "REGEX" as const, testValue: `^${answer}$`, testValueType: "String" as const })) }))] })),
    });
    const cases: Record<string, Change> = {
      "with another test": tests([["SaddlesYN", "Yes"], ["Discipline", "Jumping"]]),
      hide: (set) => {
        const made = tests([["SaddlesYN", "Yes"]], [["ClaimsYN", "Yes"]])(set);
        return { ...made, questionPages: made.questionPages.map((page) => ({ ...page, questionTriggers: page.questionTriggers.map((one, index) => (index === 1 ? { ...one, action: "Hide" as const } : one)) })) };
      },
      page: (set) => {
        const [first, ...rest] = tests([["SaddlesYN", "Yes"]])(set).questionPages;
        const own = first!.questions.filter(({ formName }) => formName === "SaddleValue");
        const { targetQuestion: _target, ...trigger } = tests([["ClaimsYN", "Yes"]])(set).questionPages[0]!.questionTriggers[0]!;
        const pages = [{ ...first!, questionTriggers: [], questions: first!.questions.filter((one) => !own.includes(one)) }, { ...first!, questionPageId: "PageValue", questions: own }, ...rest];
        return { ...set, questionPages: pages, pageTriggers: [...set.pageTriggers, { ...trigger, pageName: "PageValue" } as never] };
      },
    };
    for (const [name, change] of Object.entries(cases)) expect([name, run({ change }).line("SaddleValue")]).toMatchObject([name, { state: "optional", why: "condition", empty: ["refer"] }]);
    expect(run({ change: tests([["SaddlesYN", "Yes"], ["Discipline", "Jumping"]], [["SaddlesYN", "Yes"]]) }).line("SaddleValue")).toMatchObject({ state: "required" });
  });

  it("stays optional when it is the sum of two covers and shows for one of them only", () => {
    const need = { covers: [{ question: "SaddlesYN", answer: "Yes" }, { question: "TicketsYN", answer: "Yes" }], isSum: true };
    expect(coverGate(condition("SaddleValue", "SaddlesYN")(SET), "SaddleValue", need)).toEqual({ kind: "none", why: "condition" });
    expect(coverGate(SET, "SaddleValue", need).kind).toBe("add");
  });

  it("follows a choice to the new name of the question, and says when the build has no such question", () => {
    const chosen = new Map([[ofBuild("OldValue"), "required" as const], ["s-1", "optional" as const]]);
    expect([...followed(chosen, new Map([["OldValue", "SaddleValue"]]))].sort()).toEqual([[ofBuild("SaddleValue"), "required"], ["s-1", "optional"]]);
    expect(followed(new Map([...chosen, [ofBuild("SaddleValue"), "optional" as const]]), new Map([["OldValue", "SaddleValue"]])).get(ofBuild("SaddleValue"))).toBe("optional");
    const made = run({ choices: { [ofBuild("OldValue")]: "required" } });
    expect([made.lost, made.notes[0]]).toEqual([["OldValue"], decisionQuestionsText.lost(["OldValue"])]);
  });

  it("ignores the condition of a page that also has the question of the cover", () => {
    const made = run({ change: (set) => {
      const { targetQuestion: _target, ...trigger } = condition("SaddleValue", "ClaimsYN")(set).questionPages[0]!.questionTriggers[0]!;
      return { ...set, pageTriggers: [...set.pageTriggers, { ...trigger, pageName: set.questionPages[0]!.questionPageId } as never] };
    } });
    expect(made.line("SaddleValue")).toMatchObject({ state: "required", isWithCover: true });
    expect(made.line(STABLES)).toMatchObject({ state: "required", isWithCover: true });
  });

  it("keeps each choice when the names go round", () => {
    const names = new Map([["A", "B"], ["B", "A"], ["X", "Y"]]);
    const kept = followed(new Map([[ofBuild("A"), "required"], [ofBuild("X"), "optional"]]), names);
    expect([...kept].sort()).toEqual([[ofBuild("A"), "required"], [ofBuild("Y"), "optional"]]);
  });

  it("says that each client must answer a sum that the person made required and that has no condition", () => {
    const choices = { [ofBuild("SaddleValue")]: "required" as const };
    const each = run({ choices, rules: [ruleOf("decline", [[high]])] });
    expect(each.line("SaddleValue")).toMatchObject({ state: "required", mustAnswer: "each" });
    expect(each.notes).toContain(decisionQuestionsText.requiredOfEach(['"SaddleValue"']));
    expect(each.notes.find((note) => note === decisionQuestionsText.requiredForCover(['"SaddleValue"']))).toBeUndefined();
    const seen = run({ choices, change: condition("SaddleValue", "ClaimsYN") });
    expect(seen.notes).toContain(decisionQuestionsText.requiredOfSeen(['"SaddleValue"']));
  });

  // The page has the question of the cover too, so its condition does not stop the condition of the cover. The rule does.
  it("says that each client who sees the sum must answer it when only its page has a condition", () => {
    const onPage: Change = (set) => {
      const { targetQuestion: _target, ...trigger } = condition("SaddleValue", "ClaimsYN")(set).questionPages[0]!.questionTriggers[0]!;
      return { ...set, pageTriggers: [...set.pageTriggers, { ...trigger, pageName: set.questionPages[0]!.questionPageId } as never] };
    };
    const made = run({ change: onPage, choices: { [ofBuild("SaddleValue")]: "required" }, rules: [ruleOf("decline", [[high]])] });
    expect(made.line("SaddleValue")).toMatchObject({ state: "required", mustAnswer: "seen" });
    expect(made.notes).toContain(decisionQuestionsText.requiredOfSeen(['"SaddleValue"']));
  });

  it("says that a total counts only the items with the cover, when the rule tests the cover too", () => {
    const inRow = { measure: "answer" as const, question: "Yard", column: "StableYN", operator: "Equal_To" as const, testValue: "Yes" };
    const total = { measure: "total" as const, question: "Yard", column: "StableSI", operator: "Greater_Than" as const, testValue: "900000" };
    const made = run({ rules: [ruleOf("refer", [[inRow, total]], { reason: "The stables have a high total." })] });
    expect(made.shows(STABLES)).toEqual(["Yard_StableYN Yes"]);
    expect(made.line(STABLES)).toMatchObject({ state: "required", totals: ["The stables have a high total."] });
    expect(made.notes).toContain(decisionQuestionsText.totalWithCover(['"The stables have a high total"']));
    expect(run().line(STABLES)?.totals).toBeUndefined();
  });

  it("does not hide a sum that another price reads", () => {
    const { spec, referCells } = rated(SET);
    const loading = { ...spec.items.find(({ label }) => label === "Previous claims")!, id: "other" };
    const items = [...spec.items, { ...loading, factors: [{ ...loading.factors[0]!, question: "SaddleValue" }] }];
    expect(coverNeeds({ spec: { ...spec, items }, referCells }).get("SaddleValue")).toMatchObject({ isSum: false, isNumber: true });
  });
});
