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
import { amountsOf } from "./which-amount";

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

function open(results: readonly GivenResult[], first = setWith(LAST, NEXT), text = listSpec(...new Set(results.map(({ quote }) => quote))), key?: string) {
  const sections = specSections(text);
  let set = first;
  const match = runMatch(sections, key !== undefined ? { [key]: [...results] } : Object.fromEntries(results.map(({ quote }) => [`- ${quote}`, results.filter((one) => one.quote === quote)])), set);
  let choices = NO_CHOICES;
  const review = () => buildReview({ units: matchedUnits(match, set), set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (html) => html }, choices);
  const decisions = () => decisionGroups(review(), () => []);
  const groups = () => decisions().groups.filter(({ kind }) => kind === "amount");
  return {
    review,
    groups,
    // The open limits that no group has. Each one asks at its own rule.
    alone: () => (groups().some(({ isOpen }) => isOpen) ? null : review().items.flatMap((item) => amountsOf(item).filter(({ isOpen }) => isOpen).map(({ among }) => among.map(({ name }) => name)))),
    // The texts with a period that the question shows.
    periods: () => review().items.flatMap((item) => amountsOf(item).filter(({ isOpen }) => isOpen).map(({ periods, isBoth }) => [...periods.map(({ from, text: words }) => `${from}: ${words}`), ...(isBoth ? ["both"] : [])])),
    pick: (item: number, question: string, index = 0) => void (choices = decide(choices, review(), { do: "amount", ids: [review().items[item]!.id], among: amountsOf(review().items[item]!)[index]!.key, question })),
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
    expect(open([over(quote)], setWith(...texts)).toMake()).toBe(0);
  });

  it("asks at the rule alone when the words say the other question, with the present question first", () => {
    const now = open([over("Refer estimated wages over £500"), over("Refer last year's wages over £900", "900", "Amount2")]);
    expect([now.alone(), now.toMake()]).toEqual([[["Amount1", "Amount2"], ["Amount2", "Amount1"]], 2]);
    now.pick(0, "Amount2");
    expect([now.questions(), now.alone()]).toEqual([["Amount2", "Amount2"], [["Amount2", "Amount1"]]]);
  });

  it("reads the section when the rule does not name the amount", () => {
    const withLead = (lead: string, name: string) => open([over("Refer over £500", "500", name)], undefined, `## 1. Rules\n\n- Refer over £500\n\n${lead}\n`).toMake();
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
    expect(now.toMake()).toBe(0);
    expect(now.limits()).toEqual([limits]);
  });

  it("is no question when the model gives one result for each amount", () => {
    const quote = "Refer if last year's wages or the estimated wages are over £500";
    expect(open([over(quote, "500", "Amount1", { reason: "High wages last year" }), over(quote, "500", "Amount2", { reason: "High wages next year" })]).toMake()).toBe(0);
  });

  it("changes only the limit that is in doubt, with its test for an empty answer", () => {
    const { alone, pick, limits, review } = open([over2("Refer if wages last year are over £900 or wages are under £500", [test("Amount1", "more-than", "900")], [test("Amount1", "less-than", "500")])]);
    expect(alone()).toEqual([["Amount1", "Amount2"]]);
    pick(0, "Amount2");
    expect(limits()).toEqual([[["Amount1 900"], ["Amount2 500"]]]);
    expect(review().items[0]!.rule!.result.rules[1]!.every(({ question }) => question === "Amount2")).toBe(true);
  });

});

