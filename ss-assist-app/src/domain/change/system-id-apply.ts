import { isMultiRow } from "../question-set/control-types";
import { buildNameIndex, type NameEntry } from "../question-set/names";
import type { QuestionSet } from "../question-set/types";
import { newSystemId, oldSystemId, type ChangeSystemId } from "./one-change";
import { mapSetReferences, type SetReference } from "./remove-effects";

// The apply of a change of a system id, and the change of each reference inside the set. Spec:
// docs/specs/doing/slice-15-system-id-change.md, "References". Plan: docs/specs/doing/slice-15-system-id-change-plan.md,
// Task 2. Source: ../SchemeServe.Core at 247c7db46. SER is QSA/BLL/QuestionSetSerializerService.cs.
// Core's save rewrites no reference (SER:903-1110), so Assist changes each one in the set that it saves.
// The references outside the set, such as rules and ratings, are slice 15 Task 3.

// A key for a match with no case.
function caseKey(name: string): string {
  return name.toUpperCase();
}

const ROW_SUFFIX = /^(.*)_Row#(\d+)$/;

// The old names and the new names that a change gives. A derived name is a name that SchemeServe makes from the system
// id. For a question: each part name <Name>_<Part>, each column name <Name>_<Column> and its part names, <Name>_RowCount
// and <Name>_DeletedRowCount for a multi-row question, and <Name>_<RiskGroup> for each risk group. For a column: the
// column name <Question>_<Column> and its part names. A row name <Question>_<Column>_Row#n follows its column name.
// A name that another item of the set has is never a derived name, because a reference with that name names the other
// item.
type Renamer = (reference: SetReference) => string;

function systemIdRenamer(set: QuestionSet, change: ChangeSystemId, pageIndex: number, questionIndex: number, columnIndex: number | null): Renamer {
  const oldName = oldSystemId(change);
  const newName = newSystemId(change);
  const index = buildNameIndex(set);
  const owns = (entry: NameEntry) =>
    entry.pageIndex === pageIndex && entry.questionIndex === questionIndex && (columnIndex === null || entry.columnIndex === columnIndex);
  const others = new Set([...index.entries.filter((entry) => !owns(entry)), ...index.addedByCore].map((entry) => entry.name));
  const renamed = (name: string) => `${newName}${name.slice(oldName.length)}`;

  const names = new Map<string, string>();
  const columnNames = new Map<string, string>();
  const add = (name: string, to: Map<string, string>) => {
    if (!others.has(name) && name.startsWith(oldName)) to.set(name, renamed(name));
  };
  for (const entry of index.entries.filter(owns)) {
    add(entry.name, names);
    if (entry.kind === "column") add(entry.name, columnNames);
  }
  const question = set.questionPages[pageIndex].questions[questionIndex];
  if (columnIndex === null) {
    if (isMultiRow(question.controlType)) for (const suffix of ["RowCount", "DeletedRowCount"]) add(`${oldName}_${suffix}`, names);
    for (const group of set.riskGroups) if (group.name) add(`${oldName}_${group.name}`, names);
  }
  const byCase = (map: Map<string, string>) => new Map([...map].map(([from, to]) => [caseKey(from), to]));
  const namesByCase = byCase(names);
  const columnNamesByCase = byCase(columnNames);

  // The own form name of the column, for a column change. A validator on the same page and a charge or a modifier of
  // the question can hold it.
  const oldColumn = columnIndex === null ? null : question.columns[columnIndex].formName;
  const page = set.questionPages[pageIndex];
  const pageNames = new Set<string>();
  page.questions.forEach((item, itemIndex) => {
    if (item.formName) pageNames.add(item.formName);
    item.columns.forEach((entry, entryIndex) => {
      if (entry.formName && !(itemIndex === questionIndex && entryIndex === columnIndex)) pageNames.add(entry.formName);
    });
  });

  return (reference) => {
    const { name, ignoreCase, place } = reference;
    if (oldColumn !== null) {
      if (place === "cover-source-column") {
        const own = reference.pageIndex === pageIndex && reference.questionIndex === questionIndex && caseKey(name) === caseKey(oldColumn);
        return own ? change.newName : name;
      }
      if (place === "validator-test" && reference.pageIndex === pageIndex && name === oldColumn && !pageNames.has(oldColumn)) return change.newName;
    }
    if (place === "cover-source-column" || others.has(name)) return name;
    const key = ignoreCase ? caseKey(name) : name;
    const exact = (ignoreCase ? namesByCase : names).get(key);
    if (exact !== undefined) return exact;
    const row = ROW_SUFFIX.exec(name);
    if (row) {
      const base = (ignoreCase ? columnNamesByCase : columnNames).get(ignoreCase ? caseKey(row[1]) : row[1]);
      if (base !== undefined) return `${base}_Row#${row[2]}`;
    }
    return name;
  };
}

// Change the system id in the set, and each reference inside the set to the old system id or a derived name. It changes
// the set in place. checkOneChange finds the question and the column first, so the apply finds them too.
export function applySystemIdChange(set: QuestionSet, change: ChangeSystemId): QuestionSet {
  for (const [pageIndex, page] of set.questionPages.entries()) {
    const questionIndex = page.questions.findIndex((item) => item.formName === change.formName);
    if (questionIndex === -1) continue;
    const question = page.questions[questionIndex];
    let columnIndex: number | null = null;
    if (change.column !== undefined) {
      columnIndex = question.columns.findIndex((item) => item.formName === change.column);
      if (columnIndex === -1) throw new Error("The column is not in the question.");
    }
    const rename = systemIdRenamer(set, change, pageIndex, questionIndex, columnIndex);
    if (columnIndex === null) question.formName = change.newName;
    else question.columns[columnIndex].formName = change.newName;
    mapSetReferences(set, rename);
    return set;
  }
  throw new Error("The question is not in the set.");
}
