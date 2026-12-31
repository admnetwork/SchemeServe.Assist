import { describe, expect, it } from "vitest";
import { given } from "../../../../test/rule-match";
import { listSpec, refer, reviewSet, runMatch } from "../../../../test/rules-review";
import { test } from "../../../../test/rule-result";
import { specSections } from "../spec-sections";
import { decideGroup, decisionGroups } from "./decision-groups";
import { specEndorsements } from "./endorsement-record";
import type { GivenResult } from "./match-reply";
import { matchedUnits } from "./match";
import { buildReview } from "./review";
import { NO_CHOICES, decide, type ReviewAction } from "./review-choice";

// One rule that two sections of the specification give, each in its own words (slice 18). Synthetic values only.

const set = reviewSet();
const LOAD = [test("VetYN", "is", "Yes"), test("Dogs", "more-than", "40")];
const ALARM = [test("Dogs", "more-than", "40"), test("AlarmYN", "is", "Yes")];
const [ONE, BOTH] = ["Over 40 dogs with a vet goes to the head office", "Over 40 dogs with a vet or an alarm is for the head office"];
const none = { authorityLevel: null };

function open(first: Partial<GivenResult>, second: Partial<GivenResult> = {}) {
  const sections = specSections(listSpec(ONE, BOTH));
  const units = matchedUnits(runMatch(sections, { [`- ${ONE}`]: [refer(ONE, "VetYN", { ...none, anyOf: [LOAD], ...first })], [`- ${BOTH}`]: [refer(BOTH, "VetYN", { ...none, anyOf: [[...LOAD].reverse(), ALARM], ...second })] }, set), set);
  let choices = NO_CHOICES;
  const now = () => buildReview({ units, set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (text) => text }, choices);
  return { now, act: (action: ReviewAction) => void (choices = decide(choices, now(), action)) };
}

