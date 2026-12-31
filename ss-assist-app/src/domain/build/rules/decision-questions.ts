import { parseControlType } from "../../question-set/control-types";
import type { Question, QuestionSet, TableColumn } from "../../question-set/types";
import { withFlags } from "../spec-required";
import type { AcceptedQuestion } from "../spec-suggest";
import type { RuleSource } from "./record";

// The questions that a decline or a referral uses, and that the broker can leave empty (slice 18). A rule is not true for an empty answer
// (waysOf in result.ts), so the decline or the referral then does not happen, and nobody sees that.
//
// Decision of Nic (2026-12-31): a suggested question that the person accepted becomes required when a built decline or referral uses it. The
// person can make it optional. A question of the specification keeps its setting, and the hand over names it when it is optional.
//
// The setting follows the rules each time, so it goes back when the last rule goes. Only the choice of the person stays. Core does not check a
// hidden question, so a condition needs no change.

// By the id of the suggestion. No entry: the setting follows the rules.
export type RequiredChoice = "required" | "optional";
export type RequiredChoices = ReadonlyMap<string, RequiredChoice>;
export type DecisionUse = "decline" | "refer";

// - required, optional: the setting in the bundle. The person can change it.
// - table: a column of a TableControl. Core also checks its required columns when the table has no row, and it then refuses the quote.
// - can-be-empty: a column of a MultiPage that needs no item now. Core always checks the first row, so a first required column would refuse
//   each quote with no item. See table-can-be-empty in spec-compare.ts.
export type DecisionQuestion = { id: string; name: string; text: string; table: string | null; uses: DecisionUse[]; state: RequiredChoice | "table" | "can-be-empty" };

const listOf = (texts: readonly string[]) => texts.join(", ");
export const decisionQuestionsText = {
  required: (texts: readonly string[]) => `${texts.length === 1 ? "This suggested question is" : `These ${texts.length} suggested questions are`} required, because a decline or a referral uses ${texts.length === 1 ? "it" : "each one"}: ${listOf(texts)}.`,
  optional: (texts: readonly string[]) => `${texts.length === 1 ? "This question is" : `These ${texts.length} questions are`} optional, and a decline or a referral uses ${texts.length === 1 ? "it" : "each one"}: ${listOf(texts)}. The rule does not apply to an empty answer.`,
} as const;

type Input = { set: QuestionSet; rules: readonly RuleSource[]; added: readonly AcceptedQuestion[]; choices: RequiredChoices };
type Field = { name: string; field: Question | TableColumn; table: Question | null };

const fieldsOf = (set: QuestionSet): Field[] =>
  set.questionPages.flatMap(({ questions }) => questions).flatMap((question): Field[] => [
    { name: question.formName ?? "", field: question, table: null },
    ...question.columns.map((column) => ({ name: `${question.formName ?? ""}_${column.formName ?? ""}`, field: column, table: question })),
  ]);

// An empty tick box is an answer, and SchemeServe calculates a total.
const canMissAnswer = ({ field }: Field) => !["CheckBox", "Total"].includes(parseControlType(field.controlType) ?? "");

function usesOf(rules: readonly RuleSource[]): Map<string, DecisionUse[]> {
  const uses = new Map<string, DecisionUse[]>();
  for (const { result } of rules) {
    const { kind } = result;
    if (kind !== "decline" && kind !== "refer") continue;
    for (const { measure, question, column } of result.rules.flat()) {
      // The count of the rows is never empty.
      if (measure === "row-count") continue;
      const name = column === null ? question : `${question}_${column}`;
      const own = uses.get(name) ?? [];
      if (!own.includes(kind)) uses.set(name, [...own, kind].sort());
    }
  }
  return uses;
}

export function decisionQuestions({ set, rules, added, choices }: Input): { set: QuestionSet; lines: DecisionQuestion[]; notes: string[] } {
  const uses = usesOf(rules);
  const fields = fieldsOf(set);
  const byName = new Map(fields.map((one) => [one.name, one]));
  const conditional = new Set(set.questionPages.flatMap(({ questionTriggers }) => questionTriggers.map(({ targetQuestion }) => targetQuestion)));
  const needsItem = (table: Question) => fields.some((one) => one.table === table && one.field.required && !conditional.has(one.name));
  const stateOf = ({ table }: Field, choice: RequiredChoice | undefined): DecisionQuestion["state"] => {
    if (table !== null && parseControlType(table.controlType) === "TableControl") return "table";
    if (table !== null && !needsItem(table)) return "can-be-empty";
    return choice ?? "required";
  };
  const lines = added.flatMap(({ id, name, text, table }): DecisionQuestion[] => {
    const [own, choice, found] = [uses.get(name) ?? [], choices.get(id), byName.get(name)];
    if (found === undefined || !canMissAnswer(found) || (own.length === 0 && choice !== "required")) return [];
    const state = stateOf(found, choice);
    // With no rule, only a question that the person made required has a line.
    return own.length === 0 && state !== "required" ? [] : [{ id, name, text, table, uses: own, state }];
  });

  const required = lines.filter(({ state }) => state === "required");
  const flags = new Map(required.map(({ name }) => [name, true]));
  const textOf = ({ field, table }: Field) => `"${field.text ?? field.formName ?? ""}"${table === null ? "" : ` in "${table.text ?? table.formName ?? ""}"`}`;
  const used = fields.filter((one) => uses.has(one.name) && canMissAnswer(one));
  const [made, optional] = [used.filter(({ name }) => flags.has(name)), used.filter(({ name, field }) => !flags.has(name) && !field.required)];
  return {
    set: flags.size === 0 ? set : withFlags(set, flags),
    lines,
    notes: [...(made.length === 0 ? [] : [decisionQuestionsText.required(made.map(textOf))]), ...(optional.length === 0 ? [] : [decisionQuestionsText.optional(optional.map(textOf))])],
  };
}
