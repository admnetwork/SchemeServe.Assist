import { describe, expect, it } from "vitest";
import { given } from "../../../../test/rule-match";
import { listSpec, reviewSet, runMatch } from "../../../../test/rules-review";
import { test } from "../../../../test/rule-result";
import { specSections } from "../spec-sections";
import { decisionGroups } from "./decision-groups";
import { specEndorsements } from "./endorsement-record";
import { matchedUnits } from "./match";
import type { GivenResult } from "./match-reply";
import type { RuleResultCondition } from "./result";
import { buildReview } from "./review";
import { NO_CHOICES, decide, type ReviewAction } from "./review-choice";

// The numbers in the words of a rule, beside the number of its condition (slice 18). Synthetic values only.

const set = reviewSet();
const rule = (quote: string, condition: RuleResultCondition, more: Partial<GivenResult> = {}) => given(quote, { anyOf: [[condition]], reason: "Too many", authorityLevel: 9, ...more });

function open(replies: Record<string, GivenResult[]>) {
  const sections = specSections(listSpec(...Object.keys(replies)));
  const units = matchedUnits(runMatch(sections, Object.fromEntries(Object.entries(replies).map(([text, results]) => [`- ${text}`, results])), set), set);
  let choices = NO_CHOICES;
  const now = () => buildReview({ units, set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (text) => text }, choices);
  return { units, now, act: (action: ReviewAction) => (choices = decide(choices, now(), action)) };
}
const proposedFor = (quote: string, name = "Dogs") => open({ [quote]: [rule(quote, test(name, "more-than"))] }).units[0]!.results[0]?.proposed?.number;
const doubtOf = (quote: string, condition: RuleResultCondition) => open({ [quote]: [rule(quote, condition)] }).units[0]!.results[0]!.doubtful ?? [];

describe("the number that Assist proposes", () => {
  it.each(["Refer over 1.5m dogs", "Refer over 10,000k dogs", "Refer over £1.5 million", "Refer over 10 thousand dogs", "Refer over 10 000 dogs", "Refer over -5 dogs", "Refer over 20kg", "Refer over 5bn", "Refer over 1.5.2 dogs"])("is not a part of the number in: %s", (quote) => {
    expect(proposedFor(quote)).toBeUndefined();
  });

  it.each([["Refer over 20 dogs", "20"], ["Refer over £1,500.50", "1500.5"], ["Refer over 25%", "25"], ["Refer over 20.", "20"], ["Refer over 20, always", "20"], ["Refer over 20 kennels", "20"]])("is the full number in: %s", (quote, number) => {
    expect(proposedFor(quote, quote.includes("£") ? "Fee" : quote.includes("%") ? "Load" : "Dogs")).toBe(number);
  });
});

