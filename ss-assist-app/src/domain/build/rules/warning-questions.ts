import type { QuestionSet } from "../../question-set/types";
import { parseControlType } from "../../question-set/control-types";
import { checksOf, newFailures } from "../spec-build";
import { controlsOf, recordsOf, withConditions, type AskedCondition, type Control, type TestedAnswer } from "../spec-conditions";
import { addField, nameFor } from "../spec-suggest";
import { plainWords } from "../spec-texts";
import type { CheckedResult, ResultTest, RuleTest } from "./result";

// The question of each accepted warning of a specification (slice 18 Task 13). The broker sees it when the condition of the warning is
// true, and must answer it. The text of the warning is the text of the question.
//
// The questions are never a part of SpecBuild, as the accepted suggestions of spec-suggest.ts are not. withWarnings puts them on the
// finished set each time. There are three reasons:
// - The compare of slice 11 would call such a question invented, and the correction would remove it.
// - The correction does not read a trigger with two conditions (spec-correct.ts).
// - A question goes away with the choice of the person, and the other changes of the set stay.
// So the match and the review also use the set with no warnings.
//
// The place of a question:
// - A warning that reads a table goes in that table, so that each row reads its own answers.
// - Another warning goes on the page of its first answer. A page with a trigger is no place for it: when that page hides, SchemeServe
//   still asks for a question that has its own trigger, so the broker could not continue
//   (SchemeServe.QuoteApi/BLL/InternalValidationServiceDataProcessor.cs:325-350, :390-414).
// - A question shows only on the quote types on which its answers show.
// So one warning can give more than one question. When one condition of it cannot be built, the warning gives none, because the other
// questions alone would lose cases with no notice.

// details: a text box. confirm: a tick.
export type WarningAnswer = "details" | "confirm";

// result is a checked warning. id is the id of the item of the review.
export type AcceptedWarning = { id: string; result: CheckedResult; answer: WarningAnswer };
// name is the form name, or "<table>_<column>". page is null for a column.
export type WarningQuestion = { id: string; name: string; table: string | null; page: string | null; controlType: string };
export type WithWarnings = { set: QuestionSet; added: WarningQuestion[]; notAdded: { id: string; reason: string }[] };

export const WARNING_REASON = {
  // SchemeServe.QuoteApi/BLL/MultiRowIterator.cs:130-142: a table that comes from the API has no answer with its number of rows.
  count: (table: string) => `SchemeServe does not always store the number of rows of ${table} as an answer, so a question cannot depend on it.`,
  // SchemeServe.QuoteApi/BLL/RuleEvaluationService.cs:23-86: a trigger tests one answer at a time.
  total: (name: string) => `A question can depend on the answers of one row only, and not on the total of ${name}.`,
  asked: (text: string) => `The question set already has the question "${text}".`,
  hiddenPage: "SchemeServe can hide the page of the answer. It would then still ask for the question, and the broker could not continue.",
  quoteTypes: "The questions of the condition never show on the same type of quote.",
  refused: "SchemeServe does not accept the question of this warning.",
} as const;

// A word that asks for facts. It must start an instruction, because "check claims details" asks for no text.
const ASKS_FACTS = /(^|[.;:,]\s*|\b(please|and|or|then|also|must|to)\s+)(provide|describe|explain|state|specify|give|enter|supply|list|tell|advise|note|record|add)\b/i;
const IS_CONFIRM = /\bconfirm\b(.*)/is;
// "confirm X is Y" has an answer of yes. "confirm the condition and the age" has not.
const HAS_VERB = /\b(that|is|are|was|were|has|have|had|will|can|does|do|meets?|compl(y|ies)|remains?)\b/i;

// The kind of answer that the words of a warning need. The person can change it.
export function answerFor(text: string): WarningAnswer {
  if (ASKS_FACTS.test(text) || text.includes("?")) return "details";
  const confirmed = IS_CONFIRM.exec(text);
  return confirmed !== null && !HAS_VERB.test(confirmed[1]!) ? "details" : "confirm";
}

const TEST_OF: Readonly<Partial<Record<RuleTest["operator"], ResultTest>>> = {
  Equal_To: "is",
  Not_Equal_To: "is-not",
  Greater_Than: "more-than",
  Greater_Than_Or_EqualTo: "at-least",
  Less_Than: "less-than",
  Less_Than_Or_Equal_To: "at-most",
};
const nameOf = ({ question, column }: RuleTest) => (column === null ? question : `${question}_${column}`);

// The conditions of one rule. result.ts gives one test for each excluded answer, and spec-conditions.ts adds its own test for an empty
// answer.
function testedIn(rule: readonly RuleTest[]): TestedAnswer[] {
  const tested: TestedAnswer[] = [];
  for (const one of rule) {
    if (one.testValue === "") continue;
    const [question, test] = [nameOf(one), TEST_OF[one.operator]!];
    const same = test === "is-not" ? tested.find((other) => other.question === question && other.test === test) : undefined;
    if (same === undefined) tested.push({ question, test, answers: [one.testValue === "checked" ? "ticked" : one.testValue] });
    else same.answers.push(one.testValue);
  }
  return tested;
}

