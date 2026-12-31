import { describe, expect, it } from "vitest";
import { column } from "../../../../test/question-set-builder";
import { caseOf, cover, COVERS, netsOf, review, school, set as schoolSet } from "../../../../test/rating-school";
import type { QuestionSet } from "../../question-set/types";
import { coverNeeds, pricedQuestions } from "../ratings/priced-questions";
import { RATING_SETTINGS } from "../ratings/settings";
import { withConditions } from "../spec-conditions";
import { withFlags } from "../spec-required";
import { decisionQuestions, decisionQuestionsText, ofBuild, type RequiredChoice } from "./decision-questions";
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
function run({ change = (set) => set, choices = {}, optional = [], added = [] }: { change?: Change; choices?: Record<string, RequiredChoice>; optional?: string[]; added?: string[] } = {}) {
  const set = change(SET);
  const { spec, referCells } = rated(set);
  const made = decisionQuestions({
    set,
    rules: [],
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
  it("is too low for an item of a list, and no rule refers the case", () => {
    const found = rated(SET, [caseOf(none, [yard("Yes", ""), yard("Yes", "100000")])]);
    expect(netsOf(found)).toEqual(["200.00"]);
    const [stables] = [found.referCells.filter(({ item }) => found.spec.items.find(({ id }) => id === item)?.label === "Stables")];
    expect(stables).toEqual([]);
  });

  it("refers the case for a sum of the policy", () => {
    expect(coverNeeds(rated(SET)).get("SaddleValue")).toEqual({ covers: [{ question: "SaddlesYN", answer: "Yes" }], isSum: true, isNumber: true, refers: true });
    expect(coverNeeds(rated(SET)).get(STABLES)).toMatchObject({ isSum: true, refers: false });
  });
});

describe("a sum insured from the specification", () => {
  it("becomes required for a client who takes the cover, and only that client sees it", () => {
    const made = run();
    expect(made.required).toEqual(["SaddleValue", "TicketSales", STABLES]);
    expect([made.shows(STABLES), made.shows("SaddleValue")]).toEqual([["Yard_StableYN Yes"], ["SaddlesYN Yes"]]);
    expect(made.line(STABLES)).toMatchObject({ id: ofBuild(STABLES), state: "required", isWithCover: true, uses: ["price"], empty: ["price"] });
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
    expect(person.line(STABLES)).toEqual({ id: ofBuild(STABLES), name: STABLES, text: "Stables", table: "Yard", uses: ["price"], empty: ["price"], state: "optional" });
    for (const made of [text, person]) {
      expect(made.required).not.toContain(STABLES);
      expect(made.shows(STABLES)).toEqual([]);
      expect(made.notes).toContain(decisionQuestionsText.optionalForPrice(['"Stables" in "Yard"', '"Alarm" in "Yard"', '"ClaimsYN"']));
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
    expect(run({ change: later }).line("SaddleValue")).toMatchObject({ state: "optional", why: "condition" });
  });

  it("does not hide a sum that another price reads", () => {
    const { spec, referCells } = rated(SET);
    const loading = { ...spec.items.find(({ label }) => label === "Previous claims")!, id: "other" };
    const items = [...spec.items, { ...loading, factors: [{ ...loading.factors[0]!, question: "SaddleValue" }] }];
    expect(coverNeeds({ spec: { ...spec, items }, referCells }).get("SaddleValue")).toMatchObject({ isSum: false, isNumber: true });
  });
});
