// When a question of a built set shows. The scorer tries the answers of each question that a trigger tests, and
// questionsInPlay (src/domain/ingest/in-play.ts), the port of Core's check, tells what shows. So any form of a trigger
// with the same effect gives the same result.
//
// Two differences from questionsInPlay, because the scorer asks what a person sees:
// - A question on a hidden page is hidden. In Core, a question whose own trigger is true stays in play there
//   (SchemeServe.QuoteApi/BLL/InternalValidationServiceDataProcessor.cs:325-343 at 8274e3ec7: a question trigger has no page).
// - An answer to a question that is hidden does not count, because a person cannot give it.

import { questionsInPlay } from "../../src/domain/ingest/in-play";
import { quoteScope, type QuoteType } from "../../src/domain/ingest/set-behaviour";
import { newQuestion } from "../../src/domain/change/apply";
import { isMultiRow, parseControlType } from "../../src/domain/question-set/control-types";
import type { Question, QuestionPage, QuestionSet, Rule, TableColumn } from "../../src/domain/question-set/types";

// A question or a column of a set, with its place.
export type Entry = { page: QuestionPage; parent: Question | null; own: Question | TableColumn };

export function fullName({ parent, own }: Entry): string {
  return parent === null ? (own.formName ?? "") : `${parent.formName ?? ""}_${own.formName ?? ""}`;
}

export function entriesOf(set: QuestionSet): Entry[] {
  return set.questionPages.flatMap((page) => page.questions.flatMap((own): Entry[] => [{ page, parent: null, own }, ...own.columns.map((column) => ({ page, parent: own, own: column }))]));
}

// One choice of a list. Core sends value as the answer, and it compares a rule with value
// (SchemeServe.QuoteApi/DAL/ValidationData.cs:366 at 8274e3ec7). label is the key of the JSON and the Text of the XML
// (SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:687 and :1083-1084).
export type Choice = { label: string; value: string };

// The choices of a question, or null when the person enters text.
export function choicesOf({ own }: Entry): Choice[] | null {
  const type = parseControlType(own.controlType);
  if (type === "YesNo" || type === "YesNoDropDown") return ["Yes", "No"].map((value) => ({ label: value, value }));
  if (type !== "DropDown" && type !== "Radio") return null;
  return (own.options ?? []).map(({ key, value }) => ({ label: key ?? "", value: value ?? "" }));
}

// failed: the question shows, or does not show, in a wrong case. hides: it does not show when it must. not-judged: the
// scorer cannot tell.
export type ShownProblem = { state: "failed" | "not-judged"; why: string; hides: boolean };

// The questions that control the entry, and the answers that show it. With no control, the entry must always show. With
// optional, the entry can show for these answers, and it does not have to.
// tries has more answers to try, such as the two sides of a limit.
export type Control = { entry: Entry; shows: (answer: string) => boolean; optional?: boolean; tries?: readonly string[] };

// The reason of a question that must have a condition and has none.
export const NO_CONDITION = "It has no condition.";
// The reasons of a question that a person never sees before the quote.
export const NEVER_SHOWN: readonly string[] = ["No answer that a person can give shows it.", "It is on a page that shows after the quote."];

const QUOTE_TYPES: readonly QuoteType[] = ["FirstPremium", "Adjustment", "Renewal"];
// An answer that is not a choice and that no rule names.
const OTHER_ANSWER = "(another answer)";
const MAX_COMBINATIONS = 5_000;
const TEXT_TESTS: readonly Rule["testType"][] = ["EQUAL", "NOT_EQUAL", "CONTAINS", "NOT_CONTAINS", "MULTI_CONTAINS"];

const failed = (why: string, hides: boolean): ShownProblem => ({ state: "failed", why, hides });
const notJudged = (why: string): ShownProblem => ({ state: "not-judged", why, hides: false });

// The answers of a question that enters text, which can change the result of the rule. Null when code cannot know them.
function typedAnswers({ testType, testValueType, testValue }: Rule): string[] | null {
  const value = testValue ?? "";
  if (testValueType === "String" && TEXT_TESTS.includes(testType)) return testType === "MULTI_CONTAINS" ? value.split("|") : [value];
  const number = Number(value);
  if (testValueType === "Decimal" && value.trim() !== "" && Number.isFinite(number)) return [number - 1, number, number + 1].map(String);
  return null;
}

