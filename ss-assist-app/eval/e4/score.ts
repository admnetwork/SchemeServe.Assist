// The E4 scorer. README.md gives the rules. It compares a built question set with the expected set through
// compareBundles, the compare of the product, so that the evaluation and the compare view give the same measures.

import { compareBundles, totalsOf, type CompareItem, type CompareTotals } from "../../src/domain/bundle/compare";
import { questionSetRecords } from "../../src/domain/bundle/question-set";
import { CALCULATION_PAGE_ID } from "../../src/domain/question-set/calculation-page";

type Json = Record<string, unknown>;

export type E4Score = {
  // of is the number of questions and columns of the expected set, without the calculation page: 76. Compare byFormName
  // with the 42 of the experiment, which matched by form name only.
  questions: { of: number } & Omit<CompareTotals, "questions">;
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

export function scoreSet(expected: Json, built: Json): E4Score {
  const compared = compareBundles(questionSetRecords(expected), questionSetRecords(built));
  if (!compared.ok) throw new Error("The compare could not read a question set.");
  const rows = compared.questions.filter((row) => isScored(row.reference));
  const { questions: of, ...totals } = totalsOf(rows);
  const names = riskGroupNames(expected);
  const builtNames = new Set(riskGroupNames(built));
  const missingGroups = names.filter((name) => !builtNames.has(name));
  return {
    questions: { of, ...totals },
    riskGroups: { of: names.length, found: names.length - missingGroups.length, missing: missingGroups },
    triggers: { of: compared.counts.reference.questionTriggers, built: compared.counts.built.questionTriggers },
    missing: rows.flatMap((row) => (row.found ? [] : [nameOf(row.reference)])),
    wrongType: rows.flatMap((row) =>
      row.found && !row.sameType ? [{ name: nameOf(row.reference), expected: row.reference.controlType, built: row.built.controlType }] : [],
    ),
    extra: compared.extra.built.filter(isScored).map(nameOf),
  };
}