describe("the words about the time", () => {
  it.each([
    ["Refer wages over £500 with a claim in the last 5 years", "Amount1"],
    ["Refer wages over £500 when the next inspection is late", "Amount2"],
    ["Refer a claim last year, or wages over £500", "Amount1"],
  ])("ask at the rule alone when they are about another fact: %s", (quote, name) => {
    expect(open([over(quote, "500", name)]).alone()).toEqual([[name, name === "Amount1" ? "Amount2" : "Amount1"]]);
  });

  it.each([
    ["Refer last year's wages over £500", "Amount1"],
    ["Refer wages for the previous financial year over £500", "Amount1"],
    ["Refer over £500 of estimated annual wages", "Amount2"],
    ["Refer the expected payroll over £500", "Amount2"],
  ])("count beside the amount: %s", (quote, name) => {
    expect(open([over(quote, "500", name)]).toMake()).toBe(0);
  });

  it.each([
    ["What were last year's wages?", "What are your estimated wages?"],
    ["Wages in the last financial year", "Estimated wages"],
    ["Wages in the previous year", "Next year’s wages"],
  ])("do not make two amounts of one: %s", (...texts) => {
    expect(open([over("Refer wages over £500")], setWith(...texts)).groups()).toHaveLength(1);
  });
});

describe("a period in the clause of the amount", () => {
  const TURNOVER = ["Turnover for the last completed year", "Estimated turnover for the coming year"];
  const GROSS = ["Gross turnover for the last year", "Estimated gross turnover for the coming year"];

  it.each([
    ["Refer turnover over £500 last year", "Amount1", TURNOVER],
    ["Refer if turnover exceeded £500 in the last year", "Amount1", TURNOVER],
    ["Refer turnover of more than £500 in the previous financial year", "Amount1", TURNOVER],
    ["Refer turnover over £500 for the coming year", "Amount2", TURNOVER],
    ["Refer if turnover (last year) is over £500", "Amount1", TURNOVER],
    ["Refer turnover of the business last year over £500", "Amount1", TURNOVER],
    ["Refer if last year the turnover was over £500", "Amount1", TURNOVER],
    ["Refer turnover expected to exceed £500", "Amount2", TURNOVER],
    ["Refer last year's gross turnover over £500", "Amount1", GROSS],
    ["Refer estimated gross turnover over £500", "Amount2", GROSS],
  ] as const)("is clear: %s", (quote, name, texts) => {
    const set = setWith(...texts);
    expect(open([over(quote, "500", name)], set).toMake()).toBe(0);
    const other = name === "Amount1" ? "Amount2" : "Amount1";
    expect(open([over(quote, "500", other)], set).alone()).toEqual([[other, name]]);
  });

  it.each([
    "Refer turnover over £500 with a claim in the last 5 years",
    "Refer turnover over £500, no claim last year",
    "Refer turnover of £500 or more last year",
    "Refer turnover over £500 for firms started last year",
    "Refer turnover over £500 in the last survey",
    "Refer turnover over £500 in last year's accounts",
    "Refer if the last survey shows turnover over £500",
    "Refer turnover over £500 in the preceding year",
    "Refer if the last survey was bad and turnover is over £500",
    "Refer if turnover last year is high and turnover is over £500",
    "Refer turnover last year, estimated turnover, over £500",
  ])("is not certain, so the rule asks alone: %s", (quote) => {
    expect(open([over(quote)], setWith(...TURNOVER)).alone()).toEqual([["Amount1", "Amount2"]]);
  });

  it("keeps a rule with a period out of the group", () => {
    const now = open([over("Refer turnover over £500"), over("Decline turnover over £900 last year", "900", "Amount1", { kind: "decline", authorityLevel: null }), over("Refer turnover over £700 with a claim last year", "700")], setWith(...TURNOVER));
    expect(now.groups()).toMatchObject([{ members: [{ id: now.review().items[0]!.id }] }]);
    expect(now.review().items.map(({ open: why }) => why.includes("amount"))).toEqual([true, false, true]);
    now.choose({ question: "Amount2" });
    expect(now.questions()).toEqual(["Amount2", "Amount1", "Amount1"]);
    expect(now.alone()).toEqual([["Amount1", "Amount2"]]);
  });

  it("looks at each limit alone, also when the rule has the two questions", () => {
    const now = open([over2("Refer estimated turnover over £900 or turnover under £500", [test("Amount2", "more-than", "900")], [test("Amount1", "less-than", "500")])], setWith(...TURNOVER));
    expect([now.alone(), now.toMake()]).toEqual([[["Amount1", "Amount2"]], 1]);
    now.pick(0, "Amount2");
    expect([now.limits(), now.toMake()]).toEqual([[[["Amount2 900"], ["Amount2 500"]]], 0]);
  });

  it("asks when the model used the two questions and the text gives no period", () => {
    const now = open([over2("Refer turnover over £500", [test("Amount1", "more-than", "500")], [test("Amount2", "more-than", "500")])], setWith(...TURNOVER));
    // The rule also has the question about a sum, so it is not in a group.
    expect([now.review().items[0]!.open, now.alone(), now.toMake()]).toEqual([["untested", "amount"], [["Amount1", "Amount2"]], 1]);
    now.pick(0, "Amount2");
    expect([now.limits(), now.toMake()]).toEqual([[[["Amount2 500"]]], 0]);
  });

  it("reads a question that has a word which starts a clause", () => {
    const now = open([over("Refer turnover without tax over £500 last year")], setWith("Turnover without tax for the last year", "Estimated turnover without tax for the coming year"));
    expect(now.toMake()).toBe(0);
  });

  it("opens an own question again when its question leaves the build", () => {
    const now = open([over("Refer turnover over £500 with a claim last year")], setWith(...TURNOVER));
    now.pick(0, "Amount2");
    expect(now.toMake()).toBe(0);
    now.swap(setWith(TURNOVER[0]!));
    expect([now.toMake(), now.alone()]).toEqual([1, [["Amount1"]]]);
  });
});

