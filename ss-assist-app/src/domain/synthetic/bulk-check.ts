import { upper } from "../ingest/rule-match";
import { compositeSuffixes } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
import type { DryRun } from "../quote/dry-run";
import type { QuestionTexts } from "../rules/words";
import type { MadeSet } from "./make-sets";

// The result of the check of made-up answer sets by SchemeServe (slice 13 Task 40): the pass rate, the failures by question,
// and the sets where Assist and SchemeServe disagree. The run is in src/ui/synthetic/useBulkCheck.ts.

export type SetCheck = { set: MadeSet } & ({ kind: "checked"; result: DryRun } | { kind: "not-checked"; reason: string });
type Checked = Extract<SetCheck, { kind: "checked" }>;

const checkedOf = (checks: readonly SetCheck[]): Checked[] => checks.filter((check): check is Checked => check.kind === "checked");

// The rate counts only the sets that SchemeServe checked.
export function rateText(checks: readonly SetCheck[]): string {
  const checked = checkedOf(checks);
  const valid = checked.filter(({ result }) => result.status === "Valid").length;
  const missed = checks.length - checked.length;
  return `${checked.length === 0 ? "No set checked" : `${valid} of ${checked.length} valid`}${missed > 0 ? `, ${missed} not checked` : ""}`;
}

export type QuestionNames = { set: QuestionSet; texts: QuestionTexts };

export type FailureGroup = {
  // The form name with no row. Null when SchemeServe named no question.
  name: string | null;
  text: string | null;
  // False when the question set has no question with this name.
  isKnown: boolean;
  reason: string;
  sets: number[];
};

const NO_REASON = "SchemeServe gave no reason.";

// Core puts the time of its check in the message of a date limit (QuoteApi/BLL/RuleEvaluationService.cs:206-243,
// QuoteApi/Models/Validation/DateLimit.cs:28-31). The time is different for each set, so the reason keeps the date only.
const TIME_AFTER_DATE = /(\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4})[ T]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?: ?[AP]M)?/gi;

// Core ends a message with " for " and the name with its row (QuoteApi/BLL/InternalValidationServiceDataProcessor.cs:447).
function reasonOf(name: string, message: string): string {
  const end = ` for ${name}`;
  const text = message.toLowerCase().endsWith(end.toLowerCase()) ? message.slice(0, -end.length) : message;
  return text.trim() === "" ? NO_REASON : text.trim().replace(TIME_AFTER_DATE, "$1");
}

const baseName = (name: string): string => name.replace(/_Row#?\d+$/i, "");

// Each answer name of the set with no row, by its folded name.
function namesOf(set: QuestionSet): Map<string, string> {
  const names = new Map<string, string>();
  const add = (name: string, controlType: string | null) => {
    for (const item of [name, ...compositeSuffixes(controlType).map((suffix) => `${name}_${suffix}`)]) names.set(upper(item), item);
  };
  for (const question of set.questionPages.flatMap(({ questions }) => questions)) {
    if (question.formName === null) continue;
    add(question.formName, question.controlType);
    for (const column of question.columns) if (column.formName !== null) add(`${question.formName}_${column.formName}`, column.controlType);
  }
  return names;
}

type Failure = Omit<FailureGroup, "sets">;

function failuresOf({ result }: Checked, known: ReadonlyMap<string, string>, texts: QuestionTexts): Failure[] {
  if (result.status === "Valid") return [];
  if (result.questions.length === 0) {
    const pages = result.pages.length === 0 ? "" : ` Pages: ${result.pages.join(", ")}.`;
    return [{ name: null, text: null, isKnown: false, reason: `SchemeServe named no question.${pages}` }];
  }
  return result.questions.map(({ name, message }) => {
    const base = baseName(name);
    const own = known.get(upper(base));
    return { name: own ?? base, text: (own && texts.get(own)) ?? null, isKnown: own !== undefined, reason: reasonOf(name, message) };
  });
}

// The same question and the same reason are one group. The question that fails in the most sets comes first.
export function failureGroups(checks: readonly SetCheck[], { set, texts }: QuestionNames): FailureGroup[] {
  const known = namesOf(set);
  const groups = new Map<string, FailureGroup>();
  for (const check of checkedOf(checks)) {
    for (const failure of failuresOf(check, known, texts)) {
      const key = JSON.stringify([failure.name && upper(failure.name), failure.reason]);
      const group = groups.get(key) ?? { ...failure, sets: [] };
      if (!group.sets.includes(check.set.number)) group.sets.push(check.set.number);
      groups.set(key, group);
    }
  }
  return [...groups.values()].sort((a, b) => b.sets.length - a.sets.length);
}

// What SchemeServe says about one set, each reason one time.
export function coreReasons(check: SetCheck, names: QuestionNames): { name: string | null; text: string }[] {
  return failureGroups([check], names).map(({ name, reason }) => ({ name, text: reason }));
}

// "Not valid" can also mean that only an answer to keep did not go in. Then Assist does not say that SchemeServe refuses the
// answers that did go in.
function saysRefused({ answers }: MadeSet): boolean {
  return !answers.stable || answers.failures.some(({ problem }) => problem === "fails") || answers.unfilled.some(({ required }) => required);
}

// disagree: the verdicts are opposite. open: Assist has no verdict to compare, such as "Unknown".
export function compareVerdicts(checks: readonly SetCheck[]): { disagree: Checked[]; open: Checked[]; agreed: number } {
  const disagree: Checked[] = [];
  const open: Checked[] = [];
  let agreed = 0;
  for (const check of checkedOf(checks)) {
    const { verdict } = check.set.answers;
    if (verdict === "unknown" || (verdict === "invalid" && !saysRefused(check.set))) open.push(check);
    else if ((verdict === "valid") === (check.result.status === "Valid")) agreed += 1;
    else disagree.push(check);
  }
  return { disagree, open, agreed };
}

export function notCheckedGroups(checks: readonly SetCheck[]): { reason: string; sets: number[] }[] {
  const groups = new Map<string, number[]>();
  for (const check of checks) if (check.kind === "not-checked") groups.set(check.reason, [...(groups.get(check.reason) ?? []), check.set.number]);
  return [...groups].map(([reason, sets]) => ({ reason, sets }));
}
