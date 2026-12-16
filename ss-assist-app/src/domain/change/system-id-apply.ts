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

// A reference that can name the changed column or another item, so Assist does not know if it must change it.
// systemId is the system id before the change. reference is the name that the reference holds.
export type SystemIdReferenceProblem = { kind: "system-id-reference-ambiguous"; systemId: string; reference: string };

// The places where a rule or a trigger can name a column by its own form name. Core's read accepts a plain column
// name as a trigger target (SER:296-301, :309) and in a validator on the same page (SER:329-368). The quote takes the
// first multi-row column <Q>_<C> whose name ends with "_" and the plain name, for the test question of a trigger, a
// page trigger, or a validator (QuoteApi/DAL/ValidationData.cs:798-808). That match is with case.
const PLAIN_COLUMN_PLACES: ReadonlySet<SetReference["place"]> = new Set(["trigger-target", "trigger-test", "page-trigger-test", "validator-test"]);

// The names that Core makes for the risk group modifiers: <Modifier>_<RiskGroup>, or the modifier form name when it
// ends with "_<RiskGroup>" (QSA/DAL/QuestionSetsData.cs:683-685, SER:1352-1357). These names belong to the modifier,
// not to a question.
function modifierNames(set: QuestionSet): string[] {
  return set.riskGroups.flatMap((group) =>
    group.modifiers.flatMap((modifier) => {
      if (!modifier.formName || !group.name) return [];
      const suffix = `_${group.name}`;
      return [modifier.formName.endsWith(suffix) ? modifier.formName : `${modifier.formName}${suffix}`];
    }),
  );
}

// The old names and the new names that a change gives. A derived name is a name that SchemeServe makes from the system
// id. For a question: each part name <Name>_<Part>, each column name <Name>_<Column> and its part names, and
// <Name>_RowCount and <Name>_DeletedRowCount for a multi-row question. For a column: the column name <Question>_<Column>
// and its part names. A row name <Question>_<Column>_Row#n follows its column name.
// A name that another item of the set has is never a derived name, because a reference with that name names the other
// item. The risk group modifier names are such names.
// For a column change, a reference that holds the plain column form name changes only when no other item can match
// it. Otherwise the renamer keeps it and records a problem.
type Renamer = { rename: (reference: SetReference) => string; problems: SystemIdReferenceProblem[] };

function systemIdRenamer(set: QuestionSet, change: ChangeSystemId, pageIndex: number, questionIndex: number, columnIndex: number | null): Renamer {
  const oldName = oldSystemId(change);
  const newName = newSystemId(change);
  const index = buildNameIndex(set);
  const owns = (entry: NameEntry) =>
    entry.pageIndex === pageIndex && entry.questionIndex === questionIndex && (columnIndex === null || entry.columnIndex === columnIndex);
  const others = new Set([...index.entries.filter((entry) => !owns(entry)), ...index.addedByCore].map((entry) => entry.name));
  for (const name of modifierNames(set)) others.add(name);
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
  if (columnIndex === null && isMultiRow(question.controlType)) {
    for (const suffix of ["RowCount", "DeletedRowCount"]) add(`${oldName}_${suffix}`, names);
  }
  const byCase = (map: Map<string, string>) => new Map([...map].map(([from, to]) => [caseKey(from), to]));
  const namesByCase = byCase(names);
  const columnNamesByCase = byCase(columnNames);

  // The own form name of the column, for a column change. A plain name can name each multi-row column whose name ends
  // with "_<plain name>", and each question with that form name. A plain reference changes only when its old name names
  // one item in the set before the change, and its new name names one item in the set after the change.
  const oldColumn = columnIndex === null ? null : question.columns[columnIndex].formName;
  const plainMatchCount = (plain: string, entries: readonly NameEntry[]) =>
    entries.filter((entry) => (entry.kind === "column" && entry.multiRow && entry.name.endsWith(`_${plain}`)) || (entry.kind === "question" && entry.name === plain)).length;
  const plainMatches = oldColumn === null ? 0 : plainMatchCount(oldColumn, index.entries);
  // The set after the change has the entries of the other items, and the changed column under <Q>_<new>, which
  // always ends with "_<new>".
  const newPlainMatches = oldColumn === null ? 0 : plainMatchCount(change.newName, index.entries.filter((entry) => !owns(entry))) + 1;
  const problems: SystemIdReferenceProblem[] = [];

  const rename = (reference: SetReference): string => {
    const { name, ignoreCase, place } = reference;
    if (oldColumn !== null) {
      if (place === "cover-source-column") {
        const own = reference.pageIndex === pageIndex && reference.questionIndex === questionIndex && caseKey(name) === caseKey(oldColumn);
        return own ? change.newName : name;
      }
      if (PLAIN_COLUMN_PLACES.has(place) && name === oldColumn) {
        if (plainMatches === 1 && newPlainMatches === 1) return change.newName;
        if (!problems.some((problem) => problem.reference === name)) problems.push({ kind: "system-id-reference-ambiguous", systemId: oldName, reference: name });
        return name;
      }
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
  return { rename, problems };
}

// Change the system id in the set, and each reference inside the set to the old system id or a derived name. It changes
// the set in place. checkOneChange finds the question and the column first, so the apply finds them too. problems
// holds each reference that Assist cannot change with certainty. The caller must not use the set when it has one.
export function applySystemIdChange(set: QuestionSet, change: ChangeSystemId): { set: QuestionSet; problems: SystemIdReferenceProblem[] } {
  for (const [pageIndex, page] of set.questionPages.entries()) {
    const questionIndex = page.questions.findIndex((item) => item.formName === change.formName);
    if (questionIndex === -1) continue;
    const question = page.questions[questionIndex];
    let columnIndex: number | null = null;
    if (change.column !== undefined) {
      columnIndex = question.columns.findIndex((item) => item.formName === change.column);
      if (columnIndex === -1) throw new Error("The column is not in the question.");
    }
    const renamer = systemIdRenamer(set, change, pageIndex, questionIndex, columnIndex);
    if (columnIndex === null) question.formName = change.newName;
    else question.columns[columnIndex].formName = change.newName;
    mapSetReferences(set, renamer.rename);
    return { set, problems: renamer.problems };
  }
  throw new Error("The question is not in the set.");
}
