import { describe, expect, it } from "vitest";
import { given } from "../../../../test/rule-match";
import { listSpec, reviewSet, runMatch } from "../../../../test/rules-review";
import { test } from "../../../../test/rule-result";
import { specSections } from "../spec-sections";
import { decisionGroups } from "./decision-groups";
import { specEndorsements } from "./endorsement-record";
import type { GivenResult } from "./match-reply";
import { matchedUnits } from "./match";
import type { RuleResultCondition } from "./result";
import { buildReview } from "./review";
import { NO_CHOICES, decide } from "./review-choice";

// A limit for two answers together, which no rule can test (slice 18). Synthetic values only.

const set = reviewSet();
const TOGETHER = "Refer a kennel with a fee and dogs of more than 40 together";
const total = (question: string, number = "40", name: RuleResultCondition["test"] = "more-than"): RuleResultCondition => ({ question, measure: "total", test: name, answers: [number] });
const LOST = { untested: "The two must be added.", untestedKinds: ["missing-fact" as const] };

function open(quote: string, more: Partial<GivenResult>) {
  const sections = specSections(listSpec(quote));
  const units = matchedUnits(runMatch(sections, { [`- ${quote}`]: [given(quote, { reason: "Too much", ...more })] }, set), set);
  let choices = NO_CHOICES;
  const now = () => buildReview({ units, set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (text) => text }, choices);
  return { now, item: () => now().items[0]!, accept: () => (choices = decide(choices, now(), { do: "accept", ids: [now().items[0]!.id] })) };
}