describe("a period outside the words of the rule", () => {
  const TURNOVER = setWith("Turnover for the last completed year", "Estimated turnover for the coming year");
  const table = (header: string, row: string, intro = "") => `## 3. Limits\n\n${intro}| ${header} |\n|${header.split("|").map(() => " --- |").join("")}\n${row}\n`;
  const inTable = (header: string, row: string, anyOf: GivenResult["anyOf"], intro?: string) => open([over2(row, ...anyOf)], TURNOVER, table(header, row, intro), "| Turnover");

  it("is clear when the header of the own column gives the period of each limit", () => {
    const row = "| Turnover | £500 | £900 | 2 |";
    const right = inTable("Item | Last year over | Estimate over | Level", row, [[test("Amount1", "more-than", "500")], [test("Amount2", "more-than", "900")]]);
    expect([right.groups(), right.toMake()]).toEqual([[], 0]);
    const wrong = inTable("Item | Last year over | Estimate over | Level", row, [[test("Amount1", "more-than", "500")], [test("Amount1", "more-than", "900")]]);
    expect([wrong.groups(), wrong.periods()]).toEqual([[], [["header: Estimate over"]]]);
    wrong.pick(0, "Amount2");
    expect([wrong.limits(), wrong.toMake()]).toEqual([[[["Amount1 500"], ["Amount2 900"]]], 0]);
  });

  it("gives each limit an answer of its own when code cannot match its cell", () => {
    const now = inTable("Item | Last year over | Estimate over | Level", "| Turnover | £500 | £500 | 2 |", [[test("Amount1", "more-than", "500")], [test("Amount1", "less-than", "500")]]);
    expect([now.groups(), now.periods()]).toEqual([[], [["header: Last year over", "header: Estimate over"], ["header: Last year over", "header: Estimate over"]]]);
    now.pick(0, "Amount2", 1);
    expect([now.limits(), now.toMake()]).toEqual([[[["Amount1 500"], ["Amount2 500"]]], 1]);
  });

  it("is clear with one column that gives the period", () => {
    const row = "| Turnover | over £500 | 2 |";
    expect(inTable("Item | Estimated for next year | Level", row, [[test("Amount2", "more-than", "500")]]).toMake()).toBe(0);
    expect(inTable("Item | Estimated for next year | Level", row, [[test("Amount1", "more-than", "500")]]).alone()).toEqual([["Amount1", "Amount2"]]);
    expect(inTable("Item | At the last survey | Level", row, [[test("Amount1", "more-than", "500")]]).alone()).toEqual([["Amount1", "Amount2"]]);
  });

  it.each([
    ["the title", "## 3. Last year's figures\n\n- Refer turnover over £500\n", "- Refer", "Refer turnover over £500", "title: 3. Last year's figures"],
    ["the sentence above the list", "## 3. Limits\n\nRefer if, in the last financial year:\n\n- turnover was over £500\n- wages were over £900\n", "- turnover", "turnover was over £500", "sentence: Refer if, in the last financial year:"],
    ["the sentence above the table", table("Item | Limit", "| Turnover | over £500 |", "These are the limits for last year.\n\n"), "| Turnover", "| Turnover | over £500 |", "sentence: These are the limits for last year."],
    ["the other words of the text", listSpec("For last year: refer turnover over £500"), "- For", "refer turnover over £500", "text: For last year:"],
  ])("asks at the rule alone, and shows the words, for %s", (_name, text, key, quote, words) => {
    const now = open([over(quote)], TURNOVER, text, key);
    expect([now.groups(), now.alone(), now.periods(), now.toMake()]).toEqual([[], [["Amount1", "Amount2"]], [[words]], 1]);
  });

  it("asks about a header when the title also gives a period", () => {
    const row = "| Turnover | over £500 | 2 |";
    const text = table("Item | Estimated for next year | Level", row).replace("3. Limits", "3. Last year's figures");
    expect(open([over(row, "500", "Amount2")], TURNOVER, text, "| Turnover").periods()).toEqual([["title: 3. Last year's figures", "header: Estimated for next year"]]);
  });
});

