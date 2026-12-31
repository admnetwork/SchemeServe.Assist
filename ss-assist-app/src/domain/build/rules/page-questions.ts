import { parseControlType } from "../../question-set/control-types";
import type { Question, QuestionSet, TableColumn } from "../../question-set/types";
import type { PricedQuestions } from "../ratings/priced-questions";
import { controlsOf, recordsOf, type ConditionsOfSection, type TestedAnswer, type TriggerTest } from "../spec-conditions";
import { nameOf, waitsFor } from "./cover-condition";
import { conditionsOf, testsCover, type CoverChoice } from "./cover-shown";
import type { RuleSource } from "./record";
import { shownWhen, type ShownWhen } from "./shown-when";
import { testedIn } from "./warning-questions";

// Facts about a question of the pages that a decline, a referral, or a price reads (slice 18). decision-questions.ts has the rule.

// True when the rating takes the answer as the choice or the sum of a cover, such as a limit with no answer for "no cover". A required setting
// would then make each client take the cover. A yes/no question has an answer for "no".
export const isCoverOfRating = (name: string, field: Question | TableColumn, priced: PricedQuestions): boolean => priced.get(name) === "cover" && parseControlType(field.controlType) !== "YesNo";

// The questions of the warnings in the set. Such a question has the text of its warning. The set of the page does not have them, and the set of
// the bundle does, so they must not change a decision.
function warningNames(set: QuestionSet, results: readonly Result[]): Set<string> {
  const texts = new Set(results.flatMap(({ kind, reason }) => (kind === "warning" && reason !== null ? [reason] : [])));
  return new Set(controlsOf(set).flatMap((one) => (texts.has(one.field.text ?? "") ? [one.name] : [])));
}

// True when each answer of a list shows another question. The answer can then mean that the client wants a cover. It is no proof, so the person
// decides. The question of a warning is no such question.
export function eachAnswerShows(set: QuestionSet, name: string, field: Question | TableColumn, results: readonly Result[]): boolean {
  if (parseControlType(field.controlType) === "YesNo") return false;
  const options = field.options ?? [];
  if (options.length === 0) return false;
  const ofWarnings = warningNames(set, results);
  return shownWhen(set).some(({ action, anyOf, name: target }) => {
    if (action !== "show" || target === name || ofWarnings.has(target)) return false;
    const answers = new Set(anyOf.flatMap((tests) => (tests.length === 1 && tests[0]!.question === name && tests[0]!.test === "is" ? [tests[0]!.answer.toLowerCase()] : [])));
    return options.every(({ key, value }) => [key, value].some((one) => typeof one === "string" && answers.has(one.toLowerCase())));
  });
}

// True when only an answer in the same row can show the column. The row of an empty list has no answer, so Core does not check the column there.
export function isShownByRow(set: QuestionSet, name: string, table: Question): boolean {
  return conditionsOf(set, name).some((one) => one.name === name && one.action === "show" && one.anyOf.every((tests) => tests.some(({ question, test }) => question.startsWith(`${table.formName ?? ""}_`) && (test === "is" || test === "more-than"))));
}

// The condition for "Ask it only when it matters". A rule such as "the main trade is X and the column is No" reads the column only when the
// main trade is X. So the other tests of the rule are the condition of the question.
//
// Core can show a column for the answer of a question of another page, and it does not check a hidden column. Contract at 8274e3ec7 and
// e08358c00 of ../SchemeServe.Core, with IVS and RES as in spec-conditions.ts:
// - The trigger of a column runs for each row (IVS:188-215). A test of a question outside the table reads that question with no row (RES:37-81).
// - The required check runs for each row too (IVS:52-68), and only when that cell is visible (IVS:421).
//
// The condition can show the question too often, and never too seldom, because a hidden question stops the rule. So a test that code cannot
// use goes out, and a rule with no other test gives no condition. Code uses only an answer of a question outside a table: two tests on
// the rows of a table can be true in two different rows.
//
// covers: the answers that take the covers whose prices read the question. Each one is a condition too, also when it is in the row, because the
// price of a row reads that row. A rule that tests such an answer has no other condition.
// isAlone: only the covers count. The rules that read the question do not start for another client, so the person must decide it.
// isInRow: each condition needs an answer in the row of the question. Core then does not check the first row of an empty list.
export type WhenItMatters = { section: ConditionsOfSection; text: string; isOfCover: boolean; isInRow: boolean };
export type MattersInput = { set: QuestionSet; name: string; results: readonly Result[]; open: ReadonlySet<string>; covers?: readonly CoverChoice[]; isAlone?: boolean };
type Result = RuleSource["result"];
const WORDS: Readonly<Record<TriggerTest, string>> = { is: "is", "is-not": "is not", "more-than": "is more than", "at-least": "is at least", "less-than": "is less than", "at-most": "is at most" };

