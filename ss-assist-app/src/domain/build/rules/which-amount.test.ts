import { describe, expect, it } from "vitest";
import { given } from "../../../../test/rule-match";
import { test } from "../../../../test/rule-result";
import { listSpec, reviewSet, runMatch } from "../../../../test/rules-review";
import type { QuestionSet } from "../../question-set/types";
import { wordsText } from "../../rules/words";
import { specSections } from "../spec-sections";
import { decideGroup, decisionGroups, type GroupChoice } from "./decision-groups";
import { specEndorsements } from "./endorsement-record";
import { matchedUnits } from "./match";
import type { GivenResult } from "./match-reply";
import { buildReview } from "./review";
import { decide, NO_CHOICES } from "./review-choice";

// A limit whose words fit two questions of the set (slice 18). Synthetic values only.

const LAST = "Wages for the last completed year";
const NEXT = "Total estimated wages for the coming twelve months";
function setWith(...texts: string[]): QuestionSet {
  const set = reviewSet();
  const [page, ...others] = set.questionPages;
  const fee = page!.questions.find(({ formName }) => formName === "Fee")!;
  return { ...set, questionPages: [{ ...page!, questions: [...page!.questions, ...texts.map((text, index) => ({ ...fee, formName: `Amount${index + 1}`, text }))] }, ...others] };
}
const over = (quote: string, limit = "500", name = "Amount1", more: Partial<GivenResult> = {}) => given(quote, { reason: quote, authorityLevel: 2, anyOf: [[test(name, "more-than", limit)]], ...more });

function open(results: readonly GivenResult[], first = setWith(LAST, NEXT), text = listSpec(...new Set(results.map(({ quote }) => quote)))) {
  const sections = specSections(text);
  let set = first;
  const match = runMatch(sections, Object.fromEntries(results.map(({ quote }) => [`- ${quote}`, results.filter((one) => one.quote === quote)])), set);
  let choices = NO_CHOICES;
  const review = () => buildReview({ units: matchedUnits(match, set), set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (html) => html }, choices);
  const decisions = () => decisionGroups(review(), () => []);
  const groups = () => decisions().groups.filter(({ kind }) => kind === "amount");
  return {
    review,
    groups,
    swap: (next: QuestionSet) => void (set = next),
    limits: () => review().items.map(({ rule }) => rule!.result.rules.map((tests) => tests.filter(({ testValue }) => testValue !== "").map(({ question, testValue }) => `${question} ${testValue}`))),
    toMake: () => decisions().toMake,
    choose: (choice: GroupChoice, index = 0) => void (choices = decideGroup(choices, review(), groups()[index]!, choice)),
    act: (action: "leave-out" | "set-back", index: number) => void (choices = decide(choices, review(), action === "set-back" ? { do: action, id: review().items[index]!.id } : { do: action, ids: [review().items[index]!.id] })),
    questions: () => review().items.map(({ rule }) => rule!.result.rules.flat().map(({ question }) => question).find((name) => name.startsWith("Amount"))),
  };
}

describe("a limit that fits two questions", () => {
  it("is one question for the group, with both questions, and the choice changes each rule", () => {
    const { review, groups, toMake, choose, questions } = open([over("Refer wages over £500"), over("Refer payroll above £900", "900", "Amount1", { authorityLevel: 3 })]);
    expect(groups()).toMatchObject([{ isOpen: true, choices: ["set-question"], questions: [{ name: "Amount1", text: LAST }, { name: "Amount2", text: NEXT }], members: [{}, {}] }]);
    expect(review().items.map(({ open: why }) => why)).toEqual([["amount"], ["amount"]]);
    expect(toMake()).toBe(1);
    choose({ question: "Amount2" });
    expect(questions()).toEqual(["Amount2", "Amount2"]);
    expect(review().items.map(({ state, words }) => [state, wordsText(words[0]!).includes(NEXT)])).toEqual([["built", true], ["built", true]]);
    expect(review().accepted.rules.map(({ result }) => result.rules[0]![0]!.question)).toEqual(["Amount2", "Amount2"]);
    expect(toMake()).toBe(0);
    choose({ question: "Amount1" });
    expect(questions()).toEqual(["Amount1", "Amount1"]);
  });

  it("also settles the question when the person keeps the one of the model, and asks again after a set back", () => {
    const { review, toMake, choose, act, questions } = open([over("Refer wages over £500")]);
    choose({ question: "Amount1" });
    expect([questions(), toMake()]).toEqual([["Amount1"], 0]);
    act("set-back", 0);
    expect(review().items[0]!.open).toEqual(["amount"]);
    act("leave-out", 0);
    expect(toMake()).toBe(0);
  });

  it("does not take a question that is not in the group", () => {
    const { choose, toMake, questions } = open([over("Refer wages over £500")]);
    choose({ question: "Fee" });
    expect([questions(), toMake()]).toEqual([["Amount1"], 1]);
  });

  it.each([
    ["Refer wages of last year over £500", LAST, NEXT],
    ["Refer over £500 of cover for the boat", "Value of the boat", "Value of the trailer"],
    ["Refer wages over £500", LAST, "Estimated wages of the drivers for the coming year"],
    ["Refer wages over £500", LAST, "Estimated cost of fuel for the coming year"],
  ])("is no question when the words fit one question better: %s", (quote, ...texts) => {
    expect(open([over(quote)], setWith(...texts)).groups()).toEqual([]);
  });

  it("asks when the words say the other question", () => {
    expect(open([over("Refer estimated wages over £500")]).groups()).toHaveLength(1);
  });

  it("reads the section when the rule does not name the amount", () => {
    const withLead = (lead: string, name: string) => open([over("Refer over £500", "500", name)], undefined, `## 1. Rules\n\n${lead}\n\n- Refer over £500\n`).groups().length;
    expect(withLead("The price goes by the estimated wages.", "Amount2")).toBe(0);
    expect(withLead("The price goes by the estimated wages.", "Amount1")).toBe(1);
    expect(withLead("The price goes by the wages.", "Amount2")).toBe(1);
  });

  it("makes one group for each list of questions", () => {
    const { groups, choose, questions } = open([over("Refer wages over £500"), over("Refer rent over £500", "500", "Amount3")], setWith(LAST, NEXT, "Rent of last year", "Expected rent of next year"));
    expect(groups().map(({ questions: among }) => among!.map(({ name }) => name))).toEqual([["Amount1", "Amount2"], ["Amount3", "Amount4"]]);
    choose({ question: "Amount4" }, 1);
    expect(questions()).toEqual(["Amount1", "Amount4"]);
    expect(groups().map(({ isOpen }) => isOpen)).toEqual([true, false]);
  });

  it("joins two texts that are one rule after the choice", () => {
    const { review, choose } = open([over("Refer wages over £500"), over("Refer the wage bill over £500", "500", "Amount2")]);
    expect(review().items).toHaveLength(2);
    choose({ question: "Amount2" });
    expect(review().items).toMatchObject([{ state: "built", sources: [{}, {}] }]);
  });
});

