import type { RuleResultCondition } from "../src/domain/build/rules/result";
import type { QuestionSet } from "../src/domain/question-set/types";
import type { RuleCondition } from "../src/domain/rules/types";
import { column, question } from "./question-set-builder";
import { reviewSet } from "./rules-review";

// Synthetic values for the rules on an age or a period (slice 18). The keepers and their dates of birth are in a multi-page question.

export function datedSet(): QuestionSet {
  const set = reviewSet();
  const keepers = (name: string, hasKey: boolean) => ({
    ...question(name, "MultiPage", [
      { ...column("Name"), key: hasKey },
      { ...column("Born", "DatePicker"), key: false, text: "Date of birth", required: false },
      { ...column("Trained", "YesNo"), key: false, text: "Is the keeper trained?" },
    ]),
    text: name,
  });
  const own = [{ ...question("LastVisit", "DatePicker"), text: "Last visit of the vet", required: true }, { ...question("Begins", "InceptionDate"), text: "Start of the cover" }, keepers("Keepers", true), keepers("Helpers", false)];
  return { ...set, questionPages: set.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, ...own] } : page)) };
}

type Dated = { question: string; measure: "age" | "years-since" | "months-since" | "days-since"; test: RuleResultCondition["test"]; number: number; measuredAt?: "start" | "today" | "not-said" };
export const dated = ({ number, measuredAt = "start", ...rest }: Dated): RuleResultCondition => ({ ...rest, answers: [String(number)], measuredAt });
export const age = (test: RuleResultCondition["test"], number: number, measuredAt?: Dated["measuredAt"]) => dated({ question: "Keepers_Born", measure: "age", test, number, ...(measuredAt === undefined ? {} : { measuredAt }) });

type Culture = "en-GB" | "en-US";

// A value as a date and time, or null for a value that does not parse. A date with the year first reads the same in each culture. For another
// date, the culture gives the order of the day and the month.
function parsed(value: string, culture: Culture): number | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2}))?$/.exec(value);
  const local = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  const [year, month, day, ...time] = (iso !== null ? iso.slice(1).map((one) => Number(one ?? 0)) : local === null ? [] : [Number(local[3]), Number(local[culture === "en-GB" ? 2 : 1]), Number(local[culture === "en-GB" ? 1 : 2])]) as number[];
  if (year === undefined || month === undefined || day === undefined || month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return null;
  return Date.UTC(year, month - 1, day, ...time);
}

// What the rule engine does with the test value of a condition on a date (docs/rule-engine.md): it works out the formula, and compares two
// dates by day and time. When one of the two is no date, it compares them as texts. A month that is too short gives its last day, as in .NET.
export function holds(condition: RuleCondition, answer: string, dates: { start: string; today: string; culture?: Culture }): boolean {
  const formula = /^\[(Policy\.InceptionDate|Now)\]\.Add(Years|Months|Days)\((-?\d+)\)(\.AddDays\(1\))?\.ToString\("yyyy-MM-dd"\)$/.exec(condition.testValue ?? "");
  const [, from, unit, count, next] = formula ?? [];
  let right = condition.testValue ?? "";
  if (formula !== null) {
    const [year, month, day] = (from === "Now" ? dates.today : dates.start).split("-").map(Number) as [number, number, number];
    const moved = unit === "Days" ? new Date(Date.UTC(year, month - 1, day + Number(count))) : new Date(Date.UTC(year, month - 1 + Number(count) * (unit === "Years" ? 12 : 1), 1));
    if (unit !== "Days") moved.setUTCDate(Math.min(day, new Date(Date.UTC(moved.getUTCFullYear(), moved.getUTCMonth() + 1, 0)).getUTCDate()));
    if (next !== undefined) moved.setUTCDate(moved.getUTCDate() + 1);
    right = moved.toISOString().slice(0, 10);
  }
  const [one, two] = [answer, right].map((value) => parsed(value, dates.culture ?? "en-GB"));
  const [a, b] = one != null && two != null ? [one, two] : [answer, right];
  const order = a < b ? -1 : a > b ? 1 : 0;
  const name = condition.operator.known ? condition.operator.name : "";
  if (name === "Equal_To") return order === 0;
  if (name === "Not_Equal_To") return order !== 0;
  if (name === "Greater_Than") return order > 0;
  if (name === "Greater_Than_Or_EqualTo") return order >= 0;
  if (name === "Less_Than") return order < 0;
  if (name === "Less_Than_Or_Equal_To") return order <= 0;
  throw new Error(`The test does not know the operator ${name}.`);
}