describe("a period in an earlier text of the section", () => {
  const TURNOVER = setWith("Turnover for the last completed year", "Estimated turnover for the coming year");
  const LIST = "- turnover over £500\n- wages over £900\n";
  const TABLE = "| Item | Limit |\n| --- | --- |\n| Turnover | over £500 |\n";
  const ALL = "All figures are for the last financial year.";

  it.each([
    ["an earlier sentence above the list", `These limits use the figures of the last financial year. Refer if:\n\n${LIST}`, "- turnover", "sentence: These limits use the figures of the last financial year."],
    ["a paragraph above the lead", `${ALL}\n\nRefer if:\n\n${LIST}`, "- turnover", `sentence: ${ALL}`],
    ["an earlier sentence above the table", `${ALL} Refer over the limit.\n\n${TABLE}`, "| Turnover", `sentence: ${ALL}`],
    ["two paragraphs above the table", `${ALL}\n\nRefer over the limit.\n\nSee each row.\n\n${TABLE}`, "| Turnover", `sentence: ${ALL}`],
    ["a paragraph above a paragraph", `${ALL}\n\nRefer turnover over £500.\n`, "Refer turnover", `sentence: ${ALL}`],
    ["an item that is no rule", `- ${ALL}\n${LIST}`, "- turnover", `sentence: ${ALL}`],
    ["a bold title in the section", `**Figures of last year**\n\nRefer if:\n\n${LIST}`, "- turnover", "sentence: Figures of last year"],
  ])("asks at the rule alone, and shows it: %s", (_name, body, key, words) => {
    const quote = key === "| Turnover" ? "| Turnover | over £500 |" : key === "- turnover" ? "turnover over £500" : "Refer turnover over £500";
    const now = open([over(quote)], TURNOVER, `## 3. Limits\n\n${body}`, key);
    expect([now.groups(), now.alone(), now.periods()]).toEqual([[], [["Amount1", "Amount2"]], [[words]]]);
  });

  it("does not count the words of another rule, or a later text", () => {
    const quotes = ["Refer claims in the last year over £700", "Refer turnover over £500"] as const;
    const now = open([over(quotes[0], "700", "Fee"), over(quotes[1])], TURNOVER, `## 3. Limits\n\n- ${quotes[0]}\n- ${quotes[1]}\n\nThis guide is of last year.\n`);
    expect([now.groups().length, now.toMake()]).toEqual([1, 1]);
  });

  it("does not count the words of a rule that no question can test", () => {
    const quotes = ["The site had a flood in the last ten years", "Refer turnover over £500"] as const;
    const now = open([over2(quotes[0]), over(quotes[1])], TURNOVER, `## 3. Refer\n\n- ${quotes[0]}\n- ${quotes[1]}\n`);
    expect(now.groups()).toHaveLength(1);
  });

  it("counts a sentence that the quote of another rule has beside its limit", () => {
    const quote = `${ALL} Refer wages over £700.`;
    const now = open([over(quote, "700", "Fee"), over("Refer turnover over £500")], TURNOVER, `## 3. Limits\n\n- ${quote}\n- Refer turnover over £500\n`);
    expect([now.groups(), now.periods()]).toEqual([[], [[`sentence: ${ALL}`]]]);
  });

  it.each([["Policy period", 1], ["Terms by month", 1], ["Figures of last year", 0]] as const)("reads the title of a section above: %s", (title, groups) => {
    const now = open([over("Refer turnover over £500")], TURNOVER, `## 3. ${title}\n\n### 3.1 Limits\n\n- Refer turnover over £500\n`);
    expect(now.groups()).toHaveLength(groups);
  });
});

