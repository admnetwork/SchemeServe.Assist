import { describe, expect, it } from "vitest";
import { column } from "../../../../test/question-set-builder";
import { caseOf, cover, netsOf, rate, review, schoolSet } from "../../../../test/rating-school";
import { readOf } from "../../../../test/rating-fixed";
import type { QuestionSet, Rule } from "../../question-set/types";
import { coverGate } from "../rules/cover-condition";
import { decisionQuestions } from "../rules/decision-questions";
import type { SpecReferrals } from "../rules/no-price-rules";
import type { RuleSource } from "../rules/record";
import { coverNeeds } from "./priced-questions";

// A sum insured of each yard that the client leaves empty, with the cover chosen (slice 12 Part B Task 24). The premium of that yard is then 0.

type Options = { required?: boolean; hasKey?: boolean; shownBy?: string; hidesTable?: boolean };
function setWith({ required = false, hasKey = true, shownBy, hidesTable }: Options): QuestionSet {
  const set = schoolSet();
  const [first, ...rest] = set.questionPages;
  const own = [{ ...column("Name", "Text"), required: true }, { ...column("HayYN", "YesNo"), text: "Hay cover?", required: true, options: [] }, { ...column("HaySI", "Money"), text: "Value of the hay", required }, { ...column("BarnYN", "YesNo"), text: "Is there a barn?", required: true, options: [] }];
  const rule = (by: string): Rule => ({ testQuestionName: by, warningText: null, testParameter: "", testParameterColumnIndex: null, actionType: "DisplayTrigger", testType: "EQUAL", testValueType: "String", testValue: "Yes" }) as unknown as Rule;
  const triggers = [...(shownBy === undefined ? [] : [{ targetQuestion: "Yard_HaySI", action: "Show" as const, rules: [rule(shownBy)] }]), ...(hidesTable ? [{ targetQuestion: "Yard", action: "Show" as const, rules: [rule("ClaimsYN")] }] : [])];
  return { ...set, questionPages: [{ ...first!, questionTriggers: triggers, questions: first!.questions.map((one) => (one.formName === "Yard" ? { ...one, columns: [...one.columns, ...own].map((other) => ({ ...other, key: hasKey && other.formName === "Name" })) } : one)) }, ...rest] };
}
const reviewOf = (options: Options, cases = [caseOf()], rules: SpecReferrals = {}) => {
  const set = setWith(options);
  const got = readOf("# Riding School Scheme\n\n## 1. Rates\n\n- Hay: £5.00 for each £1,000 of the value\n", set, (id) => ({ covers: [{ ...cover("Hay", "Yard_HaySI", null), chosenBy: { question: "Yard_HayYN", answer: "Yes" } }], items: [rate("Hay", "rate-per-1000", id("- Hay"), "5.00")] }));
  return review(cases, got, undefined, set, rules);
};
const ruleOf = (options: Options, rules?: SpecReferrals) => reviewOf(options, undefined, rules).referCells.filter(({ cell }) => cell === -1).map((view) => ({ label: view.label, isWider: view.isWider, rules: view.state === "refers" ? view.source.result.rules : view.state }));
const test = (name: string, testValue: string) => ({ measure: "answer", question: "Yard", column: name, operator: "Equal_To", testValue });

