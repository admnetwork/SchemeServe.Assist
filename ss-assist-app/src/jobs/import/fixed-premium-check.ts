import type { BundleRecord, Manifest } from "../../domain/bundle/types";
import { CALCULATION_PAGE_NAMES } from "../../domain/question-set/calculation-page";

// The check of the fixed premiums after Publish and before the post of the rating (slice 12 Task 24).
//
// A fixed premium is a money question with the group "Calculation" and a risk group. Publish finds the risk group by its name,
// with no change of the case. When it finds none, it gives the question group 0 with no error (SchemeServe.QuestionSetsApi/DAL/
// QuestionSetsData.cs:478-495, :551-577). The amount is then in no total, so each price is too low. The read of the set gives the name of
// the group only, so the check needs the records of the risk groups too.

export const FIXED_PREMIUM_TEXT = {
  unread: "Assist could not read the published question set and its risk groups, so it cannot check the fixed premiums. It posted no rating and built no rating file.",
  lost: (lost: readonly LostPremium[]) =>
    `After Publish, these fixed premiums do not have their risk group: ${lost.map(({ question, group, now }) => `${question} needs ${group ?? "a risk group"} and has ${now ?? "none that SchemeServe knows"}`).join("; ")}. SchemeServe would leave the amounts out of the price, so Assist posted no rating and built no rating file.`,
} as const;

// group is null when the files of the question set are not loaded, so Assist knows only that the question needs a risk group.
export type FixedPremium = { question: string; group: string | null };
export type LostPremium = FixedPremium & { now: string | null };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function questionsOf(page: unknown): Record<string, unknown>[] {
  return isObject(page) && Array.isArray(page.questions) ? page.questions.filter(isObject) : [];
}

const premiumsOf = (pages: readonly unknown[]): FixedPremium[] =>
  pages.flatMap(questionsOf).flatMap(({ controlType, group, riskGroup, formName }) => (controlType === "Money" && group === "Calculation" && typeof riskGroup === "string" && riskGroup !== "" && typeof formName === "string" ? [{ question: formName, group: riskGroup }] : []));

const listOf = (value: unknown, key: string): unknown[] => (isObject(value) && Array.isArray(value[key]) ? value[key] : []);

// The names that the ratings set as an amount.
const amountsOf = (records: readonly BundleRecord[]): string[] =>
  records
    .filter(({ unit }) => unit.kind === "rating")
    .flatMap(({ body }) => listOf(body, "tables").flatMap((table) => listOf(table, "rows")).flatMap((row) => listOf(row, "actions")))
    .flatMap((action) => (isObject(action) && action.name === "SetFee" && typeof action.parameter === "string" ? [action.parameter] : []));

// The fixed premiums of the bundle. A later run can load the files of the ratings only. The names then come from the ratings: a fixed premium
// is an amount on a question, and a loading has "_" in its name.
export function fixedPremiums(records: readonly BundleRecord[], { units }: Pick<Manifest, "units">): FixedPremium[] {
  const pages = records.filter(({ unit }) => unit.kind === "page");
  const known = premiumsOf(pages.map(({ body }) => body));
  if (units.filter(({ kind }) => kind === "page").length <= pages.length) return known;
  const others = [...new Set(amountsOf(records))].filter((name) => !name.includes("_") && !CALCULATION_PAGE_NAMES.includes(name) && !known.some(({ question }) => question === name));
  return [...known, ...others.map((question) => ({ question, group: null }))];
}

// names: the question of the target for a question of the bundle, when the person gave it another name (plan.questions.map).
export function lostPremiums(wanted: readonly FixedPremium[], published: unknown, records: readonly { name?: string | null }[], names: Readonly<Record<string, string>> = {}): LostPremium[] {
  const now = new Map(premiumsOf(isObject(published) && Array.isArray(published.questionPages) ? published.questionPages : []).map(({ question, group }) => [question, group]));
  return wanted.flatMap((one) => {
    const has = now.get(Object.hasOwn(names, one.question) ? names[one.question]! : one.question) ?? null;
    const wantedGroup = one.group ?? has;
    const isKnown = wantedGroup !== null && records.some(({ name }) => name === wantedGroup);
    return has === wantedGroup && isKnown ? [] : [{ ...one, now: has === wantedGroup ? null : has }];
  });
}