describe("a limit for two answers together", () => {
  it.each<[string, RuleResultCondition[][]]>([
    ["the totals of two columns", [[total("Claims_Value")], [total("Claims_Built")]]],
    ["the totals, each with the same other condition", [[test("VetYN", "is", "Yes"), total("Claims_Value")], [test("VetYN", "is", "Yes"), total("Claims_Built")]]],
    ["two questions of the policy", [[test("Fee", "more-than", "40")], [test("Dogs", "more-than", "40")]]],
    ["two columns of one row", [[test("Kennels_Value", "more-than", "40")], [test("Kennels_Built", "more-than", "40")]]],
  ])("is a question of its own when the rule tests each one alone: %s", (_name, anyOf) => {
    const { item, now, accept } = open(TOGETHER, { anyOf, ...LOST });
    expect(item()).toMatchObject({ state: "decision", open: ["untested"], question: "sum", sum: { isClear: true, isBelow: false }, can: { accept: true, question: true } });
    expect(decisionGroups(now(), () => [])).toMatchObject({ groups: [], singles: [{ why: ["untested"] }] });
    expect(now().accepted.rules).toEqual([]);
    accept();
    expect(item().state).toBe("built");
  });

  it.each(["together", "combined", "added up"].flatMap((word) => [["and", word], ["or", word]]))("is found in the text when the model says nothing about it: %s, %s", (join, word) => {
    const quote = `Refer a fee ${join} dogs of more than 40 ${word}`;
    const { item } = open(quote, { anyOf: [[test("Fee", "more-than", "40")], [test("Dogs", "more-than", "40")]] });
    expect(item()).toMatchObject({ question: "sum", sum: { isClear: true }, state: "decision" });
    expect(item().can.question).toBe(true);
  });

  it.each<[string, string, Partial<GivenResult>]>([
    ["the text has a limit for each one", "Refer a fee or dogs of more than 40", { anyOf: [[test("Fee", "more-than", "40")], [test("Dogs", "more-than", "40")]] }],
    ["the limits are not the same", TOGETHER, { anyOf: [[test("Fee", "more-than", "40")], [test("Dogs", "more-than", "30")]] }],
    ["the rule tests one total", TOGETHER, { anyOf: [[total("Claims_Value")]] }],
    ["the answers are no numbers", "Refer a vet and a fence together", { anyOf: [[test("VetYN", "is", "Yes")], [test("FenceYN", "is", "Yes")]] }],
  ])("is no question when %s", (_name, quote, more) => {
    expect(open(quote, more).item().question).toBeNull();
  });

  const FEE = test("Fee", "more-than", "40");
  const DOGS = test("Dogs", "more-than", "40");
  const EACH = [[FEE], [DOGS]];

  it.each<[string, RuleResultCondition[][]]>([
    ["A fee and dogs of more than 40 in total", EACH],
    ["A fee and dogs of more than 40 between them", EACH],
    ["Fee plus dogs over 40", EACH],
    ["Fee + dogs over 40", EACH],
    ["A fee and dogs over 40 overall", EACH],
    ["A fee and dogs of more than 40", EACH],
    ["A fee and dogs of more than 40", [[FEE, DOGS]]],
    ["A fee and dogs of 41 or more", [[test("Fee", "at-least", "41")], [test("Dogs", "at-least", "41")]]],
    ["An owner or a partner with a fee and dogs of more than 40", EACH],
    ["Each kennel with a fee and dogs of more than 40", EACH],
    ["Each of the owners with a fee and dogs of more than 40", EACH],
    ["A fee and dogs of more than 40 in each year", EACH],
    ["A fee and/or dogs of more than 40", EACH],
    ["A fee and dogs of more than 40, where 40 is still good", EACH],
    ["A fee and dogs of more than forty", EACH],
    ["Income and animals of more than 40", EACH],
    ["Fee or dogs over 40 in total", EACH],
    ["Fee or dogs over 40 between them", EACH],
    ["Fee or dogs over 40 altogether", EACH],
    ["Fee or dogs over 40 overall", EACH],
    ["Fee or dogs totalling over 40", EACH],
    ["Total of fee or dogs over 40", EACH],
    ["Joint fee or dogs over 40", EACH],
    ["Fee or dogs over 40, and a second kennel", EACH],
    ["Fee or dogs of more than 40, together with no vet", EACH],
    ["Any of these over 40: fee and dogs in total", EACH],
    ["Fee and dogs over 40 for both", EACH],
    ["Fee and dogs of more than 40 across both", EACH],
    ["Fee and dogs across both over 40", EACH],
    ["Fee and dogs over 40 if the owner lives alone", EACH],
    ["Fee and dogs over 40, kept separately", EACH],
    ["Fee and dogs over 40 in each of 2 rooms", EACH],
    ["Income and animals over 40 (40 is the limit)", EACH],
    ["Fee and dogs over 40 (40 is the limit)", EACH],
    ["Fee over 40 and dogs, 40 is the limit", EACH],
    ["Over 40 in income and over 40 in animals", EACH],
  ])("asks if one limit is for each answer or for their total: %s", (quote, anyOf) => {
    const { item, now, accept } = open(quote, { anyOf, kind: "decline", authorityLevel: null });
    expect(item()).toMatchObject({ state: "decision", open: ["untested"], question: "sum", sum: { isClear: false }, can: { accept: true, question: true } });
    expect(now().accepted.rules).toEqual([]);
    accept();
    expect(item().state).toBe("built");
  });

  it.each<[string, RuleResultCondition[][]]>([
    ["A fee or dogs of more than 40", EACH],
    ["Either the fee or the dogs over 40", EACH],
    ["A fee and dogs each over 40", EACH],
    ["A fee and dogs of more than 40 each", EACH],
    ["A fee and dogs that are both over 40", [[FEE, DOGS]]],
    ["Any of these over 40: fee, dogs", EACH],
    ["A fee over 40 and dogs over 40", [[FEE, DOGS]]],
    ["Refer over 40 for the fee and over 40 for the dogs", EACH],
    ["A fee of 41 or more, or dogs of 41 or more", [[test("Fee", "at-least", "41")], [test("Dogs", "at-least", "41")]]],
    ["Refer to an underwriter when either the fee or the dogs exceed 40", EACH],
    ["A fee and dogs", [[test("Fee", "more-than", "0")], [test("Dogs", "more-than", "0")]]],
    ["A fee over 40 and dogs over 30", [[FEE], [test("Dogs", "more-than", "30")]]],
  ])("does not ask when the text gives each answer its own limit: %s", (quote, anyOf) => {
    expect(open(quote, { anyOf }).item()).toMatchObject({ question: null, sum: null });
  });

  it.each([["the same reason", "High", 1], ["two reasons", "Many dogs", 2]])("asks also when the model gives two results for one text, with %s", (_name, reason, count) => {
    const quote = "A fee and dogs of more than 40";
    const sections = specSections(listSpec(quote));
    const one = (condition: RuleResultCondition, reason: string) => given(quote, { anyOf: [[condition]], reason });
    const units = matchedUnits(runMatch(sections, { [`- ${quote}`]: [one(FEE, "High"), one(DOGS, reason), one(test("VetYN", "is", "No"), "No vet")] }, set), set);
    const { items } = buildReview({ units, set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (text) => text }, NO_CHOICES);
    expect(items.filter(({ question, sum }) => question === "sum" && sum?.isClear === false)).toHaveLength(count);
    expect(items.at(-1)).toMatchObject({ question: null, sum: null, state: "built" });
  });

  it("says that the limit is a lowest one, because the rule then applies to too many cases", () => {
    expect(open("A fee and dogs of less than 40", { anyOf: [[test("Fee", "less-than", "40")], [test("Dogs", "less-than", "40")]] }).item().sum).toEqual({ isClear: false, isBelow: true });
  });

  it.each<[string, Partial<GivenResult>]>([
    ["exception", { untested: "Unless agreed.", untestedKinds: ["exception"] }],
    ["no-action", { untested: "No action.", untestedKinds: ["doubt"] }],
    ["other", { kind: "decline", untested: "A doubt.", untestedKinds: ["doubt"] }],
  ])("stays beside another question, and no choice for a group answers it: %s", (question, more) => {
    const { item, now } = open("A fee and dogs of more than 40", { anyOf: EACH, authorityLevel: null, ...more });
    expect(item()).toMatchObject({ question, sum: { isClear: false }, can: { question: true } });
    const { groups, singles } = decisionGroups(now(), () => []);
    expect(groups.filter(({ kind }) => kind === question)).toEqual([]);
    expect(singles[0]!.why).toContain("untested");
  });

  it("stays when the text is inside a wider rule", () => {
    const [wide, narrow] = ["A fee or dogs of more than 30", "A fee and dogs of more than 40 together"];
    const sections = specSections(listSpec(wide, narrow));
    const over = (number: string) => [[test("Fee", "more-than", number)], [test("Dogs", "more-than", number)]];
    const units = matchedUnits(runMatch(sections, { [`- ${wide}`]: [given(wide, { anyOf: over("30"), kind: "decline", authorityLevel: null })], [`- ${narrow}`]: [given(narrow, { anyOf: over("40"), kind: "decline", authorityLevel: null })] }, set), set);
    const { items } = buildReview({ units, set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (text) => text }, NO_CHOICES);
    expect(items.some(({ question, sum }) => question === "sum" && sum?.isClear)).toBe(true);
  });
});