describe("a period in the text of a section above", () => {
  const TURNOVER = setWith("Turnover for the last completed year", "Estimated turnover for the coming year");
  const ALL = "All figures are for the last financial year.";
  const LIST = "- turnover over £500\n";
  it.each([
    ["a list", LIST, "- turnover", "turnover over £500"],
    ["a list with a sentence above it", `Refer if:\n\n${LIST}`, "- turnover", "turnover over £500"],
    ["a table", "| Item | Limit |\n| --- | --- |\n| Turnover | over £500 |\n", "| Turnover", "| Turnover | over £500 |"],
    ["a paragraph", "Refer turnover over £500.\n", "Refer turnover", "Refer turnover over £500"],
    ["a second subsection", `- Fee over £900\n\n### 3.2 Refer\n\n${LIST}`, "- turnover", "turnover over £500"],
  ])("makes the rule ask alone: %s", (_name, body, key, quote) => {
    const now = open([over(quote)], TURNOVER, `## 3. Limits\n\n${ALL}\n\n### 3.1 Refer\n\n${body}`, key);
    expect([now.groups(), now.periods()]).toEqual([[], [[`sentence: ${ALL}`]]]);
  });

  it("does not count when it is in a subsection beside the one of the rule", () => {
    const now = open([over("turnover over £500")], TURNOVER, `## 3. Limits\n\n### 3.1 Guide\n\n${ALL}\n\n### 3.2 Refer\n\n${LIST}`, "- turnover");
    expect(now.groups()).toMatchObject([{ said: [{ sectionTitle: "3.1 Guide", text: ALL }], saidCount: 1 }]);
  });
});