// The words of each question. With the same words two times, the page is there too, and then the name.
function wordsOf(set: QuestionSet): Map<string, string> {
  const all = set.questionPages.flatMap(({ pageTitle, questions }) =>
    questions.flatMap(({ formName, text, columns }) => [{ name: formName ?? "", text: text ?? formName ?? "", page: pageTitle ?? "" }, ...columns.map((column) => ({ name: `${formName ?? ""}_${column.formName ?? ""}`, text: column.text ?? column.formName ?? "", page: pageTitle ?? "" }))]),
  );
  const count = (key: (one: (typeof all)[number]) => string) => all.reduce((sofar, one) => sofar.set(key(one), (sofar.get(key(one)) ?? 0) + 1), new Map<string, number>());
  const [texts, places] = [count(({ text }) => text), count(({ text, page }) => JSON.stringify([text, page]))];
  return new Map(all.map(({ name, text, page }) => [name, texts.get(text) === 1 ? `"${text}"` : places.get(JSON.stringify([text, page])) === 1 ? `"${text}" on the page "${page}"` : `"${text}" (${name})`]));
}

// open: the questions that wait for a choice. Their answer can be empty, so they cannot control another question.
export function whenItMatters({ set, name, results, open, covers = [], isAlone = false }: MattersInput): WhenItMatters | undefined {
  // The condition of the question of a warning is a rule in results, so the ways below have it.
  const ofWarnings = warningNames(set, results);
  const isRead = (tests: ShownWhen["anyOf"][number]) => tests.some(({ question }) => question === name) && !tests.some((one) => covers.some((cover) => testsCover(one, cover)));
  // Its own condition stays as it is, and a question that its answer shows must not go away.
  if (conditionsOf(set, name).length > 0 || shownWhen(set).some((one) => !ofWarnings.has(one.name) && one.anyOf.some(isRead))) return undefined;
  const isForCover = (one: Result["rules"][number][number]) => one.operator === "Equal_To" && covers.some(({ question, answer }) => nameOf(one) === question && one.testValue.toLowerCase() === answer.toLowerCase());
  const ways = isAlone ? [] : results.flatMap(({ rules }) => rules).filter((tests) => tests.some((one) => one.measure !== "row-count" && nameOf(one) === name) && !tests.some(isForCover));
  const sectionOf = (all: readonly (readonly TestedAnswer[])[]): ConditionsOfSection => ({ sectionId: "matters", conditions: all.map(([first, ...and]) => ({ ...first!, and, target: name, hasTarget: true, required: true })) });
  const isBuilt = (all: readonly (readonly TestedAnswer[])[]) => recordsOf(set, [sectionOf(all)]).every(({ state }) => state === "built");
  const pageOf = (question: string) => set.questionPages.findIndex(({ questions }) => questions.some(({ formName, columns }) => formName === question || columns.some((column) => `${formName ?? ""}_${column.formName ?? ""}` === question)));
  const canControl = (question: string) => question !== name && pageOf(question) !== -1 && pageOf(question) <= pageOf(name) && !waitsFor(set, question, name);
  if (!covers.every(({ question }) => canControl(question))) return undefined;
  const ofCovers = covers.map(({ question, answer }): TestedAnswer[] => [{ question, test: "is", answers: [answer === "checked" ? "ticked" : answer] }]);
  const ofRules = ways.map((tests) => testedIn(tests.filter(({ measure, question, column }) => measure === "answer" && column === null && !open.has(question) && canControl(question))).filter((one) => isBuilt([[one]])));
  if (ofRules.some((own) => own.length === 0)) return undefined;
  // The key is the tests, because two questions can have the same words.
  const all = [...new Map([...ofCovers, ...ofRules].map((own) => [JSON.stringify(own), own])).values()];
  if (all.length === 0 || !isBuilt(all)) return undefined;
  const words = wordsOf(set);
  const table = controlsOf(set).find((one) => one.name === name)?.table?.formName;
  return {
    section: sectionOf(all),
    text: all.map((own) => own.map(({ question, test, answers }) => `${words.get(question) ?? question} ${WORDS[test]} ${answers.join(" or ")}`).join(" and ")).join(", or "),
    isOfCover: ofRules.length === 0,
    isInRow: table !== undefined && table !== null && all.every((own) => own.some(({ question, test }) => question.startsWith(`${table}_`) && (test === "is" || test === "more-than"))),
  };
}
