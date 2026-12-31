import { parseControlType } from "../../question-set/control-types";
import type { Question, QuestionSet, TableColumn } from "../../question-set/types";
import type { AddPart } from "../built-parts";
import type { PricedQuestions } from "../ratings/priced-questions";
import { withFlags } from "../spec-required";
import type { AcceptedQuestion } from "../spec-suggest";
import type { RuleSource } from "./record";

// The questions that a decline or a referral uses, and that the broker can leave empty (slice 18). A test of a rule is not true for an
// empty answer (waysOf in result.ts), so the decline or the referral then does not happen, and nobody sees that.
//
// Decision of Nic (2026-12-31): a suggested question that the person accepted becomes required when a built decline or referral uses it. The
// person can make it optional. A question of the specification keeps its setting, and the hand over names it when it is optional.
//
// The same applies to a price (Nic's reason for a decline, taken over on 2026-12-31): with no answer, no rate or loading fits, and the price is
// too low. A question whose empty answer refers the case is not in this (priced-questions.ts).
//
// The setting follows the rules each time, so it goes back when the last rule goes. Only the choice of the person stays. Core does not check a
// hidden question, so a condition needs no change.

// By the id of the suggestion. No entry: the setting follows the rules.
export type RequiredChoice = "required" | "optional";
export type RequiredChoices = ReadonlyMap<string, RequiredChoice>;
export type DecisionUse = "decline" | "price" | "refer";
// What an empty answer does.
const EFFECTS = ["rule", "total", "price"] as const;
export type EmptyEffect = (typeof EFFECTS)[number];

// - required, optional: the setting in the bundle. The person can change it.
// - table: a column of a TableControl. Core also checks its required columns when the table has no row, and it then refuses the quote.
// - can-be-empty: a column of a MultiPage that needs no item now. Core always checks the first row, so a first required column would refuse
//   each quote with no item. See table-can-be-empty in spec-compare.ts.
export type DecisionQuestion = { id: string; name: string; text: string; table: string | null; uses: DecisionUse[]; empty: EmptyEffect[]; state: RequiredChoice | "table" | "can-be-empty" };

const line = (one: string, more: string, why: string, end = "") => (texts: readonly string[]) =>
  `${texts.length === 1 ? `This ${one} is` : `These ${texts.length} ${one}s are`} ${more}, ${why} ${texts.length === 1 ? "it" : "each one"}: ${texts.join(", ")}.${end === "" ? "" : ` ${end}`}`;
export const EMPTY_TEXT: Readonly<Record<EmptyEffect, string>> = {
  rule: "An empty answer does not start the rule.",
  total: "An empty answer counts as 0 in the total.",
  price: "With an empty answer, that part of the price is missing.",
};
export const decisionQuestionsText = {
  required: line("suggested question", "required", "because a decline or a referral uses"),
  requiredForPrice: line("suggested question", "required", "because a price uses"),
  optional: line("question", "optional", "and a decline or a referral uses", EMPTY_TEXT.rule),
  optionalForEndorsement: line("question", "optional", "and a rule that adds an endorsement uses", EMPTY_TEXT.rule),
  optionalForTotal: line("question", "optional", "and a total in a decline or a referral uses", EMPTY_TEXT.total),
  optionalForPrice: line("question", "optional", "and a price uses", EMPTY_TEXT.price),
} as const;

// priced: the questions that a price uses. Absent before the rating, because the rating reads the set after the rules.
type Input = { set: QuestionSet; rules: readonly RuleSource[]; added: readonly AcceptedQuestion[]; choices: RequiredChoices; priced?: PricedQuestions };
const NO_PRICES: PricedQuestions = new Map();
type Field = { name: string; field: Question | TableColumn; table: Question | null };

const fieldsOf = (set: QuestionSet): Field[] =>
  set.questionPages.flatMap(({ questions }) => questions).flatMap((question): Field[] => [
    { name: question.formName ?? "", field: question, table: null },
    ...question.columns.map((column) => ({ name: `${question.formName ?? ""}_${column.formName ?? ""}`, field: column, table: question })),
  ]);

// An empty tick box is an answer, and SchemeServe calculates a total.
const canMissAnswer = ({ field }: Field) => !["CheckBox", "Total"].includes(parseControlType(field.controlType) ?? "");

type Used = { uses: ReadonlySet<DecisionUse>; empty: ReadonlySet<EmptyEffect> };
const NOT_USED: Used = { uses: new Set(), empty: new Set() };

