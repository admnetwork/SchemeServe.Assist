import { describe, expect, it } from "vitest";
import { given, replyFor } from "../../../../test/rule-match";
import { listSpec, reviewSet } from "../../../../test/rules-review";
import { test } from "../../../../test/rule-result";
import { specSections } from "../spec-sections";
import { decisionGroups } from "./decision-groups";
import { specEndorsements } from "./endorsement-record";
import { MAX_LAST_UNITS, matchedUnits, matchInput, openGroups, recordMatch, startMatch, type RuleMatch } from "./match";
import { parseRulesReply, rulesReplySchema, type GivenResult } from "./match-reply";
import { buildReview } from "./review";
import { NO_CHOICES, decide } from "./review-choice";

// A condition on a number that comes back with no number (slice 18). Synthetic values only.

const set = reviewSet();
const numberOf = (condition: object) => {
  const read = parseRulesReply({ units: [{ unitId: "u", results: [{ ...given("Refer over 20"), anyOf: [[condition]] }] }] });
  return read.ok ? read.reply.units[0]!.results![0] : undefined;
};
const over = (name: string, quote: string, ...answers: string[]) => given(quote, { anyOf: [[test(name, "more-than", ...answers)]], reason: quote, authorityLevel: null });

describe("the number of a condition", () => {
  const base = { question: "Dogs", measure: "answer", test: "more-than" };

  it("has a field of its own, and code reads it as the answer", () => {
    expect(numberOf({ ...base, number: 20 })?.anyOf).toEqual([[test("Dogs", "more-than", "20")]]);
    expect(numberOf({ ...base, number: 2.5 })?.anyOf).toEqual([[test("Dogs", "more-than", "2.5")]]);
  });

  it("is read from a saved reply, and from the reply that the Worker read", () => {
    expect(numberOf({ ...base, answers: ["20"] })?.anyOf).toEqual([[test("Dogs", "more-than", "20")]]);
    expect(numberOf({ ...base, answers: [] })?.anyOf).toEqual([[test("Dogs", "more-than")]]);
  });

  it.each([["a text", { number: "20" }], ["null", { number: null }], ["two forms", { number: 20, answers: ["20"] }], ["no form", {}]])("refuses %s", (_name, change) => {
    expect(numberOf({ ...base, ...change })).toBeNull();
  });

  it("is the only form that the schema has for a limit", () => {
    const text = JSON.stringify(rulesReplySchema(["u"]));
    const [withNumber, withAnswers] = (JSON.parse(text) as { properties: { units: { items: { properties: { results: { items: { properties: { anyOf: { items: { items: { anyOf: Record<string, Record<string, unknown>>[] } } } } } } } } } } }).properties.units.items.properties.results.items.properties.anyOf.items.items.anyOf as unknown as { required: string[]; properties: { test: { enum: string[] } } }[];
    expect(withNumber!.required).toEqual(["question", "measure", "test", "number"]);
    expect(withNumber!.properties.test.enum).toContain("more-than");
    expect(withAnswers!.required).toEqual(["question", "measure", "test", "answers"]);
    expect(withAnswers!.properties.test.enum).toEqual(["is", "is-not"]);
  });
});

// A run where the model gives the same results for each call.
const TEXTS = ["Refer over 20 dogs", "Refer over 30 dogs or a load over 40", ...Array.from({ length: 6 }, (_, index) => `Refer over ${50 + index} dogs`)];
const NO_NUMBER = Object.fromEntries(TEXTS.map((text) => [`- ${text}`, [over("Dogs", text)]]));
const sections = specSections(listSpec(...TEXTS));
function calls(replies: readonly Record<string, GivenResult[]>[], from = startMatch(sections)) {
  let match: RuleMatch = from;
  const inputs = [];
  for (let input = matchInput(match, "group-1", set); input !== null; input = matchInput(match, "group-1", set)) {
    match = recordMatch(match, "group-1", { reply: replyFor(input.units, replies[inputs.length] ?? replies.at(-1)) }, set);
    inputs.push(input);
  }
  return { match, inputs };
}
const good = Object.fromEntries(TEXTS.map((text, index) => [`- ${text}`, [over("Dogs", text, String(index + 1))]]));