// One answer to try: a question of the policy, or one row of a column.
type Cell = { entry: Entry; row: string; name: string };

// With needsAll, the entry must show only when each control has an answer that shows it. Without it, one control is sufficient.
export type Play = { problemOf: (entry: Entry, controls: readonly Control[], needsAll?: boolean) => ShownProblem | null };

// entries is entriesOf(set).
export function playOf(set: QuestionSet, entries: readonly Entry[]): Play {
  // A question with no trigger on each page shows if the page shows.
  const markOf = (page: QuestionPage) => `E4PageMark${set.questionPages.indexOf(page)}`;
  const marked: QuestionSet = {
    ...set,
    questionPages: set.questionPages.map((page) => ({ ...page, questions: [...page.questions, newQuestion({ formName: markOf(page), text: "Mark", controlType: "Text", required: false, options: [] })] })),
  };
  const scopes = new Map(QUOTE_TYPES.map((type) => [type, quoteScope(marked, type)] as const));
  const results = new Map<string, { shown: Set<string>; unknown: Set<string>; reasons: string[] }>();
  const run = (quoteType: QuoteType, answers: Record<string, string>) => {
    const key = JSON.stringify([quoteType, answers]);
    const saved = results.get(key);
    if (saved !== undefined) return saved;
    const { questions, unknown, issues } = questionsInPlay(marked, answers, quoteType, { now: new Date(0) });
    const result = { shown: new Set(questions.map(({ name }) => name)), unknown: new Set(unknown.map(({ name }) => name)), reasons: issues.map((issue) => ("reason" in issue ? issue.reason : `SchemeServe refuses the triggers of the set: ${issue.kind}.`)) };
    results.set(key, result);
    return result;
  };

  // The question that a rule tests, as Core finds it: a column with the name, then a column whose name ends with it, then
  // a question of the policy (ValidationData.cs:787-812). Core reads an answer with no regard to case.
  const testedEntry = ({ testQuestionName }: Rule, quoteType: QuoteType): Entry | undefined => {
    const name = testQuestionName ?? "";
    const columns = [...scopes.get(quoteType)!.columnParents.keys()];
    const column = columns.find((item) => item === name) ?? columns.find((item) => item.endsWith(`_${name}`));
    return column === undefined ? entries.find((entry) => entry.parent === null && fullName(entry).toLowerCase() === name.toLowerCase()) : entries.find((entry) => entry.parent !== null && fullName(entry) === column);
  };

  const rulesOf = (entry: Entry): Rule[] => {
    const names = [fullName(entry), ...(entry.parent === null ? [] : [entry.parent.formName])];
    return [
      ...set.pageTriggers.filter(({ pageName }) => pageName?.toLowerCase() === entry.page.questionPageId?.toLowerCase()),
      ...set.questionPages.flatMap((page) => page.questionTriggers).filter(({ targetQuestion }) => names.includes(targetQuestion)),
    ].flatMap(({ rules }) => rules);
  };

  // Core gives a MultiPage the row 0, and it does not read row 0 of a table.
  const rowsOf = (parent: Question) => (parseControlType(parent.controlType) === "MultiPage" ? ["_Row#0", "_Row#1"] : ["_Row#1", "_Row#2"]);
  // A column reads the answers of its own row. A question of the policy reads each row, so it gets two rows.
  const cellsOf = (target: Entry, entry: Entry): Cell[] => {
    const rows = entry.parent === null ? [""] : entry.parent === target.parent ? rowsOf(entry.parent).slice(0, 1) : rowsOf(entry.parent);
    return rows.map((row) => ({ entry, row, name: fullName(entry) + row }));
  };

  const problemIn = (quoteType: QuoteType, entry: Entry, controls: readonly Control[], needsAll: boolean): ShownProblem | null => {
    // Each question that has an effect on the entry, with the answers to try. The triggers of these questions count too.
    const domains = new Map<Entry, Set<string>>();
    const waiting: Entry[] = [entry];
    const visited = new Set<Entry>();
    const domainOf = (tested: Entry) => {
      const domain = domains.get(tested) ?? new Set(["", ...(choicesOf(tested)?.map(({ value }) => value) ?? [OTHER_ANSWER])]);
      domains.set(tested, domain);
      return domain;
    };
    for (const control of controls) {
      waiting.push(control.entry);
      const domain = domainOf(control.entry);
      for (const answer of control.tries ?? []) domain.add(answer);
    }
    for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) {
      if (visited.has(next)) continue;
      visited.add(next);
      for (const rule of rulesOf(next)) {
        const tested = testedEntry(rule, quoteType);
        if (tested === undefined) return failed(`A trigger tests ${rule.testQuestionName}, which the set does not have.`, true);
        const domain = domainOf(tested);
        waiting.push(tested);
        if (choicesOf(tested) !== null) continue;
        const typed = typedAnswers(rule);
        if (typed === null) return notJudged(`The scorer cannot try each answer to ${fullName(tested)}.`);
        for (const answer of typed) domain.add(answer);
      }
    }

    const tests = [...domains].flatMap(([tested, domain]) => cellsOf(entry, tested).map((cell) => ({ ...cell, domain: [...domain] })));
    const count = tests.reduce((product, { domain }) => product * domain.length, 1);
    if (count > MAX_COMBINATIONS) return notJudged("The triggers test too many questions for the scorer.");
    const row = entry.parent === null ? "" : rowsOf(entry.parent)[0]!;
    // Core knows a row of a table only from an answer, so the entry gets an empty one.
    const target = { name: fullName(entry) + row, mark: markOf(entry.page) };
    let canShow = false;
    let showsTooOften: ShownProblem | null = null;
    for (let index = 0; index < count; index += 1) {
      let left = index;
      const cells = tests.map((test) => {
        const answer = test.domain[left % test.domain.length]!;
        left = Math.floor(left / test.domain.length);
        return { ...test, answer };
      });
      const { shown, unknown, reasons } = run(quoteType, { ...(entry.parent === null ? {} : { [target.name]: "" }), ...Object.fromEntries(cells.map(({ name, answer }) => [name, answer])) });
      const isShown = (name: string, page: QuestionPage) => shown.has(name) && shown.has(markOf(page));
      if (cells.some(({ name, answer, entry: tested }) => answer !== "" && !isShown(name, tested.page) && !unknown.has(name))) continue;
      if (unknown.has(target.name) || unknown.has(target.mark)) return notJudged(reasons[0] ?? "SchemeServe cannot tell if it shows.");
      const shows = isShown(target.name, entry.page);
      const hasAnswer = (control: Control) => cells.some((cell) => cell.entry === control.entry && control.shows(cell.answer));
      const isMet = (list: readonly Control[]) => (needsAll ? list.length > 0 && list.every(hasAnswer) : list.some(hasAnswer));
      const must = controls.length === 0 || isMet(controls.filter(({ optional }) => !optional));
      if (must && shows) canShow = true;
      if (shows === must || (shows && (showsTooOften !== null || isMet(controls)))) continue;
      const given = cells.map(({ name, answer }) => (answer === "" ? `${name} has no answer` : `${name} is ${answer}`)).join(" and ");
      const problem = failed(`It ${shows ? "shows" : "does not show"} when ${given || "no question has an answer"}.`, !shows);
      // A question that does not show is the worse fault, so the search for one continues.
      if (problem.hides) return problem;
      showsTooOften = problem;
    }
    return showsTooOften ?? (canShow ? null : failed(NEVER_SHOWN[0]!, true));
  };

  return {
    problemOf(entry, controls, needsAll = false) {
      const { page, parent, own } = entry;
      if (page.isPostQuote) return failed(NEVER_SHOWN[1]!, true);
      if ([page, own, ...(parent === null ? [] : [parent])].some((item) => !item.showOnFirstPremiumQuote || !item.showOnMtaQuote || !item.showOnRenewalQuote)) return failed("It does not show for each quote type.", true);
      if (controls.length > 0 && rulesOf(entry).length === 0) return failed(NO_CONDITION, false);
      if (parent !== null && !isMultiRow(parent.controlType)) return notJudged("Its table has a type with no rows.");
      let first: ShownProblem | null = null;
      for (const quoteType of QUOTE_TYPES) {
        if (!scopes.get(quoteType)!.questions.some(({ name }) => name === fullName(entry))) return notJudged("SchemeServe does not check a question of this type.");
        const problem = problemIn(quoteType, entry, controls, needsAll);
        if (problem?.hides) return problem;
        first ??= problem;
      }
      return first;
    },
  };
}