describe("An empty sum insured of one yard", () => {
  it("refers, because the total has only the other yard", () => {
    const yards = [{ Yard_HayYN: "Yes", Yard_HaySI: "20000" }, { Yard_HayYN: "Yes", Yard_HaySI: "" }].map((own) => ({ Yard_StableSI: "0", Yard_Alarm: "None", Yard_BarnYN: "No", ...own }));
    // 20 x 5 = 100, and nothing for the second yard.
    expect(netsOf(reviewOf({}, [caseOf({}, yards)]))).toEqual(["100.00"]);
    expect(ruleOf({})).toEqual([{ label: 'No answer to "Value of the hay"', isWider: undefined, rules: [[test("HayYN", "Yes"), test("HaySI", "")]] }]);
  });

  // Without a key column, a rule cannot test the two answers in one row. A rule on the sum alone refers each yard with no hay.
  it("gets no rule when the table has no key column and the sum can be required with the cover", () => {
    expect(ruleOf({ hasKey: false })).toEqual([]);
    expect(ruleOf({ hasKey: false, shownBy: "Yard_HayYN" })).toEqual([]);
    const { spec, referCells } = reviewOf({ hasKey: false });
    const { lines } = decisionQuestions({ set: setWith({ hasKey: false }), rules: [], added: [], choices: new Map(), needs: coverNeeds({ spec, referCells }) });
    expect(lines).toMatchObject([{ name: "Yard_HaySI", state: "required", isWithCover: true }]);
  });

  it("keeps the rule on the sum when the table has no key column and the sum cannot be required", () => {
    const wide = [{ label: 'No answer to "Value of the hay"', isWider: true, rules: [[test("HaySI", "")]] }];
    expect(ruleOf({ hasKey: false, shownBy: "Yard_BarnYN" })).toEqual(wide);
    // A rule or a warning that reads the sum of each yard would not work with the condition.
    const reads = { result: { unitId: "R1", kind: "refer", reason: "Much hay", authorityLevel: 5, endorsement: null, untested: null, untestedKinds: [], rules: [[{ ...test("HaySI", "90000"), operator: "Greater_Than" }]] }, reference: null } as unknown as RuleSource;
    expect(ruleOf({ hasKey: false }, { accepted: [reads] })).toEqual(wide);
    expect(ruleOf({ hasKey: false }, { warnings: [reads] })).toEqual(wide);
  });

  // With an optional sum, the yard has no premium and the total has only the other yards. So the rule stays.
  it.each<[string, SpecReferrals["required"]]>([
    ["the specification says that the sum is optional", { optional: ["Yard_HaySI"], choices: [], added: [] }],
    ["the person makes the sum optional", { optional: [], choices: [["question:Yard_HaySI", "optional"]], added: [] }],
    ["the person makes a suggested sum optional", { optional: [], choices: [["s-hay", "optional"]], added: [{ id: "s-hay", sectionId: "s1", quote: "Value of the hay", page: null, name: "Yard_HaySI", text: "Value of the hay", table: "Yard" }] }],
  ])("keeps the rule on the sum when the table has no key column and %s", (_, required) => {
    const wide = [{ label: 'No answer to "Value of the hay"', isWider: true, rules: [[test("HaySI", "")]] }];
    expect(ruleOf({ hasKey: false }, { required })).toEqual(wide);
    const yards = [{ Yard_HayYN: "Yes", Yard_HaySI: "" }].map((own) => ({ Yard_StableSI: "0", Yard_Alarm: "None", Yard_BarnYN: "No", ...own }));
    expect(reviewOf({ hasKey: false }, [caseOf({}, yards)], { required }).referCells.filter(({ cell }) => cell === -1).map(({ state }) => state)).toEqual(["refers"]);
  });

  it("gets no rule when the person makes an optional sum required with the cover", () => {
    expect(ruleOf({ hasKey: false }, { required: { optional: ["Yard_HaySI"], choices: [["question:Yard_HaySI", "required"]], added: [] } })).toEqual([]);
  });

  it("does not count the rule of the rating for an empty sum as a reader of the sum", () => {
    const set = setWith({ hasKey: false });
    const wide = reviewOf({ hasKey: false, shownBy: "Yard_BarnYN" }).referCells.flatMap((view) => (view.state === "refers" ? [view.source.result] : []));
    expect(wide).toHaveLength(1);
    expect(coverGate(set, "Yard_HaySI", { covers: [{ question: "Yard_HayYN", answer: "Yes" }], isSum: true }, wide).kind).toBe("add");
  });

  it.each<[string, Options, boolean]>([
    ["is required", { required: true }, false],
    ["is required, and shows with the cover", { required: true, shownBy: "Yard_HayYN" }, false],
    ["is required, and shows for another answer", { required: true, shownBy: "Yard_BarnYN" }, true],
    // The table also has the question of the cover, so a client who can take the cover sees the sum.
    ["is required, and its table shows for another answer", { required: true, hidesTable: true }, false],
  ])("looks at a sum that %s", (_, options, refers) => {
    expect(ruleOf(options)).toHaveLength(refers ? 1 : 0);
  });
});