describe("a condition with no number", () => {
  it("goes back with the test, the question, and the numbers of the text", () => {
    const { inputs } = calls([NO_NUMBER, good]);
    expect(inputs).toHaveLength(2);
    expect(inputs[1]!.units[0]!.earlier!.wrong[0]!.faults).toEqual(['The condition on Dogs has the test "more-than" and no plain number. The words of the quote have: 20.']);
    expect(inputs[1]!.units[1]!.earlier!.wrong[0]!.faults[0]).toMatch(/have: 30, 40\.$/);
  });

  it("says that a number can be in words when the text has no digits", () => {
    const text = "Refer over ten dogs";
    const { inputs } = calls([{ "- Refer": [over("Dogs", text)] }], startMatch(specSections(listSpec(text))));
    expect(inputs[1]!.units[0]!.earlier!.wrong[0]!.faults[0]).toMatch(/no digits.*in words.*Give it as a number\.$/);
  });

  it("goes one more time in small calls when the second call has the same fault", () => {
    const { match, inputs } = calls([NO_NUMBER, NO_NUMBER, good]);
    expect(inputs.map(({ units }) => units.length)).toEqual([8, 8, MAX_LAST_UNITS, 8 - MAX_LAST_UNITS]);
    expect(matchedUnits(match, set).every(({ state }) => state === "done")).toBe(true);
    expect(openGroups(match, set)).toEqual([]);
  });

  it("ends after the small calls, and only the units with the same fault are in them", () => {
    expect(calls([NO_NUMBER]).inputs).toHaveLength(4);
    const two = { ...good, [`- ${TEXTS[0]}`]: NO_NUMBER[`- ${TEXTS[0]}`]! };
    expect(calls([NO_NUMBER, two]).inputs.map(({ units }) => units.length)).toEqual([8, 8, 1]);
    // Another fault is not the same one.
    const other = { ...good, [`- ${TEXTS[0]}`]: [over("Cats", TEXTS[0]!, "20")] };
    expect(calls([NO_NUMBER, other]).inputs).toHaveLength(2);
  });

  it("goes on with the small calls after a failed one", () => {
    let { match } = { match: startMatch(sections) };
    for (let n = 0; n < 2; n += 1) match = recordMatch(match, "group-1", { reply: replyFor(matchInput(match, "group-1", set)!.units, NO_NUMBER) }, set);
    match = recordMatch(match, "group-1", { failure: { kind: "call-failed", message: "x" } }, set);
    expect(openGroups(match, set)).toEqual(["group-1"]);
    expect(matchInput(match, "group-1", set)!.units).toHaveLength(MAX_LAST_UNITS);
  });
});

describe("the number that Assist proposes", () => {
  const TABLE = "## 1. Rules\n\n| Ref | Rule | Level | Reason |\n| --- | --- | --- | --- |\n| R5 | Dogs over 1,200 | 10 | Too many |\n| R6 | Dogs over 30 or 40 | 10 | Too many |\n| R7 | Dogs over ten | 10 | Too many |\n";
  const row = (ref: string, quote: string) => ({ [`| ${ref} `]: [{ ...over("Dogs", quote), authorityLevel: 10 }] });
  const replies = { ...row("R5", "| R5 | Dogs over 1,200 | 10 | Too many |"), ...row("R6", "Dogs over 30 or 40"), ...row("R7", "Dogs over ten") };
  const spec = specSections(TABLE);
  const { match } = calls([replies], startMatch(spec));
  const units = matchedUnits(match, set);
  const review = (choices = NO_CHOICES) => buildReview({ units, set, endorsements: specEndorsements(spec), sections: spec, pictures: [], toPlain: (text) => text }, choices);
  const item = (ref: string, from = review()) => from.items.find(({ sources }) => sources[0]!.unit.cells[0] === ref)!;

  it("is the one number of the quoted text, and never the code of the row or the level", () => {
    expect(units.map(({ results }) => results.map(({ proposed }) => proposed))).toEqual([[{ question: "Dogs", test: "more-than", number: "1200" }], [], []]);
    expect(units.map(({ state }) => state)).toEqual(["done", "not-built", "not-built"]);
  });

  it("is a decision of the person, and Assist never builds it alone", () => {
    expect(item("R5")).toMatchObject({ kind: "rule", state: "decision", open: ["number"], proposed: [{ question: "Dogs", number: "1200" }], can: { accept: true } });
    expect(review().accepted.rules).toEqual([]);
    const accepted = review(decide(NO_CHOICES, review(), { do: "accept", ids: [item("R5").id] }));
    expect(item("R5", accepted)).toMatchObject({ state: "built", open: [] });
    expect(accepted.accepted.rules).toHaveLength(1);
    expect(item("R6")).toMatchObject({ kind: "fault" });
  });

  it("is a question of its own, and not a member of a group", () => {
    const { groups, singles } = decisionGroups(review(), () => []);
    expect(groups.flatMap(({ members }) => members)).toEqual([]);
    expect(singles).toContainEqual({ itemId: item("R5").id, why: ["number"] });
  });

  it("waits for the last call", () => {
    let first = startMatch(spec);
    first = recordMatch(first, "group-1", { reply: replyFor(matchInput(first, "group-1", set)!.units, replies) }, set);
    expect(matchedUnits(first, set).flatMap(({ results }) => results)).toEqual([]);
  });

  it("needs no question when another text gives the same number", () => {
    const text = specSections(listSpec("Refer over 20 dogs", "Refer when dogs are over 20"));
    const run = calls([{ "- Refer over": [over("Dogs", "Refer over 20 dogs")], "- Refer when": [over("Dogs", "Refer when dogs are over 20", "20")] }], startMatch(text));
    const all = buildReview({ units: matchedUnits(run.match, set), set, endorsements: specEndorsements(text), sections: text, pictures: [], toPlain: (words) => words }, NO_CHOICES);
    expect(all.items).toHaveLength(1);
    expect(all.items[0]!.open).not.toContain("number");
  });
});
