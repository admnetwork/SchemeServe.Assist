// The E4 scorer. README.md gives the rules. It compares a built question set with the expected set through
// compareBundles, the compare of the product, so that the evaluation and the compare view give the same measures.

import { takesAnswer } from "../../src/domain/change/one-change";
import { compareBundles, totalsOf, type CompareItem, type CompareTotals } from "../../src/domain/bundle/compare";
import { folded } from "../../src/domain/bundle/mapping";
import { questionSetRecords } from "../../src/domain/bundle/question-set";
import { isBlank } from "../../src/domain/question-set/blank";
import { CALCULATION_PAGE_ID, CALCULATION_PAGE_NAMES } from "../../src/domain/question-set/calculation-page";

type Json = Record<string, unknown>;

// built is the name of the matched question of the built set, and page the title of its page.
export type TextMatches = { of: number; found: number; matches: { name: string; built: string; page: string | null }[] };

export type E4Score = {
  // of is the number of questions and columns of the expected set, without the calculation page: 76. Compare byFormName
  // with the 42 of the experiment, which matched by form name only.
  questions: { of: number } & Omit<CompareTotals, "questions">;
  // The questions that the built set has by text on any page. It is apart from the measures of questions, and it changes
  // none of them. See matchTexts.
  textOnAnyPage: TextMatches;
  // The risk groups of the expected set that the built set has by name.
  riskGroups: { of: number; found: number; missing: string[] };
  // The count of question triggers of each set. The scorer does not match them, so built can be more than of.
  triggers: { of: number; built: number };
  // Names of the form "<form name>", or "<form name of the question>.<form name of the column>".
  missing: string[];
  wrongType: { name: string; expected: string | null; built: string | null }[];
  extra: string[];
};

function nameOf({ parent, formName, text }: CompareItem): string {
  const name = formName ?? text ?? "";
  return parent === null ? name : `${parent}.${name}`;
}

function riskGroupNames(set: Json): string[] {
  const groups = Array.isArray(set.riskGroups) ? (set.riskGroups as { name?: unknown }[]) : [];
  return groups.flatMap(({ name }) => (typeof name === "string" ? [name] : []));
}

// Core adds the calculation page to each question set, so no build gets a score for its questions.
function isScored({ pageId }: CompareItem): boolean {
  return pageId !== CALCULATION_PAGE_ID;
}

// A question that Core gives each calculation page, such as IPT. No build made it.
function isCoreQuestion({ pageId, parent, formName }: CompareItem): boolean {
  return pageId === CALCULATION_PAGE_ID && parent === null && formName !== null && CALCULATION_PAGE_NAMES.includes(formName);
}

// Match each expected question with a built question of the same text, on any page and with any form name or type.
// - The text matches with no case and no extra spaces, as in compareBundles. A blank text never matches.
// - Each built question is in at most one match. When several have the same text, the choice has no effect on the count.
// - A type that takes no answer, such as Title, is not a question. So it is in no match, and it does not count in of.
// - A question never matches a column, as in compareBundles. A column can match a column of any table.
function matchTexts(allExpected: readonly CompareItem[], built: readonly CompareItem[]): TextMatches {
  const isAnswered = ({ controlType }: CompareItem) => controlType === null || takesAnswer(controlType);
  const expected = allExpected.filter(isAnswered);
  const keyOf = ({ kind, text }: CompareItem) => (text === null || isBlank(text) ? null : JSON.stringify([kind, folded(text)]));
  const waiting = new Map<string, CompareItem[]>();
  for (const item of built) {
    const key = keyOf(item);
    if (key !== null && isAnswered(item) && !isCoreQuestion(item)) waiting.set(key, [...(waiting.get(key) ?? []), item]);
  }
  const matches = expected.flatMap((item) => {
    const key = keyOf(item);
    const match = key === null ? undefined : waiting.get(key)?.shift();
    return match === undefined ? [] : [{ name: nameOf(item), built: nameOf(match), page: match.pageTitle }];
  });
  return { of: expected.length, found: matches.length, matches };
}

export function scoreSet(expected: Json, built: Json): E4Score {
  const compared = compareBundles(questionSetRecords(expected), questionSetRecords(built));
  if (!compared.ok) throw new Error("The compare could not read a question set.");
  const rows = compared.questions.filter((row) => isScored(row.reference));
  const { questions: of, ...totals } = totalsOf(rows);
  const builtItems = [...compared.questions.flatMap((row) => (row.found ? [row.built] : [])), ...compared.extra.built];
  const names = riskGroupNames(expected);
  const builtNames = new Set(riskGroupNames(built));
  const missingGroups = names.filter((name) => !builtNames.has(name));
  return {
    questions: { of, ...totals },
    textOnAnyPage: matchTexts(rows.map((row) => row.reference), builtItems),
    riskGroups: { of: names.length, found: names.length - missingGroups.length, missing: missingGroups },
    triggers: { of: compared.counts.reference.questionTriggers, built: compared.counts.built.questionTriggers },
    missing: rows.flatMap((row) => (row.found ? [] : [nameOf(row.reference)])),
    wrongType: rows.flatMap((row) =>
      row.found && !row.sameType ? [{ name: nameOf(row.reference), expected: row.reference.controlType, built: row.built.controlType }] : [],
    ),
    extra: compared.extra.built.filter(isScored).map(nameOf),
  };
}