// The questions that the rule tests, and that can have no answer. The count of the rows is never empty. A referral of the rating for no answer
// (empty-number.ts) needs the empty answer.
const testsOf = ({ rules }: RuleSource["result"]) =>
  rules.flat().flatMap(({ measure, question, column, operator, testValue }) => (measure === "row-count" || (operator === "Equal_To" && testValue === "") ? [] : [{ name: column === null ? question : `${question}_${column}`, effect: measure === "total" ? ("total" as const) : ("rule" as const) }]));

function usesOf(rules: readonly RuleSource[], priced: PricedQuestions): Map<string, Used> {
  const found = new Map<string, Used>();
  const add = (name: string, use: DecisionUse, effect: EmptyEffect) => {
    const own = found.get(name) ?? NOT_USED;
    found.set(name, { uses: new Set([...own.uses, use]), empty: new Set([...own.empty, effect]) });
  };
  for (const { result } of rules) {
    const { kind } = result;
    if (kind !== "decline" && kind !== "refer") continue;
    for (const { name, effect } of testsOf(result)) add(name, kind, effect);
  }
  for (const name of priced.keys()) add(name, "price", "price");
  return found;
}

export function decisionQuestions({ set, rules, added, choices, priced = NO_PRICES }: Input): { set: QuestionSet; lines: DecisionQuestion[]; notes: string[] } {
  const used = usesOf(rules, priced);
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
    const [own, choice, found] = [used.get(name), choices.get(id), byName.get(name)];
    // A question with a choice keeps its line with no rule too, so that the person can undo the choice.
    if (found === undefined || !canMissAnswer(found) || (own === undefined && choice === undefined)) return [];
    const state = stateOf(found, choice);
    if (own === undefined && state !== "required" && state !== "optional") return [];
    return [{ id, name, text, table, uses: [...(own?.uses ?? [])].sort(), empty: EFFECTS.filter((effect) => own?.empty.has(effect)), state }];
  });

  const flags = new Map(lines.filter(({ state }) => state === "required").map(({ name }) => [name, true]));
  const textOf = ({ field, table }: Field) => `"${field.text ?? field.formName ?? ""}"${table === null ? "" : ` in "${table.text ?? table.formName ?? ""}"`}`;
  const suggested = new Set(added.map(({ name }) => name));
  // An endorsement makes no question required, so only the hand over tells the person about the empty answer.
  const endorsed = new Set(rules.filter(({ result }) => result.kind === "endorsement-trigger").flatMap(({ result }) => testsOf(result)).map(({ name }) => name));
  const noteOf = (text: (texts: string[]) => string, isIn: (one: Field, own: Used) => boolean) => {
    const own = fields.filter((one) => canMissAnswer(one) && isIn(one, used.get(one.name) ?? NOT_USED));
    return own.length === 0 ? [] : [text(own.map(textOf))];
  };
  const isMade = ({ name }: Field) => flags.has(name);
  const isOpen = ({ name, field }: Field) => !flags.has(name) && !field.required;
  // An empty choice or sum of a cover in the specification can mean that the client does not want the cover, so it is no doubt.
  const isPrice = ({ name }: Field) => priced.get(name) === "price" || (priced.has(name) && suggested.has(name));
  return {
    set: flags.size === 0 ? set : withFlags(set, flags),
    lines,
    notes: [
      ...noteOf(decisionQuestionsText.required, (one, { uses }) => isMade(one) && (uses.has("decline") || uses.has("refer"))),
      ...noteOf(decisionQuestionsText.requiredForPrice, (one) => isMade(one) && isPrice(one)),
      ...noteOf(decisionQuestionsText.optional, (one, { empty }) => isOpen(one) && empty.has("rule")),
      ...noteOf(decisionQuestionsText.optionalForEndorsement, (one, { empty }) => isOpen(one) && endorsed.has(one.name) && empty.size === 0),
      ...noteOf(decisionQuestionsText.optionalForTotal, (one, { empty }) => isOpen(one) && empty.has("total")),
      ...noteOf(decisionQuestionsText.optionalForPrice, (one) => isOpen(one) && isPrice(one)),
    ],
  };
}

// The last step, after the rating. rules has the rules of the specification and the referrals of the rating. The rating never reads this set, so
// a question cannot take away the reason that made it required, and no new call starts. The notes are here only, so each one has all the
// questions. A question that the rules of the specification use is already required in the set of the rating (rulesParts).
export function settledPart(part: AddPart, input: Omit<Input, "set">): AddPart {
  return (build) => {
    const made = part(build);
    const { set, notes } = decisionQuestions({ ...input, set: made.set ?? build.set });
    return { ...made, set, notes: [...(made.notes ?? []), ...notes] };
  };
}
