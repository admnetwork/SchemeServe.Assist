import { describe, expect, it } from "vitest";
import { given, replyFor } from "../../../../test/rule-match";
import { adds, listSpec, refer, reviewSet, runMatch, type Replies } from "../../../../test/rules-review";
import { test } from "../../../../test/rule-result";
import { wordsText } from "../../rules/words";
import { specSections } from "../spec-sections";
import { decisionGroups } from "./decision-groups";
import { specEndorsements } from "./endorsement-record";
import type { GivenResult } from "./match-reply";
import { matchedUnits, matchInput, recordMatch, startMatch } from "./match";
import { bundleRules } from "./record";
import { RULE_FAULT } from "./result";
import { buildReview } from "./review";
import { NO_CHOICES, decide, type ReviewAction } from "./review-choice";

// An endorsement that the text gives for every policy, so its rule has no condition (slice 18). Synthetic values only.

const set = reviewSet();
const ROWS = "\n## 2. Endorsements\n\n| Ref | Title | Full wording |\n| --- | --- | --- |\n| E1 | Alarm | An alarm is set each night. |\n| E2 | Dogs | A vet sees each dog. |\n";
const EVERY = "Each kennel gets E1";

function open(texts: string[], replies: Replies) {
  const sections = specSections(listSpec(...texts) + ROWS);
  const units = matchedUnits(runMatch(sections, replies, set), set);
  let choices = NO_CHOICES;
  const now = () => buildReview({ units, set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (text) => text }, choices);
  const item = (words: string) => now().items.find(({ kind, sources }) => kind !== "endorsement" && sources[0]!.unit.text.includes(words))!;
  return { now, item, units, act: (action: ReviewAction) => (choices = decide(choices, now(), action)) };
}
const every = (more: Partial<GivenResult> = {}) => ({ [`- ${EVERY}`]: [adds(EVERY, "E1", { anyOf: [[]], ...more })] });