// page is null when SchemeServe can hide each page that the question could go on.
type Place = { table: string | null; page: string | null; shows: boolean[]; rules: TestedAnswer[][] };

// The places of the questions, each with the rules that show it.
function placesOf(rules: readonly RuleTest[][], set: QuestionSet, controls: readonly Control[]): Place[] {
  const withTrigger = new Set(set.pageTriggers.map(({ pageName }) => pageName));
  const places = new Map<string, Place>();
  for (const rule of rules) {
    const read = rule.flatMap((test) => controls.find(({ name }) => name === nameOf(test)) ?? []);
    const table = rule.find(({ column }) => column !== null)?.question ?? null;
    const pages = read.filter((control) => table === null || control.table?.formName === table).map(({ page }) => page.questionPageId);
    const page = pages.find((id) => !withTrigger.has(id)) ?? null;
    const shows = [0, 1, 2].map((type) => read.every((control) => control.shows[type]));
    const key = JSON.stringify([table, shows]);
    const place = places.get(key) ?? { table, page, shows, rules: [] };
    place.page ??= page;
    place.rules.push(testedIn(rule));
    places.set(key, place);
  }
  return [...places.values()];
}

// The set with the questions of one warning, or why it has none. first is the set with no warnings.
function addWarning(set: QuestionSet, first: QuestionSet, { id, result: { rules, reason, unitId }, answer }: AcceptedWarning): { set: QuestionSet; added: WarningQuestion[] } | { reason: string } {
  const text = reason ?? "";
  const measured = rules.flat().find(({ measure }) => measure !== "answer");
  if (measured !== undefined) return { reason: measured.measure === "row-count" ? WARNING_REASON.count(measured.question) : WARNING_REASON.total(nameOf(measured)) };
  const controls = controlsOf(first);
  let current = set;
  const added: WarningQuestion[] = [];
  const conditions: AskedCondition[] = [];
  for (const { table, page: ofAnswer, shows, rules: own } of placesOf(rules, first, controls)) {
    if (!shows.includes(true)) return { reason: WARNING_REASON.quoteTypes };
    if (ofAnswer === null) return { reason: WARNING_REASON.hiddenPage };
    const page = table === null ? ofAnswer : null;
    const same = controls.find((control) => (control.table?.formName ?? null) === table && plainWords(control.field.text ?? "") === plainWords(text));
    if (same !== undefined) return { reason: WARNING_REASON.asked(same.field.text ?? "") };
    // SchemeServe permits no tick box in a TableControl.
    const isInTable = parseControlType(controls.find(({ name }) => name === table)?.field.controlType ?? null) === "TableControl";
    const controlType = answer === "confirm" && !isInTable ? "CheckBox" : "TextArea";
    const base = `Warning${nameFor({ text: text.replace(/\bplease\b/gi, ""), type: "TextArea" })}`;
    const field = { controlType, text, required: true, options: [], showOnFirstPremiumQuote: shows[0]!, showOnMtaQuote: shows[1]!, showOnRenewalQuote: shows[2]! };
    const next = addField(current, { base, field, table, page, sectionId: unitId });
    if (next === null) return { reason: WARNING_REASON.refused };
    current = next.set;
    added.push({ id, name: next.name, table, page, controlType });
    conditions.push(...own.map(([one, ...and]) => ({ target: next.name, hasTarget: true, required: true, ...one!, ...(and.length === 0 ? {} : { and }) })));
  }
  // A question with a condition that is not built always shows. So the warning is only in the set when all of them are built.
  const sections = [{ sectionId: unitId, conditions }];
  const wrong = recordsOf(current, sections).find((record) => record.state === "not-built");
  if (conditions.length === 0 || wrong !== undefined) return { reason: wrong?.state === "not-built" ? wrong.reason : WARNING_REASON.refused };
  const withTriggers = withConditions(current, sections);
  return newFailures(checksOf(set, {}), checksOf(withTriggers, {})).length > 0 ? { reason: WARNING_REASON.refused } : { set: withTriggers, added };
}

// The set with the questions of the accepted warnings. It never changes the input. With no question to add, the result has the same set
// object.
export function withWarnings(set: QuestionSet, warnings: readonly AcceptedWarning[]): WithWarnings {
  return warnings.reduce<WithWarnings>(
    (sofar, warning) => {
      const next = addWarning(sofar.set, set, warning);
      return "reason" in next ? { ...sofar, notAdded: [...sofar.notAdded, { id: warning.id, reason: next.reason }] } : { ...sofar, set: next.set, added: [...sofar.added, ...next.added] };
    },
    { set, added: [], notAdded: [] },
  );
}
