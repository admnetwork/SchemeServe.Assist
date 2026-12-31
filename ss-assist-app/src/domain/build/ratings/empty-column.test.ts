import { describe, expect, it } from "vitest";
import { column } from "../../../../test/question-set-builder";
import { caseOf, cover, netsOf, rate, review, schoolSet } from "../../../../test/rating-school";
import { readOf } from "../../../../test/rating-fixed";
import type { QuestionSet, Rule } from "../../question-set/types";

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
const reviewOf = (options: Options, cases = [caseOf()]) => {
  const set = setWith(options);
  const got = readOf("# Riding School Scheme\n\n## 1. Rates\n\n- Hay: £5.00 for each £1,000 of the value\n", set, (id) => ({ covers: [{ ...cover("Hay", "Yard_HaySI", null), chosenBy: { question: "Yard_HayYN", answer: "Yes" } }], items: [rate("Hay", "rate-per-1000", id("- Hay"), "5.00")] }));
  return review(cases, got, undefined, set);
};
const ruleOf = (options: Options) => reviewOf(options).referCells.filter(({ cell }) => cell === -1).map((view) => ({ label: view.label, isWider: view.isWider, rules: view.state === "refers" ? view.source.result.rules : view.state }));
const test = (name: string, testValue: string) => ({ measure: "answer", question: "Yard", column: name, operator: "Equal_To", testValue });

describe("An empty sum insured of one yard", () => {
  it("refers, because the total has only the other yard", () => {
    const yards = [{ Yard_HayYN: "Yes", Yard_HaySI: "20000" }, { Yard_HayYN: "Yes", Yard_HaySI: "" }].map((own) => ({ Yard_StableSI: "0", Yard_Alarm: "None", Yard_BarnYN: "No", ...own }));
    // 20 x 5 = 100, and nothing for the second yard.
    expect(netsOf(reviewOf({}, [caseOf({}, yards)]))).toEqual(["100.00"]);
    expect(ruleOf({})).toEqual([{ label: 'No answer to "Value of the hay"', isWider: undefined, rules: [[test("HayYN", "Yes"), test("HaySI", "")]] }]);
  });

  it("tests only the sum when the table has no key column, because the two answers can be of two yards", () => {
    expect(ruleOf({ hasKey: false })).toEqual([{ label: 'No answer to "Value of the hay"', isWider: true, rules: [[test("HaySI", "")]] }]);
  });

  it.each<[string, Options, boolean]>([
    ["is required", { required: true }, false],
    ["is required, and shows with the cover", { required: true, shownBy: "Yard_HayYN" }, false],
    ["is required, and shows for another answer", { required: true, shownBy: "Yard_BarnYN" }, true],
    ["is required, and its table shows for another answer", { required: true, hidesTable: true }, true],
  ])("looks at a sum that %s", (_, options, refers) => {
    expect(ruleOf(options)).toHaveLength(refers ? 1 : 0);
  });
});
