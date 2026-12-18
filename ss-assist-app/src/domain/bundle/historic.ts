import type { Rule } from "../rules/types";
import type { SourceId } from "./types";
import { QUESTION_PARAMETER } from "./question-parameter";

// Historic items: configuration that no longer applies to the scheme. Code finds each one from fields of the record,
// with no model call, no date, and no name pattern. Plan: slice 7 Task 5a. Spec: "Historic items".

// The signals, in the order of the spec's table. A rule with more than one signal takes the first.
export const HISTORIC_SIGNALS = ["other-insurer", "disabled", "missing-question", "other-insurer-endorsement", "other-insurer-template"] as const;
export type HistoricSignal = (typeof HISTORIC_SIGNALS)[number];

// The reason of each signal in `unmoved`. Fixed text, never record text.
export const HISTORIC_TEXT: Record<HistoricSignal, string> = {
  "other-insurer": "Historic: the rule is under an insurer that is not on the scheme.",
  disabled: "Historic: the rule is disabled.",
  "missing-question": "Historic: the rule names a question that is not in the question set.",
  "other-insurer-endorsement": "Historic: the endorsement is under an insurer that is not on the scheme, and no rule of the bundle names it.",
  // Slice 7 Task 13. A template is named by the question set or by a rule, so the text says "item".
  "other-insurer-template": "Historic: the template is under an insurer that is not on the scheme, and no item of the bundle names it.",
};

export type HistoricKind = "rule" | "endorsement" | "template";
export type HistoricKey = { kind: HistoricKind; sourceId: SourceId };

// The person's choice: the signals whose items are left out, and the items that the person put back.
export type HistoricCut = { leftOut: HistoricSignal[]; kept: HistoricKey[] };

// missing-question is not left out by default. Core's source cannot show that such a rule never fires: the rule
// engine is in the legacy library (spec assumption 8).
export const DEFAULT_HISTORIC_CUT: HistoricCut = { leftOut: ["other-insurer", "disabled", "other-insurer-endorsement", "other-insurer-template"], kept: [] };

// One item with a signal, and whether the bundle leaves it out.
// An endorsement or a template item also carries its insurer, for its label.
export type HistoricItem = HistoricKey & { signal: HistoricSignal; name: string; insurer?: string; leftOut: boolean };

// The question names that a rule names in a QuestionName parameter, once each, in order.
export function ruleQuestionNames(rule: Rule): string[] {
  const names = new Set<string>();
  for (const part of [...rule.conditions, ...rule.actions]) {
    for (const { name, value } of part.parameters) {
      if (name !== null && QUESTION_PARAMETER.test(name) && value !== null && value !== "") names.add(value);
    }
  }
  return [...names];
}

// The first signal of a rule, or undefined. `questionNames` is undefined when the set could not be read, and then the
// missing-question signal is not checked.
export function ruleSignal(rule: Rule, schemeInsurers: ReadonlySet<SourceId>, questionNames: ReadonlySet<string> | undefined): HistoricSignal | undefined {
  if (rule.insurerId !== 0 && !schemeInsurers.has(rule.insurerId)) return "other-insurer";
  if (!rule.enabled) return "disabled";
  if (questionNames !== undefined && ruleQuestionNames(rule).some((name) => !questionNames.has(name))) return "missing-question";
  return undefined;
}

// A test for one item: true when the cut leaves it out.
export function historicLeftOut(cut: HistoricCut): (kind: HistoricKind, sourceId: SourceId, signal: HistoricSignal | undefined) => boolean {
  const leftOut = new Set(cut.leftOut);
  const kept = new Set(cut.kept.map(({ kind, sourceId }) => `${kind}:${String(sourceId)}`));
  return (kind, sourceId, signal) => signal !== undefined && leftOut.has(signal) && !kept.has(`${kind}:${String(sourceId)}`);
}
