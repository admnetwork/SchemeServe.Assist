import type { BundleRecord } from "../../domain/bundle/types";

// The check of the fixed premiums after Publish and before the post of the rating (slice 12 Task 24).
//
// A fixed premium is a money question with the group "Calculation" and a risk group. Publish finds the risk group by its name or its report
// name, with no change of the case. When it finds none, it gives the question group 0 with no error (SchemeServe.QuestionSetsApi/DAL/
// QuestionSetsData.cs:478-495, :551-577). The amount is then in no total, so each price is too low. The read of the set gives the name of
// the group only, so the check needs the records of the risk groups too.

export const FIXED_PREMIUM_TEXT = {
  unread: "Assist could not read the published question set and its risk groups, so it cannot check the fixed premiums. It posted no rating and built no rating file.",
  lost: (lost: readonly LostPremium[]) =>
    `After Publish, these fixed premiums do not have their risk group: ${lost.map(({ question, group, now }) => `${question} needs ${group} and has ${now ?? "none that SchemeServe knows"}`).join("; ")}. SchemeServe would leave the amounts out of the price, so Assist posted no rating and built no rating file.`,
} as const;

export type FixedPremium = { question: string; group: string };
export type LostPremium = FixedPremium & { now: string | null };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function questionsOf(page: unknown): Record<string, unknown>[] {
  return isObject(page) && Array.isArray(page.questions) ? page.questions.filter(isObject) : [];
}

const premiumsOf = (pages: readonly unknown[]): FixedPremium[] =>
  pages.flatMap(questionsOf).flatMap(({ controlType, group, riskGroup, formName }) => (controlType === "Money" && group === "Calculation" && typeof riskGroup === "string" && riskGroup !== "" && typeof formName === "string" ? [{ question: formName, group: riskGroup }] : []));

// The fixed premiums of the bundle.
export const fixedPremiums = (records: readonly BundleRecord[]): FixedPremium[] => premiumsOf(records.filter(({ unit }) => unit.kind === "page").map(({ body }) => body));

export function lostPremiums(wanted: readonly FixedPremium[], published: unknown, records: readonly { name?: string | null; reportName?: string | null }[]): LostPremium[] {
  const now = new Map(premiumsOf(isObject(published) && Array.isArray(published.questionPages) ? published.questionPages : []).map(({ question, group }) => [question, group]));
  return wanted.flatMap((one) => {
    const has = now.get(one.question) ?? null;
    const isKnown = records.some(({ name, reportName }) => name === one.group || reportName === one.group);
    return has === one.group && isKnown ? [] : [{ ...one, now: has === one.group ? null : has }];
  });
}
