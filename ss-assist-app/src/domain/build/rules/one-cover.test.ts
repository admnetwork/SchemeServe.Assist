import { describe, expect, it } from "vitest";
import { given } from "../../../../test/rule-match";
import { test } from "../../../../test/rule-result";
import { listSpec, reviewSet, runMatch } from "../../../../test/rules-review";
import type { QuestionTrigger } from "../../question-set/types";
import { specSections } from "../spec-sections";
import { decideGroup, decisionGroups, type GroupChoice } from "./decision-groups";
import { specEndorsements } from "./endorsement-record";
import { matchedUnits } from "./match";
import type { GivenResult } from "./match-reply";
import { wantedCoverFinder } from "./one-cover";
import type { RuleTest, UntestedKind } from "./result";
import { buildReview } from "./review";
import { NO_CHOICES, decide, type ReviewAction } from "./review-choice";

// A decline that can stop one cover or the whole case (slice 18). SchemeServe can decline only the whole case. Synthetic values only.

const shows = (targetQuestion: string, testQuestionName: string, testValue: string): QuestionTrigger => ({ targetQuestion, action: "Show", rules: [{ testQuestionName, testType: "EQUAL", testValue }] }) as QuestionTrigger;
const TEXTS: Record<string, string> = { VetYN: "Vet fees cover required?", LicenceYN: "Does the owner use explosives?", FenceYN: "Is there a fence?", AlarmYN: "Is there an alarm?", TruthYN: "Has any cover been declined before?", InsuredYN: "Theft of tack" };
const base = reviewSet(shows("TackLimit", "InsuredYN", "Yes"), shows("Dogs", "VetYN", "Yes"));
const [page, ...others] = base.questionPages;
const size = page!.questions.find(({ formName }) => formName === "Size")!;
const listOf = (formName: string, text: string, ...values: string[]) => ({ ...size, formName, text, options: values.map((value) => ({ key: value, value })) });
const set = {
  ...base,
  questionPages: [{
    ...page!,
    questions: [
      ...page!.questions.map((question) => ({ ...question, text: TEXTS[question.formName ?? ""] ?? question.text })),
      listOf("TackLimit", "Tack theft limit", "£1,000", "£5,000"),
      listOf("ToolsLimit", "Limit for tools", "Not required", "£2,000", "£4,000"),
      listOf("Band", "What is the value of the largest contract?", "£1,000", "£9,000"),
      listOf("Level", "Level of cover", "None", "Basic", "Full"),
    ],
  }, ...others],
};

const WANTS = test("VetYN", "is", "Yes");
const NO_FENCE = test("FenceYN", "is", "No");
const BAD = [[WANTS, NO_FENCE]];
const declines = (quote: string, more: Partial<GivenResult> = {}) => given(quote, { kind: "decline", authorityLevel: null, reason: "No fence", anyOf: BAD, ...more });
const refers = (quote: string, more: Partial<GivenResult> = {}) => given(quote, { kind: "refer", authorityLevel: 3, reason: "Head office", anyOf: BAD, ...more });

function open(...results: GivenResult[]) {
  const sections = specSections(listSpec(...results.map(({ quote }) => quote)));
  const units = matchedUnits(runMatch(sections, Object.fromEntries(results.map((one) => [`- ${one.quote}`, [one]])), set), set);
  let choices = NO_CHOICES;
  const now = () => buildReview({ units, set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (text) => text }, choices);
  const groups = () => decisionGroups(now(), () => []).groups;
  return {
    now,
    groups,
    item: () => now().items[0]!,
    act: (action: ReviewAction) => void (choices = decide(choices, now(), action)),
    choose: (choice: GroupChoice) => void (choices = decideGroup(choices, now(), groups().find(({ kind }) => kind === "one-cover")!, choice)),
    built: () => now().accepted.rules.map(({ result }) => [result.kind, result.authorityLevel]),
  };
}

describe("a decline that tests that the client wants a cover", () => {
  it.each(["Vet fees are excluded with no fence", "We do not offer vet fees with no fence", "Decline vet fees with no fence", "No fence and vet fees"])("asks in each wording, and shows as a decline until then: %s", (text) => {
    const { item, groups, built } = open(declines(text));
    expect(item()).toMatchObject({ kind: "rule", state: "decision", question: "one-cover", open: ["untested"], rule: { result: { kind: "decline", reason: "No fence" } }, can: { action: true } });
    expect(groups().map(({ kind, choices }) => [kind, choices])).toEqual([["one-cover", ["refer-all", "leave-out-all", "decline-all"]]]);
    expect(built()).toEqual([]);
  });

  it("is a referral, a decline, or no rule, as the person chooses", () => {
    const one = open(declines("Vet fees are excluded with no fence"));
    one.choose("refer-all");
    expect(one.item().open).toEqual(["level"]);
    one.act({ do: "level", ids: [one.item().id], level: 2 });
    expect(one.built()).toEqual([["refer", 2]]);
    one.choose("decline-all");
    expect(one.built()).toEqual([["decline", null]]);
    one.choose("leave-out-all");
    expect(one.item().state).toBe("left-out");
    one.act({ do: "set-back", id: one.item().id });
    expect(one.item()).toMatchObject({ open: ["untested"], rule: { result: { kind: "decline" } } });
  });

  it("does not take an accept as the answer", () => {
    const one = open(declines("Vet fees are excluded with no fence"));
    one.act({ do: "accept", ids: [one.item().id] });
    expect(one.item().open).toEqual(["untested"]);
  });

  it.each<UntestedKind>(["underwriter-decision", "acceptance", "process", "exception", "doubt", "missing-fact"])("can be a decline also with a part of the kind %s", (kind) => {
    const one = open(declines("Vet fees are excluded with no fence", { untested: "The insurer agreed.", untestedKinds: [kind], anyOf: [[WANTS, test("Region", "is", "North")]] }));
    expect(one.item()).toMatchObject({ question: "one-cover", can: { action: true } });
    one.act({ do: "action", ids: [one.item().id], action: "decline" });
    expect(one.built()).toEqual([["decline", null]]);
  });

  it("still asks for the missing fact of a rule that is too wide, and the person must also choose the action", () => {
    const one = open(declines("Vet fees are excluded for a site near water", { anyOf: [[WANTS]], untested: "The site is near water.", untestedKinds: ["missing-fact"] }));
    expect(one.item()).toMatchObject({ question: "too-wide", can: { action: true, question: true } });
    expect(one.groups().map(({ kind }) => kind)).toEqual([]);
    one.act({ do: "accept", ids: [one.item().id] });
    expect(one.item().open).toEqual(["untested"]);
    one.act({ do: "action", ids: [one.item().id], action: "decline" });
    expect(one.built()).toEqual([["decline", null]]);
  });
});

