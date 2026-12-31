import { describe, expect, it } from "vitest";
import { given } from "../../../../test/rule-match";
import { test } from "../../../../test/rule-result";
import { listSpec, reviewSet, runMatch } from "../../../../test/rules-review";
import { specSections } from "../spec-sections";
import { decideGroup, decisionGroups, type GroupChoice } from "./decision-groups";
import { specEndorsements } from "./endorsement-record";
import { matchedUnits } from "./match";
import type { GivenResult } from "./match-reply";
import { ONE_COVER_TEXT } from "./one-cover";
import { buildReview } from "./review";
import { NO_CHOICES, decide } from "./review-choice";

// A text that stops one cover, and not the case (slice 18). SchemeServe can decline only the whole case. Synthetic values only.

const set = reviewSet();
// The vet cover is the optional one here.
const WANTS = test("VetYN", "is", "Yes");
const BAD = [[WANTS, test("FenceYN", "is", "No")]];
const declines = (quote: string, more: Partial<GivenResult> = {}) => given(quote, { kind: "decline", authorityLevel: null, reason: "No fence", anyOf: BAD, ...more });

function open(spec: string, start: string, results: GivenResult[]) {
  const sections = specSections(spec);
  const units = matchedUnits(runMatch(sections, { [start]: results }, set), set);
  let choices = NO_CHOICES;
  const now = () => buildReview({ units, set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (text) => text }, choices);
  const groups = () => decisionGroups(now(), () => []).groups;
  return {
    now,
    groups,
    item: () => now().items[0]!,
    choose: (choice: GroupChoice) => void (choices = decideGroup(choices, now(), groups().find(({ kind }) => kind === "one-cover")!, choice)),
    level: () => void (choices = decide(choices, now(), { do: "level", ids: [now().items[0]!.id], level: 2 })),
  };
}
const inList = (text: string, more: Partial<GivenResult> = {}) => open(listSpec(text), `- ${text}`, [declines(text, more)]);
const paragraph = (text: string, quote: string, more: Partial<GivenResult> = {}) => open(`## 1. Vet fees\n\n${text}\n`, text.slice(0, 20), [declines(quote, more)]);

describe("a text that stops one cover only", () => {
  it("never declines the case with no answer, and asks what to do", () => {
    const { item, groups, now } = inList("Vet fees are not available for a site with no fence");
    expect(item()).toMatchObject({ kind: "rule", state: "decision", question: "one-cover", open: ["untested", "level"], rule: { result: { kind: "refer", authorityLevel: null, reason: "No fence" } }, can: { action: true } });
    expect(item().sources[0]!.untested).toBe(ONE_COVER_TEXT);
    expect(groups().map(({ kind, choices }) => [kind, choices])).toEqual([["one-cover", ["refer-all", "leave-out-all", "decline-all"]], ["level", ["set-level"]]]);
    expect(now().accepted.rules).toEqual([]);
  });

  it("is a referral, a decline, or no rule, as the person chooses", () => {
    const one = inList("Vet fees are not available for a site with no fence");
    one.choose("refer-all");
    one.level();
    expect(one.now().accepted.rules.map(({ result }) => [result.kind, result.authorityLevel])).toEqual([["refer", 2]]);
    one.choose("decline-all");
    expect(one.now().accepted.rules.map(({ result }) => result.kind)).toEqual(["decline"]);
    one.choose("leave-out-all");
    expect(one.item().state).toBe("left-out");
  });

  it.each([
    ["the rest goes on", "We need a fence. If there is none, the rest of the quote can go ahead but without vet fees."],
    ["the other covers go on", "With no fence we take vet fees off. The other covers are not affected."],
    ["the policy goes on without it", "No fence means that the policy continues without vet fees."],
    ["only that cover", "With no fence we decline only the vet fees section."],
  ])("asks when the text says it: %s", (_name, text) => {
    expect(paragraph(text, text).item().question).toBe("one-cover");
  });

  it("reads the sentence after the quote, and the words of a decline do not hide it", () => {
    const quote = "Decline a site with no fence for vet fees.";
    expect(paragraph(`${quote} The remainder of the policy can proceed.`, quote).item().question).toBe("one-cover");
    expect(paragraph(`${quote} We visit each site one time in the year. The rest of the policy can proceed.`, quote).item().rule!.result.kind).toBe("decline");
  });

  it.each(["isn't available", "is not offered", "cannot be included", "is only available"])("knows the words of a cover that nobody can have: %s", (words) => {
    expect(inList(`The vet cover ${words} at such a site`).item().question).toBe("one-cover");
  });

  it("asks for each row of a table too", () => {
    const row = "| Vet fees with no fence | We can't include vet fees. The rest of the quote is not affected. |";
    const { item } = open(`## 1. Checks\n\n| What | Result |\n| --- | --- |\n${row}\n`, "| Vet fees", [declines("Vet fees with no fence")]);
    expect(item().question).toBe("one-cover");
  });
});

describe("a text that declines the case", () => {
  it.each([
    ["says it", "Decline vet fees with no fence"],
    ["says that nothing goes on", "Vet fees with no fence: the rest of the quote cannot go ahead"],
    ["says that there are no terms", "We cannot offer terms for vet fees with no fence"],
    ["gives no action, and only the facts", "Vet fees with no fence"],
  ])("stays a decline when it %s", (_name, text) => {
    expect(inList(text).item()).toMatchObject({ state: "built", rule: { result: { kind: "decline" } } });
  });

  it("stays a decline in a section about declines", () => {
    const { item } = open("## 1. What we decline\n\n- Vet fees are not available with no fence\n", "- Vet fees", [declines("Vet fees are not available with no fence")]);
    expect(item()).toMatchObject({ state: "built", rule: { result: { kind: "decline" } } });
  });

  it("stays a decline when no condition says that the client wants a cover", () => {
    expect(inList("Not available with no fence", { anyOf: [[test("FenceYN", "is", "No")]] }).item()).toMatchObject({ state: "built", rule: { result: { kind: "decline" } } });
  });

  it("does not change a referral or a warning", () => {
    const text = "Vet fees are not available for a site with no fence";
    expect(inList(text, { kind: "refer", authorityLevel: 3 }).item()).toMatchObject({ state: "built", rule: { result: { kind: "refer", authorityLevel: 3 } } });
    expect(inList(text, { kind: "warning" }).item().kind).toBe("warning");
  });
});
