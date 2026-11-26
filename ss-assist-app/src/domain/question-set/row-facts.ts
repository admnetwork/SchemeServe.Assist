import type { NameEntry, NameIndex } from "./names";
import type { QuestionSet, Rule } from "./types";

// The facts that each row of the question-set tree shows as an icon. Spec: docs/specs/doing/slice-2-scheme-edit.md,
// "Question row details". The design comes from the Mono editor (docs/question-set-editor-review.md, "Question rows").
// Source: ../SchemeServe.Core at 247c7db46. SER is SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs.
//
// - required: the required flag of the question or the column.
// - hasTriggers: a question trigger has the row as its target. The target is a question form name, or the full
//   "<question>_<column>" name of a column, as the Mono editor reads it. Core keeps a trigger whose target is a name of
//   any page (SER:288-326). The match is exact, because Core compares with the default comparer.
// - hasValidators: a validator on the page of the row tests only the row. The read keeps a validator only when each
//   rule tests a question name or a bare column name of its page, with an exact match (SER:328-368). The Mono editor
//   gives a validator to a question when each of its rules tests that question.
// - usedInTrigger: a rule of a question trigger, of a page trigger, or of a validator that is not a validator of the
//   row tests the row. The quote resolves a test question without case (RuleEvaluationService.cs:141), so this match
//   ignores case. The name index resolves the name: a column name gives the column, and a name that Core generates
//   gives the question or column that it belongs to. A name that the name index does not hold marks no row.
//   A validator rule first matches a question name or a bare column name of its page exactly, as Core does.
//   The rules of a hidden trigger mark no row. See HIDDEN_TRIGGER_VALUE.
//
// The facts come from the set and the name index only. Build them once for each loaded set.

export type RowFacts = Readonly<{
  required: boolean;
  hasTriggers: boolean;
  usedInTrigger: boolean;
  hasValidators: boolean;
}>;

export type RowFactsIndex = { rows: ReadonlyMap<string, RowFacts> };

// The test value of a hidden trigger. The Mono editor writes a hidden trigger as a question trigger with one rule that
// tests the row itself with this value (../SchemeServe.Frontend.Mono, apps/questionseteditor/src/utils/index.jsx:774-787
// for a question, :824-837 for a column). The Mono editor finds a hidden trigger when any rule has this value, and
// leaves it out of its link icon (transforms/index.js:163-178, :272-282). It still shows the trigger icon
// (QuestionCardTooltips/index.jsx:67). So a hidden trigger gives hasTriggers, and its rules mark no row as used.
export const HIDDEN_TRIGGER_VALUE = "_DO_NOT_SHOW_HAS_HIDDEN_TRIGGER_DO_NOT_SHOW_";

function isHiddenTrigger(rules: readonly Rule[] | null | undefined): boolean {
  return (rules ?? []).some((rule) => rule.testValue === HIDDEN_TRIGGER_VALUE);
}

const NO_FACTS: RowFacts = { required: false, hasTriggers: false, usedInTrigger: false, hasValidators: false };

type MutableFacts = { -readonly [K in keyof RowFacts]: RowFacts[K] };

function rowKey(pageIndex: number, questionIndex: number, columnIndex: number | null): string {
  return columnIndex === null ? `${pageIndex}/${questionIndex}` : `${pageIndex}/${questionIndex}/${columnIndex}`;
}

function entryKey(entry: NameEntry): string {
  return rowKey(entry.pageIndex, entry.questionIndex, entry.columnIndex);
}

// The facts of one row. A row that the set does not have gets no facts.
export function factsOf(index: RowFactsIndex, pageIndex: number, questionIndex: number, columnIndex: number | null = null): RowFacts {
  return index.rows.get(rowKey(pageIndex, questionIndex, columnIndex)) ?? NO_FACTS;
}

export function buildRowFacts(set: QuestionSet, nameIndex: NameIndex): RowFactsIndex {
  const rows = new Map<string, MutableFacts>();
  set.questionPages.forEach((page, pageIndex) => {
    page.questions.forEach((question, questionIndex) => {
      rows.set(rowKey(pageIndex, questionIndex, null), { ...NO_FACTS, required: question.required });
      question.columns.forEach((column, columnIndex) => {
        rows.set(rowKey(pageIndex, questionIndex, columnIndex), { ...NO_FACTS, required: column.required });
      });
    });
  });
  const mark = (key: string, fact: keyof RowFacts) => {
    const row = rows.get(key);
    if (row) row[fact] = true;
  };

  // The entries of the name index by the upper-case name. JavaScript toUpperCase stands for .NET OrdinalIgnoreCase,
  // as in test-question-exists.
  const folded = new Map<string, NameEntry[]>();
  for (const entry of nameIndex.entries) {
    const key = entry.name.toUpperCase();
    const list = folded.get(key);
    if (list) list.push(entry);
    else folded.set(key, [entry]);
  }
  // Mark each row that a rule tests as used. For a validator, pageNames gives the rows of its page by each exact name
  // first, as Core reads a validator (SER:357). A name that is not on the page goes to the name index.
  const markTested = (rules: readonly Rule[] | null | undefined, pageNames?: ReadonlyMap<string, readonly string[]>) => {
    for (const rule of rules ?? []) {
      if (typeof rule.testQuestionName !== "string") continue;
      const onPage = pageNames?.get(rule.testQuestionName);
      if (onPage) {
        for (const key of onPage) mark(key, "usedInTrigger");
        continue;
      }
      for (const entry of folded.get(rule.testQuestionName.toUpperCase()) ?? []) mark(entryKey(entry), "usedInTrigger");
    }
  };

  set.questionPages.forEach((page, pageIndex) => {
    for (const trigger of page.questionTriggers ?? []) {
      if (typeof trigger.targetQuestion === "string") {
        for (const entry of nameIndex.byName.get(trigger.targetQuestion) ?? []) {
          if (entry.kind !== "composite") mark(entryKey(entry), "hasTriggers");
        }
      }
      if (!isHiddenTrigger(trigger.rules)) markTested(trigger.rules);
    }

    // The rows of this page by each name that a validator of the page can test: a question form name, or a bare
    // column form name. A bare column name can belong to more than one column.
    const pageNames = new Map<string, string[]>();
    const addName = (name: string | null, key: string) => {
      if (name === null) return;
      const list = pageNames.get(name);
      if (list) list.push(key);
      else pageNames.set(name, [key]);
    };
    page.questions.forEach((question, questionIndex) => {
      addName(question.formName, rowKey(pageIndex, questionIndex, null));
      question.columns.forEach((column, columnIndex) => addName(column.formName, rowKey(pageIndex, questionIndex, columnIndex)));
    });
    for (const validator of page.validators ?? []) {
      const rules = validator.rules ?? [];
      const first = rules[0]?.testQuestionName;
      const own = typeof first === "string" && rules.every((rule) => rule.testQuestionName === first) ? pageNames.get(first) : undefined;
      if (own) for (const key of own) mark(key, "hasValidators");
      else markTested(rules, pageNames);
    }
  });

  for (const trigger of set.pageTriggers ?? []) markTested(trigger.rules);
  return { rows };
}