describe("beside a referral for the same answers", () => {
  const start = () => open(declines("Vet fees are excluded with no fence"), refers("Vet fees with no fence go to the head office"));

  it("stays a decline, and the person chooses one of the two", () => {
    const { now, built } = start();
    expect(now().items.map(({ rule }) => rule!.result.kind)).toEqual(["decline", "refer"]);
    expect(now().items[0]!.open).toEqual(["pair", "untested"]);
    expect(now().pairs).toMatchObject([{ kind: "conflict", isOpen: true }]);
    expect(built()).toEqual([]);
  });

  it("goes with the referral only after the person chooses to refer", () => {
    const { now, act, built } = start();
    act({ do: "action", ids: [now().items[0]!.id], action: "refer" });
    expect(now().items).toHaveLength(1);
    expect(built()).toEqual([["refer", 3]]);
  });

  it("still asks about the cover when the person keeps the decline", () => {
    const { now, act } = start();
    act({ do: "pair", pairId: now().pairs[0]!.id, keep: now().items[0]!.id });
    expect(now().items.map((one) => one.open)).toEqual([["untested"], []]);
  });
});

describe("a decline with no such test", () => {
  it.each([
    ["the text names a cover, and no condition tests it", "Vet fees are not available with no fence", [[NO_FENCE]]],
    ["a yes is about a fact", "Explosives with no fence", [[test("LicenceYN", "is", "Yes"), NO_FENCE]]],
    ["the client does not want the cover", "No vet fees", [[test("VetYN", "is", "No"), NO_FENCE]]],
    ["one of its entries has no cover", "Vet fees with no fence, or no alarm", [[WANTS, NO_FENCE], [test("AlarmYN", "is", "No")]]],
  ])("stays a decline with no question when %s", (_name, text, anyOf) => {
    expect(open(declines(text, { anyOf })).item()).toMatchObject({ state: "built", rule: { result: { kind: "decline" } } });
  });

  it("does not change a referral or a warning", () => {
    expect(open(refers("Vet fees with no fence")).item()).toMatchObject({ state: "built", rule: { result: { kind: "refer", authorityLevel: 3 } } });
    expect(open(declines("Vet fees with no fence", { kind: "warning" })).item().kind).toBe("warning");
  });
});

describe("a question that asks the client for a cover by name only", () => {
  const asks = (text: string) => {
    const [first, ...others] = set.questionPages;
    const own = { ...set, questionPages: [{ ...first!, questions: first!.questions.map((question) => (question.formName === "LicenceYN" ? { ...question, text } : question)) }, ...others] };
    return wantedCoverFinder(own)({ measure: "answer", question: "LicenceYN", column: null, operator: "Equal_To", testValue: "Yes" });
  };
  it.each(["Do you want kennel tools?", "Do you require kennel tools?", "Do you need kennel tools?", "Would you like kennel tools?", "Does the owner require kennel tools?"])("counts as a cover beside one: %s", (text) => {
    expect(asks(text)).toBe(true);
  });
  it.each(["Is a licence required?", "Do you need to hold a licence?", "Did you require a vet last year?", "Do you have kennel tools?"])("does not count: %s", (text) => {
    expect(asks(text)).toBe(false);
  });
});

describe("the conditions that say that the client wants a cover", () => {
  const isWanted = wantedCoverFinder(set);
  const of = (question: string, operator: RuleTest["operator"], testValue: string) => isWanted({ measure: "answer", question, column: null, operator, testValue });
  it.each([
    ["a question for a cover", "VetYN", "Equal_To", "Yes", true],
    ["any answer but no", "VetYN", "Not_Equal_To", "No", true],
    ["no", "VetYN", "Equal_To", "No", false],
    ["a name with a limit of its own", "InsuredYN", "Equal_To", "Yes", true],
    ["a chosen limit", "ToolsLimit", "Equal_To", "£4,000", true],
    ["no limit", "ToolsLimit", "Equal_To", "Not required", false],
    ["any limit", "ToolsLimit", "Not_Equal_To", "Not required", true],
    ["a level of cover", "Level", "Equal_To", "Full", true],
    ["no level of cover", "Level", "Equal_To", "None", false],
    ["a question that shows only with the cover", "Dogs", "Greater_Than", "5", true],
    ["an amount that is no limit", "Band", "Equal_To", "£9,000", false],
    ["a fact", "LicenceYN", "Equal_To", "Yes", false],
    ["the past", "TruthYN", "Equal_To", "Yes", false],
    ["another question", "Region", "Equal_To", "North", false],
  ] as const)("%s", (_name, question, operator, value, expected) => {
    expect(of(question, operator, value)).toBe(expected);
  });
});
