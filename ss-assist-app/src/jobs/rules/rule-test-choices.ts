import { compareStatus, isReferralRuleStatus } from "../../domain/rules/status-groups";
import type { Rule } from "../../domain/rules/types";
import type { RulesData } from "./useRules";
import type { CaseView, TestChoices } from "./useRuleTest";

// The choices of the rule test: what it offers, and the change that an answer to a question makes.

export type LoadedView = Extract<CaseView, { kind: "loaded" }>;

// The statuses of the rules and the status of the case, in the display order of the rules view. On Save Questions is
// offered (reading ON_SAVE_QUESTIONS_TESTED). Referral is not offered (reading REFERRAL_NOT_TESTED).
export function statusOptions(data: { rules: readonly Rule[] }, caseStatus: string | null): string[] {
  const statuses = new Set<string>();
  for (const rule of data.rules) if (rule.caseRecordStatus !== null && !isReferralRuleStatus(rule.caseRecordStatus)) statuses.add(rule.caseRecordStatus);
  if (caseStatus !== null) statuses.add(caseStatus);
  return [...statuses].sort(compareStatus);
}

// The stored forms of a rule status that the rules use, in the display order of the rules view.
export function statusesInUse(data: RulesData, matches: (status: string) => boolean): string[] {
  const statuses = new Set<string>();
  for (const rule of data.rules) if (rule.caseRecordStatus !== null && matches(rule.caseRecordStatus)) statuses.add(rule.caseRecordStatus);
  return [...statuses].sort(compareStatus);
}

// The insurers of the scheme record, then any other named insurer of the matrix.
export function insurerOptions(data: RulesData, matrixInsurers: readonly number[] | null): number[] {
  return [...new Set([...(data.scheme.insurerIds ?? []), ...(matrixInsurers ?? [])])];
}

// An insurer that a request in words chose can be on the rules only. It still shows as the choice.
export function offeredInsurers(data: RulesData, view: LoadedView): number[] {
  const { insurerId } = view.choices;
  const offered = insurerOptions(data, view.matrixInsurers);
  return insurerId !== null && !offered.includes(insurerId) ? [...offered, insurerId] : offered;
}

// A whole number above 0, or null.
export function parseRuleId(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const id = Number(trimmed);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

// The number of a question: its place in the order that the runs first asked the fields.
export function questionNumber(view: LoadedView, field: string): number {
  return view.choices.questionOrder.indexOf(field) + 1;
}

// The answers of the person, in the order of their question numbers.
export function answersInOrder(view: LoadedView): [string, string][] {
  return [...view.choices.agentAnswers].sort(([a], [b]) => questionNumber(view, a) - questionNumber(view, b));
}

// The change for an answer to a question.
export function answerQuestion({ agentAnswers, reopened }: TestChoices, field: string, value: string): Partial<TestChoices> {
  const stillOpen = new Map(reopened);
  stillOpen.delete(field);
  return { agentAnswers: new Map([...agentAnswers, [field, value]]), reopened: stillOpen };
}

// The change for Change answer. It removes the answer, and the question starts with the old answer.
export function reopenQuestion({ agentAnswers, reopened }: TestChoices, field: string): Partial<TestChoices> {
  const answers = new Map(agentAnswers);
  answers.delete(field);
  return { agentAnswers: answers, reopened: new Map([...reopened, [field, agentAnswers.get(field) ?? ""]]) };
}