describe("a number that the words of the rule do not have", () => {
  it("is a question with the two numbers, and an accept or a leave out answers it", () => {
    const review = open({ "Refer over 20 dogs": [rule("Refer over 20 dogs", test("Dogs", "more-than", "200"))] });
    const [item] = review.now().items;
    expect(item).toMatchObject({ state: "decision", open: ["number"], proposed: [], doubtful: [{ question: "Dogs", test: "more-than", number: "200", inText: ["20"] }], can: { accept: true } });
    expect(review.now().accepted.rules).toEqual([]);
    expect(decisionGroups(review.now(), () => []).singles).toEqual([{ itemId: item!.id, why: ["number"] }]);
    review.act({ do: "accept", ids: [item!.id] });
    expect(review.now().items[0]).toMatchObject({ state: "built", open: [] });
  });

  it("also asks when another text gives the same rule with its number, because the rule of the first text is then lost", () => {
    const { now } = open({ "Refer over 20 dogs": [rule("Refer over 20 dogs", test("Dogs", "more-than", "200"))], "Refer over 200 dogs": [rule("Refer over 200 dogs", test("Dogs", "more-than", "200"))] });
    expect(now().items).toHaveLength(1);
    expect(now().items[0]!.open).toEqual(["number"]);
  });

  it("does not go under a wider rule before the person accepts it", () => {
    const wide = rule("Refer over 20 dogs", test("Dogs", "more-than", "20"), { authorityLevel: 9 });
    const narrow = given("Refer over 30 dogs with an alarm", { anyOf: [[test("Dogs", "more-than", "20"), test("AlarmYN", "is", "Yes")]], reason: "Too many", authorityLevel: 9 });
    const review = open({ "Refer over 20 dogs": [wide], "Refer over 30 dogs with an alarm": [narrow] });
    expect(review.now().items).toHaveLength(2);
    review.act({ do: "accept", ids: [review.now().items[1]!.id] });
    expect(review.now().items[1]!.open).toEqual([]);
  });

  it("names each wrong number of a rule", () => {
    const both = given("Refer over 20 dogs or a load over 5%", { anyOf: [[test("Dogs", "more-than", "200")], [test("Load", "more-than", "50")]], reason: "Too many", authorityLevel: null });
    expect(open({ "Refer over 20 dogs or a load over 5%": [both] }).units[0]!.results[0]!.doubtful).toMatchObject([{ number: "200", inText: ["20", "5%"] }, { number: "50" }]);
  });

  it.each([
    ["Refer over 50 dogs", test("Dogs", "at-least", "51")],
    ["Refer 50 or more dogs", test("Dogs", "more-than", "49")],
    ["Refer under 50 dogs", test("Dogs", "at-most", "49")],
    ["Refer up to 50 dogs", test("Dogs", "less-than", "51")],
    ["Refer a load over £1.5m", test("Fee", "more-than", "1500000")],
    ["Refer a fee over £10,000", test("Fee", "more-than", "10000")],
    ["Refer a fee over 10 000", test("Fee", "more-than", "10000")],
    ["Refer a fee over 10k", test("Fee", "more-than", "10000")],
    ["Refer a fee over 2 thousand", test("Fee", "more-than", "2000")],
    ["Refer a load over 25%", test("Load", "more-than", "25")],
    ["Refer more than two claims in 3 years", test("Dogs", "more-than", "2")],
    ["Refer over twenty-five dogs in 3 years", test("Dogs", "more-than", "25")],
    ["Refer over two hundred dogs in 3 years", test("Dogs", "more-than", "200")],
    ["Refer any dog in the last 5 years", test("Dogs", "more-than", "0")],
    ["Refer any dog in the last 5 years", test("Dogs", "at-least", "1")],
    ["Refer over ten dogs", test("Dogs", "more-than", "10")],
    ["Refer over 31-90 dogs", test("Dogs", "at-most", "90")],
    ["Refer the East in 3 cases", test("Region", "is", "East")],
  ] as const)("is not there for: %s", (quote, condition) => {
    expect(doubtOf(quote, condition)).toEqual([]);
  });

  it.each([
    ["the step in the wrong direction", "Refer over 50 dogs", test("Dogs", "more-than", "51")],
    ["a step on an amount", "Refer a fee over £50", test("Fee", "at-least", "51")],
    ["a part of an amount", "Refer a fee over £1.5m", test("Fee", "more-than", "1.5")],
    ["a count with a wrong digit", "Refer over 25 dogs in 3 years", test("Dogs", "more-than", "52")],
    ["a number that a list of rows tests", "Refer exactly 5 dogs", test("Dogs", "is", "6")],
  ] as const)("is there for %s", (_name, quote, condition) => {
    expect(doubtOf(quote, condition)).toHaveLength(1);
  });

  it.each([
    ["words, with ten times the number", "Decline over twenty dogs", "more-than", "200", ["twenty"]],
    ["words, with a digit too few", "Decline twenty or more dogs", "at-least", "2", ["twenty"]],
    ["one word", "Decline three claims", "is", "30", ["three"]],
    ["a space after two digits", "Refer over 10 000 dogs", "more-than", "10", ["10 000"]],
    ["a space after one digit", "Refer over 5 000", "more-than", "5", ["5 000"]],
  ] as const)("is there for a number in %s", (_name, quote, name, number, inText) => {
    expect(doubtOf(quote, test("Dogs", name, number))).toEqual([{ question: "Dogs", test: name, number, inText, edge: null }]);
    const { now } = open({ [quote]: [rule(quote, test("Dogs", name, number))] });
    expect(now()).toMatchObject({ items: [{ state: "decision", open: ["number"] }], accepted: { rules: [] } });
  });

  it.each([
    ["Decline over twenty dogs", test("Dogs", "at-least", "21")],
    ["Decline a dozen dogs in two years", test("Dogs", "at-least", "12")],
    ["Decline a hundred dogs in two years", test("Dogs", "at-least", "100")],
    ["Decline two claims in three years", test("Dogs", "at-least", "2")],
    ["Decline any claim in three years", test("Dogs", "more-than", "0")],
    ["Decline many dogs", test("Dogs", "more-than", "7")],
  ] as const)("is not there for the words of: %s", (quote, condition) => {
    expect(doubtOf(quote, condition)).toEqual([]);
  });

  it("reads “5m” for an amount of money as 5 million only", () => {
    for (const quote of ["Refer a fee over 5m", "Refer a fee over £5 m"]) {
      expect(doubtOf(quote, test("Fee", "more-than", "5000000"))).toEqual([]);
      expect(doubtOf(quote, test("Fee", "more-than", "5"))).toHaveLength(1);
    }
    expect(doubtOf("Refer a wall over 5m", test("Dogs", "more-than", "5"))).toEqual([]);
    expect(proposedFor("Refer over £5 m", "Fee")).toBeUndefined();
  });

  it.each([
    ["Refer over 20 dogs", "more-than", "19", "over 20"],
    ["Refer over 20 dogs", "at-least", "20", "over 20"],
    ["Refer more than twenty dogs", "at-least", "20", "more than twenty"],
    ["Refer 20 or more dogs", "more-than", "20", "20 or more"],
    ["Refer at least 20 dogs", "at-least", "21", "at least 20"],
    ["Refer under 20 dogs", "at-most", "20", "under 20"],
    ["Refer up to 20 dogs", "less-than", "20", "up to 20"],
  ] as const)("is there when the limit is wrong by one: %s, %s %s", (quote, name, number, edge) => {
    expect(doubtOf(quote, test("Dogs", name, number))).toMatchObject([{ number, edge }]);
  });

  it.each([
    ["Accept no more than 20 dogs", "more-than", "20"],
    ["Accept no more than 20 dogs", "at-least", "21"],
    ["The site must have at least 20 dogs", "less-than", "20"],
    ["Refer 20 dogs", "at-least", "20"],
    ["Refer 20 dogs", "more-than", "20"],
    ["Refer 20 dogs or over 5 cats", "at-least", "20"],
    ["Refer over 20 dogs, or 20 cats", "at-least", "20"],
  ] as const)("is not there when the limit agrees, or when the words do not say it: %s, %s %s", (quote, name, number) => {
    expect(doubtOf(quote, test("Dogs", name, number))).toEqual([]);
  });

  it.each([
    ["Decline over 20 dogs", "Dogs", "at-most", "20", "over 20"],
    ["Refer under 20 dogs", "Dogs", "at-least", "20", "under 20"],
    ["Decline a load over 20%", "Load", "less-than", "20", "over 20%"],
  ] as const)("is there when the test is on the wrong side of the limit: %s, %s %s %s", (quote, name, side, number, edge) => {
    expect(doubtOf(quote, test(name, side, number))).toMatchObject([{ number, edge, isOtherSide: true }]);
  });

  it.each([
    ["Decline over 20 dogs", "more-than"],
    ["Decline unless over 20 dogs", "at-most"],
    ["Over 20 dogs is acceptable", "at-most"],
    ["Refer if not over 20 dogs", "at-most"],
  ] as const)("is not there when the words can mean the other side: %s, %s", (quote, side) => {
    expect(doubtOf(quote, test("Dogs", side, "20"))).toEqual([]);
  });

  it("does not compare the limit of an amount of money, where the difference is a penny", () => {
    expect(doubtOf("Refer a fee over £500", test("Fee", "at-least", "500"))).toEqual([]);
  });

  it("does not compare the code of the row or the level", () => {
    const TABLE = "## 1. Rules\n\n| Ref | Rule | Level |\n| --- | --- | --- |\n| R5 | Dogs over ten | 9 |\n";
    const quote = "| R5 | Dogs over ten | 9 |";
    const units = matchedUnits(runMatch(specSections(TABLE), { "| R5 ": [rule(quote, test("Dogs", "more-than", "10"), { authorityLevel: 9 })] }, set), set);
    expect(units[0]!.results[0]!.doubtful).toBeUndefined();
  });
});
