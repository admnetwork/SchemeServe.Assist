import type { QuestionSet } from "../../question-set/types";
import { parseControlType } from "../../question-set/control-types";
import { checksOf, newFailures } from "../spec-build";
import { CONDITION_REASON, controlsOf, recordsOf, testedAnswers, withConditions, type AskedCondition, type Control, type TestedAnswer } from "../spec-conditions";
import { addField, nameFor } from "../spec-suggest";
import { plainWords } from "../spec-texts";
import { isDateMeasure, type CheckedResult, type ResultTest, type RuleTest } from "./result";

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
// isRequired is false for a question that SchemeServe would also ask in a table with no row (withConditions in spec-conditions.ts).
export type WarningQuestion = { id: string; name: string; table: string | null; page: string | null; controlType: string; isRequired: boolean };
export type WithWarnings = { set: QuestionSet; added: WarningQuestion[]; notAdded: { id: string; reason: string }[] };

// The form name that the question of a warning starts with. A number can follow it, when the name is in use.
export const warningName = (text: string): string => `Warning${nameFor({ text: text.replace(/\bplease\b/gi, ""), type: "TextArea" })}`;

// SchemeServe prints a TableControl as a whole, and it leaves out only a column with this setting. The question of a warning is a prompt
// for the broker, so the client must not see it in a document.
const keptOut = (set: QuestionSet, table: string, name: string): QuestionSet => ({
  ...set,
  questionPages: set.questionPages.map((page) => ({ ...page, questions: page.questions.map((question) => (question.formName === table ? { ...question, columns: question.columns.map((column) => (`${table}_${column.formName}` === name ? { ...column, excludeOnDocuments: true } : column)) } : question)) })),
});

export const WARNING_REASON = {
  // One entry of the warning cannot be built, and the others can.
  part: (cause: string) => `One part of this warning cannot start a question, so Assist does not build the warning. ${cause}`,
  noOther: (text: string) => `The condition excludes each answer of "${text}".`,
  sameName: (text: string) => `A column of a table has the same name as the question "${text}" in SchemeServe. SchemeServe would test that column.`,
  // SchemeServe.QuoteApi/BLL/MultiRowIterator.cs:130-142: a table that comes from the API has no answer with its number of rows.
  count: (table: string) => `SchemeServe does not always store the number of rows of "${table}" as an answer, so a question cannot depend on it.`,
  // SchemeServe.QuoteApi/BLL/RuleEvaluationService.cs:23-86: a trigger tests one answer at a time.
  period: (text: string) => `Assist cannot show a question from an age or a period. It can only use an answer, and "${text}" is a date.`,
  total: (text: string) => `A question can depend on the answers of one row only, and not on the total of "${text}".`,
  asked: (text: string) => `The question set already has the question "${text}".`,
  hiddenPage: "SchemeServe can hide the page of the answer. It would then still ask for the question, and the broker could not continue.",
  quoteTypes: "The questions of the condition never show on the same type of quote.",
  refused: "SchemeServe does not accept the question of this warning.",
} as const;

// The words of a warning that ask for facts. The rule is our own, and it uses general words only. A verb counts at the start of an
// instruction, because "the broker did provide details" asks for nothing.
const STARTS = String.raw`(?:^|[.;:,]\s*|\b(?:please|and|or|then|also|must)\s+)`;
const ASKS_FACTS = new RegExp(`${STARTS}(?:provide|describe|explain|specify|give|enter|tell|advise|identify)\\b`, "i");
// These words are also nouns, as in "State aid rules apply". As an instruction, they have a word such as "the" after them.
const ASKS_WITH_NOUN = new RegExp(`${STARTS}(?:state|list|record|supply|outline|detail|report|name)\\s+(?:the|a|an|any|all|each|every|your|its|their|which|what|who|when|where|why|how|whether|if)\\b`, "i");
// The words of one sentence after "confirm".
const CONFIRMED = /\bconfirm\b([^.;]*)/i;
const ASKS_WHICH = /^\s*(whether|if|who|whom|whose|which|what|when|where|why|how)\b/i;
// "confirm the date the roof was replaced" asks for a date, and "confirm the date is correct" does not.
const ASKS_VALUE = /^\s*(the\s+|a\s+|an\s+|your\s+|its\s+|their\s+)?([\w-]+\s+)?(date|number|name|amount|value|age|year|type|address|reason|percentage)s?\b(?!\s+(is|are|was|were|has|have)\b)/i;
// "confirm X is Y" has an answer of yes. "confirm the condition and the age" has not.
const HAS_STATEMENT = /^\s*that\b|\b(is|are|was|were|has|have|had|will|can|does|do|meets?|compl(y|ies)|remains?)\b/i;

