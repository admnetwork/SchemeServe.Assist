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
      { ...column("Born", "DatePicker"), key: false, text: "Date of birth" },
      { ...column("Trained", "YesNo"), key: false, text: "Is the keeper trained?" },
    ]),
    text: name,
  });
  const own = [{ ...question("LastVisit", "DatePicker"), text: "Last visit of the vet" }, { ...question("Begins", "InceptionDate"), text: "Start of the cover" }, keepers("Keepers", true), keepers("Helpers", false)];
  return { ...set, questionPages: set.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, ...own] } : page)) };
}

type Dated = { question: string; measure: "age" | "years-since" | "months-since" | "days-since"; test: RuleResultCondition["test"]; number: number; measuredAt?: "start" | "today" | "not-said" };
export const dated = ({ number, measuredAt = "start", ...rest }: Dated): RuleResultCondition => ({ ...rest, answers: [String(number)], measuredAt });
export const age = (test: RuleResultCondition["test"], number: number, measuredAt?: Dated["measuredAt"]) => dated({ question: "Keepers_Born", measure: "age", test, number, ...(measuredAt === undefined ? {} : { measuredAt }) });

// What the rule engine does with the test value of a condition on a date (docs/rule-engine.md): it works out the formula, and compares two
// dates by time. An empty answer is no date, so it compares as a text. A month that is too short gives its last day, as in .NET.
export function holds(condition: RuleCondition, answer: string, dates: { start: string; today: string }): boolean {
  const formula = /^\[(Policy\.InceptionDate|Now)\]\.Add(Years|Months|Days)\((-?\d+)\)\.ToString\("yyyy-MM-dd"\)$/.exec(condition.testValue ?? "");
  const [, from, unit, count] = formula ?? [];
  let right = condition.testValue ?? "";
  if (formula !== null) {
    const [year, month, day] = (from === "Now" ? dates.today : dates.start).split("-").map(Number) as [number, number, number];
    const moved = unit === "Days" ? new Date(Date.UTC(year, month - 1, day + Number(count))) : new Date(Date.UTC(year, month - 1 + Number(count) * (unit === "Years" ? 12 : 1), 1));
    if (unit !== "Days") moved.setUTCDate(Math.min(day, new Date(Date.UTC(moved.getUTCFullYear(), moved.getUTCMonth() + 1, 0)).getUTCDate()));
    right = moved.toISOString().slice(0, 10);
  }
  // The two sides have the form year-month-day, so the order of the texts is the order of the dates.
  const order = answer < right ? -1 : answer > right ? 1 : 0;
  const name = condition.operator.known ? condition.operator.name : "";
  if (name === "Equal_To") return order === 0;
  if (name === "Not_Equal_To") return order !== 0;
  if (name === "Greater_Than") return order > 0;
  if (name === "Greater_Than_Or_EqualTo") return order >= 0;
  if (name === "Less_Than") return order < 0;
  if (name === "Less_Than_Or_Equal_To") return order <= 0;
  throw new Error(`The test does not know the operator ${name}.`);
}