describe("an endorsement for every policy", () => {
  it.each([
    ["one entry with no condition", {}],
    ["no entry, and only a remark", { anyOf: [], untested: "It goes on each policy.", untestedKinds: ["remark" as const] }],
  ])("is a rule that the person must accept: %s", (_name, more) => {
    const { item, now, act } = open([EVERY], every(more));
    expect(item(EVERY).words.map((one) => one && wordsText(one))).toEqual(["Adds endorsement E1 to every case"]);
    expect(item(EVERY)).toMatchObject({ kind: "rule", state: "decision", open: ["untested"], question: "always", can: { accept: true, question: false } });
    expect(decisionGroups(now(), () => []).singles).toEqual([{ itemId: item(EVERY).id, why: ["untested"] }]);
    expect(now().accepted.rules).toEqual([]);
    act({ do: "accept", ids: [item(EVERY).id] });
    expect(item(EVERY)).toMatchObject({ state: "built", open: [] });
    const rules = bundleRules(now().accepted.rules, { set, authorityLevel: 1 }).map(({ rule }) => [rule.conditions.map(({ conditionTypeName, testValue }) => `${conditionTypeName} ${testValue}`), rule.actions.map(({ actionTypeName, parameters }) => `${actionTypeName} ${parameters[0]!.value}`)]);
    // The first rule takes the endorsement off, so a new quote does not add it two times.
    expect(rules).toEqual([[["Always Run true"], ["Remove Endorsement E1"]], [["Always Run true"], ["Include Endorsement E1"]]]);
  });

  it("asks the model again when it gives no entry and no reason, because a condition is possibly lost", () => {
    const { units } = open([EVERY], every({ anyOf: [] }));
    expect(units[0]!.wrong[0]!.faults.map(({ text }) => text)).toEqual([RULE_FAULT.everyCase]);
    expect(RULE_FAULT.everyCase).toContain("[[]]");
  });

  it("still needs a fact when the text has one that no question gives", () => {
    const { item } = open([EVERY], every({ anyOf: [], untested: "No question gives the size.", untestedKinds: ["missing-fact"] }));
    expect(item(EVERY)).toMatchObject({ question: "missing-question", can: { accept: false, question: true } });
  });

  it("is a rule for every case with its exception as the question, when the text gives one", () => {
    const text = "Each kennel gets E1, unless the council signed the form";
    const exception = "No question asks if the council signed the form.";
    const { item, now, act } = open([text], { [`- ${text}`]: [adds(text, "E1", { anyOf: [[]], untested: exception, untestedKinds: ["exception"] })] });
    expect(item(text).words.map((one) => one && wordsText(one))).toEqual(["Adds endorsement E1 to every case"]);
    expect(item(text)).toMatchObject({ kind: "rule", state: "decision", open: ["untested"], question: "exception", can: { accept: true, question: true } });
    expect(item(text).sources[0]!.untested).toBe(exception);
    expect(decisionGroups(now(), () => []).groups).toMatchObject([{ kind: "exception", choices: ["build-all", "leave-out-all"], members: [{ untested: [{ text: exception }] }] }]);
    act({ do: "accept", ids: [item(text).id] });
    expect(bundleRules(now().accepted.rules, { set, authorityLevel: 1 }).map(({ rule }) => [rule.conditions[0]!.conditionTypeName, rule.actions[0]!.actionTypeName])).toEqual([["Always Run", "Remove Endorsement"], ["Always Run", "Include Endorsement"]]);
  });

  it("asks for a correction when a question of the build can test the exception, and asks the person when the model gives the same again", () => {
    const text = "Each kennel gets E1, unless it has an alarm";
    const reply = adds(text, "E1", { anyOf: [[]], untested: "The kennel has an alarm.", untestedKinds: ["exception"] });
    const first = startMatch(specSections(listSpec(text) + ROWS));
    const input = matchInput(first, first.groups[0]!.id, set)!;
    const once = recordMatch(first, first.groups[0]!.id, { reply: replyFor(input.units, { [`- ${text}`]: [reply] }) }, set);
    expect(matchInput(once, first.groups[0]!.id, set)!.units[0]!.earlier!.wrong[0]!.faults).toEqual([RULE_FAULT.canTest("AlarmYN")]);
    expect(matchedUnits(once, set)[0]).toMatchObject({ state: "waiting", results: [] });
    const { item, now, units, act } = open([text], { [`- ${text}`]: [reply] });
    expect(units[0]).toMatchObject({ state: "done", wrong: [] });
    expect(item(text)).toMatchObject({ kind: "rule", state: "decision", open: ["untested"], question: "exception", can: { accept: true, question: true } });
    expect(now().accepted.rules).toEqual([]);
    act({ do: "accept", ids: [item(text).id] });
    expect(now().accepted.rules).toHaveLength(1);
  });

  it.each([
    ["only a decision adds it", ["underwriter-decision"]],
    ["another fact is missing too", ["exception", "missing-fact"]],
    ["the model has a doubt", ["exception", "doubt"]],
  ] as const)("is no rule for every case when %s", (_name, untestedKinds) => {
    const { units, item } = open([EVERY], every({ untested: "The vet decides.", untestedKinds: [...untestedKinds] }));
    expect(units[0]!.results).toEqual([]);
    expect(item(EVERY)).toMatchObject({ kind: "fault" });
  });

  it("takes in no trigger that names no endorsement, and no choice for one", () => {
    const own = "A kennel with no fence has a clause of its own";
    const { item } = open([EVERY, own], { ...every(), [`- ${own}`]: [adds(own, "", { endorsement: null, anyOf: [[test("FenceYN", "is", "No")]] })] });
    expect(item(own)).toMatchObject({ kind: "rule", open: ["endorsement"] });
    expect(item(EVERY).sources).toHaveLength(1);
  });

  it.each(["refer", "decline"] as const)("does not make a rule with no condition of a %s", (kind) => {
    const [quote, remark] = ["Look at each kennel", { untested: "It is about each case.", untestedKinds: ["remark" as const] }];
    const make = (more: Partial<GivenResult>) => open([quote], { [`- ${quote}`]: [refer(quote, "VetYN", { kind, ...(kind === "decline" ? { authorityLevel: null } : {}), ...more })] });
    expect(make({ anyOf: [], ...remark }).item(quote)).toMatchObject({ question: "other", can: { accept: false, question: true } });
    expect(make({ anyOf: [[]] }).units[0]!.wrong[0]!.faults.map(({ text }) => text)).toEqual([RULE_FAULT.noCondition]);
    expect(given(quote).anyOf).not.toEqual([]);
  });
});
