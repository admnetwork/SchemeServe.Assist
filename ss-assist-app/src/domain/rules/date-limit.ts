// A test of an age or a period on a date answer (slice 18). The rule engine works out the test value as a formula and then compares two
// dates (docs/rule-engine.md, "Values and comparisons"). So "under 18" is "born after the date of 18 years before the start of the policy".
//
// AddYears is for an age, and AddMonths is for each other period, also for full years. The two give the same day, so the form of the
// formula says only which words the rule gets.

// today is the time of the evaluation. SchemeServe evaluates a quote again when it changes.
export type MeasuredAt = "start" | "today";
export type DateUnit = "Years" | "Months" | "Days";
export type DateLimit = { unit: DateUnit; count: number; at: MeasuredAt };

const SOURCES: Readonly<Record<MeasuredAt, string>> = { start: "Policy.InceptionDate", today: "Now" };

// The text has the order year, month, day, and no time, so the birthday itself counts as the full year.
export const dateLimitFormula = ({ unit, count, at }: DateLimit): string => `[${SOURCES[at]}].Add${unit}(-${count}).ToString("yyyy-MM-dd")`;

const FORMULA = /^\[(Policy\.InceptionDate|Now)\]\.Add(Years|Months|Days)\(-(\d+)\)\.ToString\("yyyy-MM-dd"\)$/;

// The limit of a test value that Assist wrote, or null for each other test value.
export function readDateLimit(testValue: string | null): DateLimit | null {
  const [, source, unit, count] = FORMULA.exec(testValue ?? "") ?? [];
  return source === undefined ? null : { unit: unit as DateUnit, count: Number(count), at: source === SOURCES.today ? "today" : "start" };
}