describe("the other sentences with a period", () => {
  const TURNOVER = setWith("Turnover for the last completed year", "Estimated turnover for the coming year");
  const saidIn = (before: string, after = "") => {
    const now = open([over("Refer turnover over £500")], TURNOVER, `## 1. Guide\n\n${before}\n\n## 2. Refer\n\n- Refer turnover over £500\n${after}`, "- Refer");
    return now.groups().map(({ said, saidCount }) => [said!.map(({ sectionTitle, text }) => `${sectionTitle}: ${text}`), saidCount]);
  };

  it("are beside the question of the group, with their section, before and after the rule", () => {
    expect(saidIn("Welcome. The **turnover** is of last year. See each limit.", "\nThe limits are for the coming year.\n")).toEqual([[["2. Refer: The limits are for the coming year.", "1. Guide: The turnover is of last year."], 2]]);
  });

  it("have a word for the time that decides, and a word for the amount", () => {
    expect(saidIn("The last survey was good.\n\nThe turnover is yearly.\n\nThe wages are of last year.")).toEqual([[[], 0]]);
  });

  it("are not the questions of the build", () => {
    expect(saidIn("- Turnover for the last completed year\n\n| Question | Type |\n| --- | --- |\n| Estimated turnover for the coming year | Money |")).toEqual([[[], 0]]);
  });

  it("are five at most, with the count of all, and the sentences come before the rows", () => {
    const row = "| Item | Note |\n| --- | --- |\n| Figures | of last year |\n\n";
    const [[said, count]] = saidIn(row + [1, 2, 3, 4, 5].map((n) => `Turnover ${n} is of last year.`).join("\n\n")) as [[string[], number]];
    expect([said.length, said[0], said[4], count]).toEqual([5, "1. Guide: Turnover 1 is of last year.", "1. Guide: Turnover 5 is of last year.", 6]);
    expect(saidIn(row)).toEqual([[["1. Guide: Figures, of last year"], 1]]);
  });

  it("shows a sentence about all the limits first, also after five sentences about the amount", () => {
    const five = [1, 2, 3, 4, 5].map((n) => `Turnover ${n} is of last year.`).join("\n\n");
    const [[said, count]] = saidIn(`${five}\n\nAll limits are for the last financial year.`) as [[string[], number]];
    expect([said.length, said[0], said[1], count]).toEqual([5, "1. Guide: All limits are for the last financial year.", "1. Guide: Turnover 1 is of last year.", 6]);
  });

  it.each([
    "All values are for the last financial year.",
    "The basis is the last financial year.",
    "Unless stated, use the last financial year.",
    "All thresholds use last year's accounts.",
    "Each limit is for the last financial year.",
    "Use the figure of last year.",
  ])("shows %s", (sentence) => {
    expect(saidIn(sentence)).toEqual([[[`1. Guide: ${sentence}`], 1]]);
  });

  it("are not the words of another rule", () => {
    const quote = "Refer estimated turnover over £900";
    const now = open([over("Refer turnover over £500"), over(quote, "900", "Amount2")], TURNOVER);
    expect(now.groups()).toMatchObject([{ said: [], saidCount: 0 }]);
  });
});

describe("a text that names two periods for one amount", () => {
  const TURNOVER = setWith("Turnover for the last completed year", "Estimated turnover for the coming year");
  const TEXTS = ["Refer if actual or estimated turnover is over £500", "Refer last year's or estimated turnover over £500", "Refer previous and projected turnover over £500", "Refer historic or estimated turnover over £500", "Refer turnover over £500 last year or next year", "Refer last year's turnover or estimated turnover over £500", "Refer actual/estimated turnover over £500"];

  it.each(TEXTS.flatMap((quote) => ["Amount1", "Amount2"].map((name) => [quote, name] as const)))("asks at the rule: %s, with %s", (quote, name) => {
    const now = open([over(quote, "500", name)], TURNOVER);
    expect([now.groups(), now.alone(), now.periods()]).toEqual([[], [[name, name === "Amount1" ? "Amount2" : "Amount1"]], [["both"]]]);
  });

  it("asks for a historic amount alone", () => {
    expect(open([over("Refer historic turnover over £500")], TURNOVER).alone()).toEqual([["Amount1", "Amount2"]]);
  });

  it("does not see two periods where each amount has its own limit", () => {
    const now = open([over2("Refer if turnover is under £500 last year and estimated turnover is over £900", [test("Amount1", "less-than", "500"), test("Amount2", "more-than", "900")])], TURNOVER);
    expect(now.toMake()).toBe(0);
  });
});
