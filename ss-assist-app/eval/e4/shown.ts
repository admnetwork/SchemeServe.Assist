// When a question of a built set shows, from the triggers of the set. The sources are in ../SchemeServe.Core at 8274e3ec7.
// VP is SchemeServe.QuoteApi/BLL/InternalValidationServiceDataProcessor.cs, VD is SchemeServe.QuoteApi/DAL/ValidationData.cs,
// and RE is SchemeServe.QuoteApi/BLL/RuleEvaluationService.cs.
//
// - A trigger of a column has the target "<table>_<column>". Core finds no column for another target (VD:871-896).
// - Show triggers of one target: one that matches is sufficient. A Hide trigger that matches hides it (VP:184-280).
// - Each rule of a trigger must match (VP:325-378). A rule ignores case (RE, IsStringMatch).
// - A question is hidden when its page or its table is hidden (VP:325-343). The last trigger of a page wins (VP:307-323).
//
// The scorer tries each answer of each question that a trigger tests. So it does not matter how the triggers say it. It
// does not try an empty answer, and it does not hide a question because the question that controls it is hidden.

import { parseControlType } from "../../src/domain/question-set/control-types";
import type { Question, QuestionPage, QuestionSet, Rule, TableColumn } from "../../src/domain/question-set/types";

// A question or a column of a set, with its place.
export type Entry = { page: QuestionPage; parent: Question | null; own: Question | TableColumn };

export function fullName({ parent, own }: Entry): string {
  return parent === null ? (own.formName ?? "") : `${parent.formName ?? ""}_${own.formName ?? ""}`;
}

export function entriesOf(set: QuestionSet): Entry[] {
  return set.questionPages.flatMap((page) => page.questions.flatMap((own): Entry[] => [{ page, parent: null, own }, ...own.columns.map((column) => ({ page, parent: own, own: column }))]));
}

// The answers that a person can choose, or null when the person enters text.
export function choicesOf({ own }: Entry): string[] | null {
  const type = parseControlType(own.controlType);
  if (type === "YesNo" || type === "YesNoDropDown") return ["Yes", "No"];
  // The answer is the value of the option (VD:353-380).
  return type === "DropDown" || type === "Radio" ? (own.options ?? []).flatMap(({ value }) => value ?? []) : null;
}

type Trigger = { rules: Rule[]; action: string };
type Groups = { page: Trigger[]; table: Trigger[]; own: Trigger[] };

function triggersOf(set: QuestionSet, entry: Entry): Groups {
  const targets = (name: string) => set.questionPages.flatMap((page) => page.questionTriggers).filter((trigger) => trigger.targetQuestion === name);
  const pageId = entry.page.questionPageId?.toLowerCase();
  return {
    page: set.pageTriggers.filter(({ pageName }) => pageId !== undefined && pageName?.toLowerCase() === pageId),
    table: entry.parent === null ? [] : targets(entry.parent.formName ?? ""),
    own: targets(fullName(entry)),
  };
}

const TEXT_TESTS: Readonly<Record<string, (answer: string, value: string) => boolean>> = {
  EQUAL: (answer, value) => answer === value,
  NOT_EQUAL: (answer, value) => answer !== value,
  CONTAINS: (answer, value) => answer.includes(value),
  NOT_CONTAINS: (answer, value) => !answer.includes(value),
  MULTI_CONTAINS: (answer, value) => value.split("|").includes(answer),
};

const isReadable = ({ testType, testValueType }: Rule) => testValueType === "String" && testType in TEXT_TESTS;

// The question that a rule tests. For a name that no column has, Core takes a column whose name ends with it (VD:795-812).
function testedEntry(entries: readonly Entry[], { testQuestionName }: Rule): Entry | undefined {
  const name = testQuestionName ?? "";
  return entries.find((entry) => fullName(entry) === name) ?? entries.find((entry) => entry.parent !== null && fullName(entry).endsWith(`_${name}`));
}

export type Answers = ReadonlyMap<Entry, string>;

const OTHER_ANSWER = "(another answer)";
// More combinations than this come only from a set that no person can check.
const MAX_COMBINATIONS = 20_000;

function combinations(tested: readonly Entry[], domains: ReadonlyMap<Entry, string[]>): Answers[] {
  return tested.reduce<Map<Entry, string>[]>((all, entry) => all.flatMap((answers) => (domains.get(entry) ?? []).map((answer) => new Map(answers).set(entry, answer))), [new Map()]);
}

// Null when the question shows for exactly the answers that expected gives. Otherwise, the first difference in words.
// entries is entriesOf(set). controllers are the entries that expected reads.
export function shownProblem(set: QuestionSet, entries: readonly Entry[], entry: Entry, controllers: readonly Entry[], expected: (answers: Answers) => boolean): string | null {
  const flags = [entry.page, entry.own, ...(entry.parent === null ? [] : [entry.parent])];
  if (flags.some((item) => !item.showOnFirstPremiumQuote || !item.showOnMtaQuote || !item.showOnRenewalQuote)) return "It does not show for each quote type.";
  const groups = triggersOf(set, entry);
  const triggers = [...groups.page, ...groups.table, ...groups.own];
  if (triggers.length === 0) return controllers.length === 0 ? null : "It has no condition.";
  const rules = triggers.flatMap((trigger) => trigger.rules);
  if (!rules.every(isReadable)) return "The scorer cannot read a test of its trigger.";
  const testedBy = new Map<Rule, Entry>();
  for (const rule of rules) {
    const tested = testedEntry(entries, rule);
    if (tested === undefined) return `Its trigger tests ${rule.testQuestionName}, which the set does not have.`;
    testedBy.set(rule, tested);
  }

  const domains = new Map<Entry, string[]>();
  for (const controller of controllers) domains.set(controller, choicesOf(controller) ?? [OTHER_ANSWER]);
  for (const [rule, tested] of testedBy) {
    const known = domains.get(tested) ?? choicesOf(tested) ?? [OTHER_ANSWER];
    const values = (rule.testType === "MULTI_CONTAINS" ? (rule.testValue ?? "").split("|") : [rule.testValue ?? ""]).filter((value) => !known.some((answer) => answer.toLowerCase() === value.toLowerCase()));
    domains.set(tested, [...known, ...values]);
  }
  if ([...domains.values()].reduce((count, { length }) => count * length, 1) > MAX_COMBINATIONS) return "Its triggers test too many questions for the scorer.";

  const matches = (answers: Answers) => (trigger: Trigger) =>
    trigger.rules.every((rule) => TEXT_TESTS[rule.testType]!((answers.get(testedBy.get(rule)!) ?? "").toLowerCase(), (rule.testValue ?? "").toLowerCase()));
  const shows = (answers: Answers) => {
    const result = (trigger: Trigger) => matches(answers)(trigger) === (trigger.action === "Show");
    const ofQuestion = (triggers: Trigger[]) => triggers.reduce<boolean | null>((shown, trigger) => (shown === null ? result(trigger) : trigger.action === "Show" ? shown || result(trigger) : shown && result(trigger)), null) ?? true;
    const lastOfPage = groups.page.at(-1);
    return (lastOfPage === undefined || result(lastOfPage)) && ofQuestion(groups.table) && ofQuestion(groups.own);
  };
  const wrong = combinations([...domains.keys()], domains).find((answers) => shows(answers) !== expected(answers));
  if (wrong === undefined) return null;
  const given = [...wrong].map(([item, answer]) => `${fullName(item)} is ${answer}`).join(" and ");
  return `It ${shows(wrong) ? "shows" : "does not show"} when ${given}.`;
}
