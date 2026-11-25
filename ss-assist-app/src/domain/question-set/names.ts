import { compositeSuffixes, isMultiRow } from "./control-types";
import type { QuestionSet } from "./types";

// The names that Core uses as identifiers in a question set.
// Source: ../SchemeServe.Core at 247c7db46. QSS is SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs.
// Each name match is case-sensitive. Core keeps the names in a HashSet<string> or a List<string> with the default
// (ordinal) comparer. QSS:371, QSA/BLL/QuestionSetSerializerService.cs:917.

// "question": a question form name.
// "column": a "<question>_<column>" name. QSS:419, QSA/BLL/QuestionSetSerializerService.cs:298-300.
// "composite": a "<name>_<suffix>" name that Core generates for a composite type. QSS:403-413, :446-456.
export type NameKind = "question" | "column" | "composite";

export type NameEntry = {
  name: string;
  kind: NameKind;
  pageId: string | null;
  // The positions start at 0. columnIndex is null for a question name and for a generated name of a question.
  pageIndex: number;
  questionIndex: number;
  columnIndex: number | null;
  // For a generated name: the name that Core adds the suffix to, and the suffix. Null for other kinds.
  owner: string | null;
  suffix: string | null;
  // True when the type of the question is multi-row. Core's save check reads the columns only then. QSS:415.
  multiRow: boolean;
};

export type NameIndex = {
  // The names in the order of Core's save check: each question name, then the generated names of the question,
  // then for each column its name and its generated names. QSS:372-457.
  entries: readonly NameEntry[];
  // The entries for each name, in the same order.
  byName: ReadonlyMap<string, readonly NameEntry[]>;
};

// List every question name, every "<question>_<column>" name, and every generated name.
// Core generates a name for a composite question of any type, and for a composite column only when the
// question is multi-row (QSS:403-413, :415, :446-456). A column of a question that is not multi-row is listed,
// because Core's serializer counts it (QSA/BLL/QuestionSetSerializerService.cs:1094-1105).
// A question or a column with no form name is not listed. Core refuses a missing form name
// (QSA/Models/QuestionSets/Question.cs:107-108, QSA/Models/QuestionSets/TableColumn.cs:24-25), and the
// required-fields check reports it.
export function buildNameIndex(set: QuestionSet): NameIndex {
  const entries: NameEntry[] = [];
  set.questionPages.forEach((page, pageIndex) => {
    const pageId = page.questionPageId;
    page.questions.forEach((question, questionIndex) => {
      const questionName = question.formName;
      if (questionName === null) return;
      const multiRow = isMultiRow(question.controlType);
      const base = { pageId, pageIndex, questionIndex, multiRow };
      entries.push({ ...base, name: questionName, kind: "question", columnIndex: null, owner: null, suffix: null });
      for (const suffix of compositeSuffixes(question.controlType)) {
        entries.push({ ...base, name: `${questionName}_${suffix}`, kind: "composite", columnIndex: null, owner: questionName, suffix });
      }
      question.columns.forEach((column, columnIndex) => {
        if (column.formName === null) return;
        const columnName = `${questionName}_${column.formName}`;
        entries.push({ ...base, name: columnName, kind: "column", columnIndex, owner: null, suffix: null });
        if (!multiRow) return;
        for (const suffix of compositeSuffixes(column.controlType)) {
          entries.push({ ...base, name: `${columnName}_${suffix}`, kind: "composite", columnIndex, owner: columnName, suffix });
        }
      });
    });
  });

  const byName = new Map<string, NameEntry[]>();
  for (const entry of entries) {
    const list = byName.get(entry.name);
    if (list) list.push(entry);
    else byName.set(entry.name, [entry]);
  }
  return { entries, byName };
}

// The form names of a set: each question form name and each "<question>_<column>" name, for every question type.
// Core builds this list from the last saved set as existingQuestionSystemIds (QSS:352-368), and exempts these names
// from the reserved-name and whitespace checks. Pass the last saved set to get Core's list.
// A missing form name is skipped, as in buildNameIndex.
export function formNames(set: QuestionSet): ReadonlySet<string> {
  const names = new Set<string>();
  for (const page of set.questionPages) {
    for (const question of page.questions) {
      if (question.formName === null) continue;
      names.add(question.formName);
      for (const column of question.columns) {
        if (column.formName !== null) names.add(`${question.formName}_${column.formName}`);
      }
    }
  }
  return names;
}
