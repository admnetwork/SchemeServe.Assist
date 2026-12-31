import { parseControlType } from "../../question-set/control-types";
import type { Question, QuestionSet, TableColumn } from "../../question-set/types";
import type { PricedQuestions } from "../ratings/priced-questions";
import { controlsOf, recordsOf, type ConditionsOfSection, type TestedAnswer, type TriggerTest } from "../spec-conditions";
import { nameOf, waitsFor } from "./cover-condition";
import { conditionsOf } from "./cover-shown";
import type { RuleSource } from "./record";
import { shownWhen } from "./shown-when";
import { testedIn } from "./warning-questions";

// Facts about a question of the pages that a decline, a referral, or a price reads (slice 18). decision-questions.ts has the rule.

// True when an answer itself says that the client wants a cover, such as a limit with no answer for "no cover". A required setting would then
// make each client take the cover. There are two signs: the rating takes the answer as the choice or the sum of a cover, or each answer of
// the list shows another question. A yes/no question has an answer for "no".
export function showsCoverWanted(set: QuestionSet, name: string, field: Question | TableColumn, priced: PricedQuestions): boolean {
  if (parseControlType(field.controlType) === "YesNo") return false;
  if (priced.get(name) === "cover") return true;
  const options = field.options ?? [];
  if (options.length === 0) return false;
  return shownWhen(set).some(({ action, anyOf, name: target }) => {
    if (action !== "show" || target === name) return false;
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
export type WhenItMatters = { section: ConditionsOfSection; text: string };
type Result = RuleSource["result"];
const WORDS: Readonly<Record<TriggerTest, string>> = { is: "is", "is-not": "is not", "more-than": "is more than", "at-least": "is at least", "less-than": "is less than", "at-most": "is at most" };

// open: the questions that wait for a choice. Their answer can be empty, so they cannot control another question.
export function whenItMatters(set: QuestionSet, name: string, results: readonly Result[], open: ReadonlySet<string>): WhenItMatters | undefined {
  // The question of a warning has the text of the warning. Its condition is a rule in results, so the ways below have it.
  const warnings = new Set(results.flatMap(({ kind, reason }) => (kind === "warning" && reason !== null ? [reason] : [])));
  const ofWarnings = new Set(controlsOf(set).flatMap((one) => (warnings.has(one.field.text ?? "") ? [one.name] : [])));
  // Its own condition stays as it is, and a question that its answer shows must not go away.
  if (conditionsOf(set, name).length > 0 || shownWhen(set).some((one) => !ofWarnings.has(one.name) && one.anyOf.flat().some(({ question }) => question === name))) return undefined;
  const ways = results.flatMap(({ rules }) => rules).filter((tests) => tests.some((one) => one.measure !== "row-count" && nameOf(one) === name));
  if (ways.length === 0) return undefined;
  const sectionOf = (all: readonly (readonly TestedAnswer[])[]): ConditionsOfSection => ({ sectionId: "matters", conditions: all.map(([first, ...and]) => ({ ...first!, and, target: name, hasTarget: true, required: true })) });
  const isBuilt = (all: readonly (readonly TestedAnswer[])[]) => recordsOf(set, [sectionOf(all)]).every(({ state }) => state === "built");
  const pageOf = (question: string) => set.questionPages.findIndex(({ questions }) => questions.some(({ formName, columns }) => formName === question || columns.some((column) => `${formName ?? ""}_${column.formName ?? ""}` === question)));
  const canControl = (question: string) => question !== name && !open.has(question) && pageOf(question) !== -1 && pageOf(question) <= pageOf(name) && !waitsFor(set, question, name);
  const texts = new Map(set.questionPages.flatMap(({ questions }) => questions.map(({ formName, text }) => [formName ?? "", text ?? formName ?? ""] as const)));
  const found = new Map<string, TestedAnswer[]>();
  for (const tests of ways) {
    const own = testedIn(tests.filter(({ measure, question, column }) => measure === "answer" && column === null && canControl(question))).filter((one) => isBuilt([[one]]));
    if (own.length === 0) return undefined;
    found.set(own.map(({ question, test, answers }) => `"${texts.get(question) ?? question}" ${WORDS[test]} ${answers.join(" or ")}`).join(" and "), own);
  }
  const all = [...found.values()];
  return isBuilt(all) ? { section: sectionOf(all), text: [...found.keys()].join(", or ") } : undefined;
}
