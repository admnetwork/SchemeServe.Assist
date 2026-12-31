import { isMultiRow, parseControlType, type ControlType } from "../../question-set/control-types";
import { buildNameIndex, type NameEntry } from "../../question-set/names";
import type { QuestionSet } from "../../question-set/types";
import { formsOf, readTokens, type SyntaxFault, type TokenUse } from "./tokens";

// The check of a document file against the question set. SchemeServe accepts a file with a wrong name and prints an empty text or 0.00,
// so this check is the only one before a document prints.

// - unknown-name: no question, column, or fact of the case has the name.
// - not-in-block: a column outside the block of its table, or a row number outside a block.
// - block-table: a block of a name that is no table.
// - wrong-form: the form does not fit the type, such as money of a text, or endorsements of a table with no key column.
export type FileFault = SyntaxFault | { kind: "unknown-name" | "not-in-block" | "block-table" | "wrong-form"; source: string };

function typeOf(set: QuestionSet, { pageIndex, questionIndex, columnIndex }: NameEntry): ControlType | null {
  const question = set.questionPages[pageIndex]?.questions[questionIndex];
  return parseControlType((columnIndex === null ? question?.controlType : question?.columns[columnIndex]?.controlType) ?? null);
}

export function checkFile(html: string, set: QuestionSet): FileFault[] {
  const { byName } = buildNameIndex(set);
  const { uses, faults, blocks } = readTokens(html);
  const tables = new Set(set.questionPages.flatMap(({ questions }) => questions.filter(({ controlType }) => isMultiRow(controlType)).map(({ formName }) => formName)));
  // SchemeServe prints no endorsement of a row without a key column.
  const keyed = new Set(set.questionPages.flatMap(({ questions }) => questions.filter((question) => question.controlType === "MultiPage" && question.columns.some(({ key }) => key)).map(({ formName }) => formName)));
  const nameFault = ({ name, form, block, source }: TokenUse): FileFault[] => {
    if (form === "case") return [];
    if (form === "_RowNumber") return name === block ? [] : [{ kind: "not-in-block", source }];
    if (form === "endorsements") {
      if (name !== block) return [{ kind: "not-in-block", source }];
      return keyed.has(name) ? [] : [{ kind: "wrong-form", source }];
    }
    const entry = byName.get(name)?.[0];
    if (entry === undefined) return [{ kind: "unknown-name", source }];
    const table = entry.columnIndex === null ? null : (set.questionPages[entry.pageIndex]?.questions[entry.questionIndex]?.formName ?? null);
    if (table !== null && table !== block) return [{ kind: "not-in-block", source }];
    const type = typeOf(set, entry);
    const forms = entry.kind === "composite" ? ["_Value"] : tables.has(name) ? ["plain"] : type === null ? [] : formsOf(type);
    return forms.includes(form) ? [] : [{ kind: "wrong-form", source }];
  };
  return [...faults, ...blocks.filter((table) => !tables.has(table)).map((table): FileFault => ({ kind: "block-table", source: table })), ...uses.flatMap(nameFault)];
}
