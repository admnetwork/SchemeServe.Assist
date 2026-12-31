import { plainState, type PlainState } from "../../domain/checks/check-words";
import type { RuleCheckResult, RuleFinding } from "../../domain/checks/rules/types";

// One card for each rule check, artboard R03 and row RU1 of slice 19. A card has one sentence for all the warnings of the
// check, and the id of each rule one time. The full text of a warning is in the open rule.
// The cards change nothing that a check finds. The counts of the cards add up to the count on the tab.

export type WarningCard = {
  id: string;
  // The place of the check in the list of all checks, from 1.
  number: number;
  title: string;
  source: string;
  state: PlainState;
  // The count of warnings of the check.
  count: number;
  // One sentence for all the warnings, or null when the check has none.
  sentence: string | null;
  // The text of each warning that names no rule, such as one on an insurer. No open rule has this text.
  lines: readonly string[];
  // The rules that the warnings name, one time each, in the order of the warnings.
  ruleIds: readonly number[];
  // Why the check did not run, or what it could not decide.
  reason: string | null;
};

type SentenceOf = (findings: readonly RuleFinding[]) => string;

const some = (count: number, one: string, many: string) => (count === 1 ? `1 rule ${one}` : `${count} rules ${many}`);
const subjects = (findings: readonly RuleFinding[]) => new Set(findings.flatMap(({ ruleIds }) => ruleIds.slice(0, 1))).size;

const SENTENCES: Readonly<Record<string, SentenceOf>> = {
  "same-rule-two-types": (findings) =>
    `${some(subjects(findings), "has", "have")} the same insurer, status, conditions, and actions as a rule under another record type. The convention is one rule under All.`,
  "include-without-remove": (findings) =>
    `${some(subjects(findings), "includes", "include")} an endorsement that no earlier rule of the same or a wider scope removes, so the endorsement can stay on at a requote when it should not.`,
  "missing-manual-twin": (findings) =>
    `${some(subjects(findings), "includes", "include")} an automatic endorsement that has no manual twin in the endorsement library.`,
  "missing-reference": (findings) =>
    `${some(subjects(findings), "names", "name")} an insurer, an endorsement, a document, or a question that is not on the scheme.`,
  // A finding with one rule is a document action with no document name.
  "two-document-rules": (findings) => {
    const pairs = subjects(findings.filter(({ ruleIds }) => ruleIds.length > 1));
    const unnamed = subjects(findings.filter(({ ruleIds }) => ruleIds.length === 1));
    return [
      ...(pairs > 0 ? [`${some(pairs, "has", "have")} the same document action, for the same document and status, as another rule that can also fire.`] : []),
      ...(unnamed > 0 ? [`${some(unnamed, "has", "have")} a document action with no document name, so Assist cannot compare ${unnamed === 1 ? "it" : "them"}.`] : []),
    ].join(" ");
  },
  "insurer-few-rules": (findings) => (findings.length === 1 ? "1 insurer has far fewer rules than the others." : `${findings.length} insurers have far fewer rules than the others.`),
};

// A check with no sentence of its own gets this one.
const otherSentence: SentenceOf = (findings) => (findings.length === 1 ? "This check gives 1 warning." : `This check gives ${findings.length} warnings.`);

export const hasSentence = (checkId: string): boolean => Object.hasOwn(SENTENCES, checkId);

export function warningCards(results: readonly RuleCheckResult[]): WarningCard[] {
  return results.map((result, index) => {
    const findings = result.state === "failed" ? result.findings : [];
    return {
      id: result.id,
      number: index + 1,
      title: result.title,
      source: result.source,
      state: plainState(result),
      count: findings.length,
      sentence: findings.length === 0 ? null : (hasSentence(result.id) ? SENTENCES[result.id]! : otherSentence)(findings),
      lines: findings.filter(({ ruleIds }) => ruleIds.length === 0).map(({ message }) => message),
      ruleIds: [...new Set(findings.flatMap(({ ruleIds }) => ruleIds))],
      reason: result.state === "not evaluated" ? result.reason : result.state === "failed" ? (result.note ?? null) : null,
    };
  });
}
