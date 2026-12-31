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

function open(results: readonly GivenResult[], set = setWith(LAST, NEXT), text = listSpec(...results.map(({ quote }) => quote))) {
  const sections = specSections(text);
  const match = runMatch(sections, Object.fromEntries(results.map((one) => [`- ${one.quote}`, [one]])), set);
  let choices = NO_CHOICES;
  const review = () => buildReview({ units: matchedUnits(match, set), set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (html) => html }, choices);
  const decisions = () => decisionGroups(review(), () => []);
  const groups = () => decisions().groups.filter(({ kind }) => kind === "amount");
  return {
    review,
    groups,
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
