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
    expect(item()).toMatchObject({ state: "decision", open: ["untested"], question: "sum", can: { accept: true, question: true } });
    expect(decisionGroups(now(), () => [])).toMatchObject({ groups: [], singles: [{ why: ["untested"] }] });
    expect(now().accepted.rules).toEqual([]);
    accept();
    expect(item().state).toBe("built");
  });

  it.each(["together", "combined", "added up"])("is found in the text when the model says nothing about it: %s", (word) => {
    const quote = `Refer a fee and dogs of more than 40 ${word}`;
    const { item } = open(quote, { anyOf: [[test("Fee", "more-than", "40")], [test("Dogs", "more-than", "40")]] });
    expect(item()).toMatchObject({ question: "sum", state: "decision" });
    expect(item().can.question).toBe(true);
  });

  it.each<[string, string, Partial<GivenResult>]>([
    ["the text has a limit for each one", "Refer a fee or dogs of more than 40", { anyOf: [[test("Fee", "more-than", "40")], [test("Dogs", "more-than", "40")]] }],
    ["the text joins two facts", "Refer a fee or dogs of more than 40, together with no vet", { anyOf: [[test("VetYN", "is", "No"), test("Fee", "more-than", "40")], [test("VetYN", "is", "No"), test("Dogs", "more-than", "40")]] }],
    ["the limits are not the same", TOGETHER, { anyOf: [[test("Fee", "more-than", "40")], [test("Dogs", "more-than", "30")]] }],
    ["the rule tests one total", TOGETHER, { anyOf: [[total("Claims_Value")]] }],
    ["the answers are no numbers", "Refer a vet and a fence together", { anyOf: [[test("VetYN", "is", "Yes")], [test("FenceYN", "is", "Yes")]] }],
  ])("is no question when %s", (_name, quote, more) => {
    expect(open(quote, more).item().question).toBeNull();
  });
});