describe("the same rule from two sections", () => {
  it("is one rule with the quotes of both, also when each text has its own reason", () => {
    const { now } = open({});
    expect(now().items).toHaveLength(1);
    expect(now().items[0]!.rule!.result.rules).toHaveLength(2);
    expect(now().items[0]!.sources.map(({ unit, isCovered }) => [unit.text, isCovered])).toEqual([[`- ${BOTH}`, false], [`- ${ONE}`, true]]);
  });

  it("keeps the reasons of both texts for the underwriter, while the field has room", () => {
    const reasons = (one: string, both: string) => open({ reason: one }, { reason: both }).now().items[0]!.rule!;
    expect(reasons("Many dogs.", "Head office case").result.reason).toBe("Head office case; Many dogs.");
    expect(reasons("Many dogs", "many  dogs").result.reason).toBe("many  dogs");
    expect(reasons("Many dogs", "Many dogs.").result.reason).toBe("Many dogs.");
    const [long, other] = ["a".repeat(120), "b".repeat(120)];
    expect(reasons(other, long)).toMatchObject({ result: { reason: long }, noRoom: [other] });
    const same = open({ reason: "Many dogs", anyOf: [LOAD] }, { reason: "Head office case", anyOf: [LOAD] }).now().items;
    expect(same.map(({ rule }) => rule!.result.reason)).toEqual(["Many dogs; Head office case"]);
  });

  it.each([
    ["levels", "Many dogs, level 3", "Head office case, level 5"],
    ["levels in words", "For an underwriter of level two", "For an underwriter of level four"],
    ["insurers", "Many dogs, so ask Alpha", "Many dogs, so ask Beta"],
  ])("asks if it is one rule when the reasons name different %s", (_name, one, both) => {
    const { now, act } = open({ reason: one }, { reason: both });
    act({ do: "level", ids: [now().items[0]!.id], level: 3 });
    expect(now().items[0]).toMatchObject({ state: "decision", open: ["reasons"], can: { accept: true, divide: true } });
    expect(decisionGroups(now(), () => []).singles).toMatchObject([{ why: ["reasons"] }]);
    expect(now().accepted.rules).toEqual([]);
    act({ do: "accept", ids: [now().items[0]!.id] });
    expect(now().items[0]!.state).toBe("built");
  });

  it.each([
    ["only one of them names something", "Many dogs", "Head office case, level 5"],
    ["one names all that the other names", "Over 40 dogs, level 3", "More than 40 dogs"],
    ["they have only capitals of a title", "Many Dogs Here", "Large Kennel Site"],
  ])("does not ask when %s", (_name, one, both) => {
    expect(open({ reason: one }, { reason: both }).now().items[0]!.open).toEqual(["level"]);
  });

  it.each([
    ["the action", { kind: "decline" as const }],
    ["the level", { authorityLevel: 3 }],
    ["a limit", { anyOf: [[LOAD[0]!, test("Dogs", "more-than", "45")]] }],
    ["a condition", { anyOf: [[...LOAD, test("FenceYN", "is", "No")]] }],
    ["a part that no question tests", { untested: "The size of the run.", untestedKinds: ["missing-fact" as const] }],
  ])("stays two rules when they differ in %s", (_name, more) => {
    expect(open(more).now().items).toHaveLength(2);
  });

  // The person can give the level of each rule before a later answer makes the two the same.
  describe("after the answer for the amounts", () => {
    const [LAST, NEXT] = ["Wages for the last completed year", "Total estimated wages for the coming twelve months"];
    const [page, ...others] = set.questionPages;
    const fee = page!.questions.find(({ formName }) => formName === "Fee")!;
    const withWages = { ...set, questionPages: [{ ...page!, questions: [...page!.questions, ...[LAST, NEXT].map((text, index) => ({ ...fee, formName: `Wages${index + 1}`, text }))] }, ...others] };
    const texts = ["Wages above £900 with a vet go to the head office", "With a vet or an alarm and wages over £900, ask the insurer first"];
    const rule = (quote: string, name: string, ...controls: string[]) => given(quote, { reason: quote, authorityLevel: null, anyOf: controls.map((one) => [test(one, "is", "Yes"), test(name, "more-than", "900")]) });

    function start() {
      const sections = specSections(listSpec(...texts));
      const units = matchedUnits(runMatch(sections, { [`- ${texts[0]}`]: [rule(texts[0]!, "Wages2", "VetYN")], [`- ${texts[1]}`]: [rule(texts[1]!, "Wages1", "VetYN", "AlarmYN")] }, withWages), withWages);
      let choices = NO_CHOICES;
      const now = () => buildReview({ units, set: withWages, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (text) => text }, choices);
      const act = (action: ReviewAction) => (choices = decide(choices, now(), action));
      const sameAmount = () => (choices = decideGroup(choices, now(), decisionGroups(now(), () => []).groups.find(({ kind }) => kind === "amount")!, { question: "Wages2" }));
      expect(now().items).toHaveLength(2);
      return { now, act, sameAmount };
    }

    it("is one rule when the person gave both the same level before", () => {
      const { now, act, sameAmount } = start();
      act({ do: "level", ids: now().items.map(({ id }) => id), level: 1, isGroup: true });
      sameAmount();
      expect(now().items).toHaveLength(1);
      expect(now().items[0]).toMatchObject({ state: "built", open: [], rule: { result: { authorityLevel: 1 } } });
      expect(now().accepted.rules).toHaveLength(1);
      // Another level is for the text that went under the rule too, so that it does not come back.
      act({ do: "level", ids: [now().items[0]!.id], level: 4 });
      expect(now().items.map(({ rule: one }) => one!.result.authorityLevel)).toEqual([4]);
    });

    it("stays two rules when the person gave each one another level", () => {
      const { now, act, sameAmount } = start();
      now().items.forEach(({ id }, index) => act({ do: "level", ids: [id], level: index + 1 }));
      sameAmount();
      expect(now().items.map(({ rule: one }) => one!.result.authorityLevel)).toEqual([1, 2]);
    });
  });
});
