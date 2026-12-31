import { describe, expect, it } from "vitest";
import { RULE_CHECKS } from "../../domain/checks/rules/run-rule-checks";
import type { RuleCheckResult, RuleFinding } from "../../domain/checks/rules/types";
import { hasSentence, warningCards } from "./warning-cards";

// Slice 19, row RU1. The ids are synthetic.
const finding = (...ruleIds: number[]): RuleFinding => ({ target: String(ruleIds[0] ?? "insurer"), ruleIds, message: `Full text of ${ruleIds.join(" and ")}.` });

function failed(id: string, findings: RuleFinding[], note?: string): RuleCheckResult {
  return { id, level: "warn", title: `Title of ${id}`, source: "Synthetic source.", state: "failed", findings, note };
}

describe("the cards of the Warnings tab", () => {
  it("has a sentence for each rule check", () => {
    expect(RULE_CHECKS.filter(({ id }) => !hasSentence(id))).toEqual([]);
  });

  it("names a pair of rules one time, and keeps the count of the tab", () => {
    const [card] = warningCards([failed("same-rule-two-types", [finding(11, 12), finding(12, 11)])]);
    expect(card).toMatchObject({ number: 1, state: "note", count: 2, ruleIds: [11, 12], lines: [], reason: null });
    expect(card!.sentence).toBe("2 rules have the same insurer, status, conditions, and actions as a rule under another record type. The convention is one rule under All.");
  });

  it("counts a rule with two warnings as one rule in the sentence", () => {
    const [card] = warningCards([failed("missing-reference", [finding(7), finding(7)], "One name is not known.")]);
    expect(card).toMatchObject({ count: 2, ruleIds: [7], reason: "One name is not known." });
    expect(card!.sentence).toMatch(/^1 rule names an insurer/);
  });

  it("tells a document action with no name from two rules that can both fire", () => {
    const [card] = warningCards([failed("two-document-rules", [finding(1, 2), finding(2, 1), finding(9)])]);
    expect(card!.sentence).toBe(
      "2 rules have the same document action, for the same document and status, as another rule that can also fire. 1 rule has a document action with no document name, so Assist cannot compare it.",
    );
  });

  it("keeps the text of a warning that names no rule", () => {
    const [card] = warningCards([failed("insurer-few-rules", [{ target: "41", ruleIds: [], message: "Insurer 41 has 1 rule." }])]);
    expect(card).toMatchObject({ sentence: "1 insurer has far fewer rules than the others.", lines: ["Insurer 41 has 1 rule."], ruleIds: [] });
  });

  it("gives the reason of a check that did not run, and no sentence", () => {
    const cards = warningCards([
      { id: "a", level: "warn", title: "A", source: "S", state: "passed", findings: [] },
      { id: "b", level: "warn", title: "B", source: "S", state: "not evaluated", findings: [], reason: "Not read." },
    ]);
    expect(cards.map(({ number, state, sentence, reason }) => [number, state, sentence, reason])).toEqual([
      [1, "passed", null, null],
      [2, "not run", null, "Not read."],
    ]);
  });
});