const over2 = (quote: string, ...anyOf: GivenResult["anyOf"]) => given(quote, { reason: quote, authorityLevel: 2, anyOf });

describe("a choice whose question leaves the build", () => {
  it("opens the decision again, and the question that is left settles it", () => {
    const { review, groups, choose, swap, toMake, questions } = open([over("Refer wages over £500")]);
    choose({ question: "Amount2" });
    swap(setWith(LAST));
    expect(review().items).toMatchObject([{ state: "decision", open: ["amount"], choice: {} }]);
    expect(questions()).toEqual(["Amount1"]);
    expect(groups()).toMatchObject([{ isOpen: true, questions: [{ name: "Amount1" }] }]);
    choose({ question: "Amount1" });
    expect([toMake(), review().items[0]!.state]).toEqual([0, "built"]);
    swap(setWith(LAST, NEXT));
    expect([toMake(), questions()]).toEqual([0, ["Amount1"]]);
  });

  it("is there again when the question comes back", () => {
    const { choose, swap, toMake, questions } = open([over("Refer wages over £500")]);
    choose({ question: "Amount2" });
    swap(setWith(LAST));
    swap(setWith(LAST, NEXT));
    expect([toMake(), questions()]).toEqual([0, ["Amount2"]]);
  });
});

describe("a rule that names two amounts", () => {
  it.each([
    ["and", over2("Refer if wages last year are under £500 and estimated wages are over £900", [test("Amount1", "less-than", "500"), test("Amount2", "more-than", "900")]), [["Amount1 500", "Amount2 900"]]],
    ["or", over2("Refer if last year's wages or the estimated wages are over £500", [test("Amount1", "more-than", "500")], [test("Amount2", "more-than", "500")]), [["Amount1 500"], ["Amount2 500"]]],
  ])("is no question, with %s", (_name, rule, limits) => {
    const now = open([rule]);
    expect(now.groups()).toEqual([]);
    expect(now.limits()).toEqual([limits]);
  });

  it("is no question when the model gives one result for each amount", () => {
    const quote = "Refer if last year's wages or the estimated wages are over £500";
    expect(open([over(quote, "500", "Amount1", { reason: "High wages last year" }), over(quote, "500", "Amount2", { reason: "High wages next year" })]).groups()).toEqual([]);
  });

  it("changes only the limit that is in doubt, with its test for an empty answer", () => {
    const { groups, choose, limits, review } = open([over2("Refer if wages last year are over £900 or wages are under £500", [test("Amount1", "more-than", "900")], [test("Amount1", "less-than", "500")])]);
    expect(groups()).toMatchObject([{ questions: [{ name: "Amount1" }, { name: "Amount2" }] }]);
    choose({ question: "Amount2" });
    expect(limits()).toEqual([[["Amount1 900"], ["Amount2 500"]]]);
    expect(review().items[0]!.rule!.result.rules[1]!.every(({ question }) => question === "Amount2")).toBe(true);
  });

  it("always has the question of the model as a choice", () => {
    const { groups } = open([over("Refer estimated wages over £500")]);
    expect(groups()[0]!.questions!.map(({ name }) => name)).toContain("Amount1");
  });
});

describe("the words about the time", () => {
  it.each([
    ["Refer wages over £500 with a claim in the last 5 years", "Amount1"],
    ["Refer wages over £500 when the next inspection is late", "Amount2"],
    ["Refer a claim last year, or wages over £500", "Amount1"],
  ])("do not count when they are about another fact: %s", (quote, name) => {
    expect(open([over(quote, "500", name)]).groups()).toHaveLength(1);
  });

  it.each([
    ["Refer last year's wages over £500", "Amount1"],
    ["Refer wages for the previous financial year over £500", "Amount1"],
    ["Refer over £500 of estimated annual wages", "Amount2"],
    ["Refer the expected payroll over £500", "Amount2"],
  ])("count beside the amount: %s", (quote, name) => {
    expect(open([over(quote, "500", name)]).groups()).toEqual([]);
  });

  it.each([
    ["What were last year's wages?", "What are your estimated wages?"],
    ["Wages in the last financial year", "Estimated wages"],
    ["Wages in the previous year", "Next year’s wages"],
  ])("do not make two amounts of one: %s", (...texts) => {
    expect(open([over("Refer wages over £500")], setWith(...texts)).groups()).toHaveLength(1);
  });
});