// The kind of answer that the words of a warning need. The person can change it.
export function answerFor(text: string): WarningAnswer {
  if (text.includes("?") || ASKS_FACTS.test(text) || ASKS_WITH_NOUN.test(text)) return "details";
  const confirmed = CONFIRMED.exec(text)?.[1];
  if (confirmed === undefined) return "confirm";
  return ASKS_WHICH.test(confirmed) || ASKS_VALUE.test(confirmed) || !HAS_STATEMENT.test(confirmed) ? "details" : "confirm";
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
export function testedIn(rule: readonly RuleTest[]): TestedAnswer[] {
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
  const controls = controlsOf(first);
  const textOf = (name: string) => controls.find((control) => control.name === name)?.field.text?.trim() || "a question with no text";
  // The cause, with the note that one part stops the whole warning when another part has no fault.
  const because = (cause: string, isPart: boolean) => ({ reason: isPart ? WARNING_REASON.part(cause) : cause });
  const isMeasured = ({ measure }: RuleTest) => measure !== "answer";
  const measured = rules.flat().find(isMeasured);
  if (measured !== undefined && isDateMeasure(measured.measure)) return because(WARNING_REASON.period(textOf(nameOf(measured))), rules.some((rule) => !rule.some(isMeasured)));
  if (measured !== undefined) return because(measured.measure === "row-count" ? WARNING_REASON.count(textOf(measured.question)) : WARNING_REASON.total(textOf(nameOf(measured))), rules.some((rule) => !rule.some(isMeasured)));
  let current = set;
  const added: WarningQuestion[] = [];
  const conditions: AskedCondition[] = [];
  const places = placesOf(rules, first, controls);
  for (const { table, page: ofAnswer, shows, rules: own } of places) {
    if (!shows.includes(true)) return because(WARNING_REASON.quoteTypes, places.length > 1);
    if (ofAnswer === null) return because(WARNING_REASON.hiddenPage, places.length > 1);
    const page = table === null ? ofAnswer : null;
    const same = controls.find((control) => (control.table?.formName ?? null) === table && plainWords(control.field.text ?? "") === plainWords(text));
    if (same !== undefined) return { reason: WARNING_REASON.asked(same.field.text ?? "") };
    // A TableControl has no tick box. The editor does not offer it (../SchemeServe.Frontend.Mono/apps/questionseteditor/src/data/index.js:703-706,
    // tableChildControlTypes), and Core does not list it (PERMITTED_TABLE_CHILDREN in control-types.ts).
    const isInTable = parseControlType(controls.find(({ name }) => name === table)?.field.controlType ?? null) === "TableControl";
    const controlType = answer === "confirm" && !isInTable ? "CheckBox" : "TextArea";
    const base = warningName(text);
    const field = { controlType, text, required: true, options: [], showOnFirstPremiumQuote: shows[0]!, showOnMtaQuote: shows[1]!, showOnRenewalQuote: shows[2]! };
    const next = addField(current, { base, field, table, page, sectionId: unitId });
    if (next === null) return { reason: WARNING_REASON.refused };
    current = isInTable && table !== null ? keptOut(next.set, table, next.name) : next.set;
    added.push({ id, name: next.name, table, page, controlType, isRequired: true });
    conditions.push(...own.map(([one, ...and]) => ({ target: next.name, hasTarget: true, required: true, ...one!, and })));
  }
  // A question with a condition that is not built always shows. So the warning is only in the set when all of them are built.
  const sections = [{ sectionId: unitId, conditions }];
  if (conditions.length === 0) return { reason: WARNING_REASON.refused };
  const records = recordsOf(current, sections);
  const wrong = records.flatMap((record) => (record.state === "not-built" ? [record] : []));
  // The other conditions of the same question have the reason "other", which only points to the cause.
  const isOther = ({ reason: why, target }: (typeof wrong)[number]) => why === CONDITION_REASON.other(target);
  const cause = wrong.find((record) => !isOther(record)) ?? wrong[0];
  if (cause !== undefined) {
    const named = testedAnswers(cause).flatMap(({ question: name }) => (cause.reason === CONDITION_REASON.noOther(name) ? [WARNING_REASON.noOther(textOf(name))] : cause.reason === CONDITION_REASON.sameName(name) ? [WARNING_REASON.sameName(textOf(name))] : []));
    return because(named[0] ?? cause.reason, records.some((record) => record.state === "built") || wrong.some(isOther));
  }
  const withTriggers = withConditions(current, sections);
  const built = new Map(controlsOf(withTriggers).map(({ name, field }) => [name, field.required]));
  return newFailures(checksOf(set, {}), checksOf(withTriggers, {})).length > 0 ? { reason: WARNING_REASON.refused } : { set: withTriggers, added: added.map((one) => ({ ...one, isRequired: built.get(one.name) ?? false })) };
}

// The number of questions on a page, with the ones in a table of the page.
export function countOnPage({ questionPages }: QuestionSet, added: readonly WarningQuestion[], pageId: string | null): number {
  const tables = new Set(questionPages.filter(({ questionPageId }) => questionPageId === pageId).flatMap(({ questions }) => questions.map(({ formName }) => formName)));
  return added.filter(({ table, page }) => (table === null ? page !== null && page === pageId : tables.has(table))).length;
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
