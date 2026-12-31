import { isMultiRow, parseControlType } from "../../question-set/control-types";
import { buildNameIndex } from "../../question-set/names";
import type { Question, QuestionSet, TableColumn } from "../../question-set/types";
import { readTokens, wholeTable, writtenTokens, type AnswerField, type SyntaxFault, type TokenUse } from "./tokens";

// The check of a document file against the question set. SchemeServe accepts a file with a wrong name and prints an empty text or 0.00,
// so this check is the only one before a document prints. It permits only the tokens that Assist writes for the questions of the set.

// - unknown-name: no question, column, or fact of the case has the name.
// - not-in-block: a column outside the block of its table, or a row number outside a block.
// - block-table: a block of a name that is no table.
// - wrong-form: Assist does not write this token for the question, such as money of a text, or endorsements of a table with no key column.
export type FileFault = SyntaxFault | { kind: "unknown-name" | "not-in-block" | "block-table" | "wrong-form"; source: string };

const fieldsOf = (table: string | null, items: readonly (Question | TableColumn)[]): AnswerField[] =>
  items.flatMap(({ formName, controlType }) => {
    const type = parseControlType(controlType);
    return type === null || formName === null ? [] : [{ table, name: formName, controlType: type }];
  });

export function checkFile(html: string, set: QuestionSet): FileFault[] {
  const { byName } = buildNameIndex(set);
  const { uses, faults, blocks } = readTokens(html);
  const questions = set.questionPages.flatMap((page) => page.questions);
  const tables = questions.flatMap(({ formName, controlType, columns }) => (formName !== null && isMultiRow(controlType) ? [{ name: formName, columns, hasKey: controlType === "MultiPage" && columns.some(({ key }) => key) }] : []));
  // The tokens that can be in each place. A block can also hold those of the policy.
  const common = new Set([...writtenTokens(fieldsOf(null, questions), null), ...tables.map(({ name }) => wholeTable(name))]);
  const inBlock = new Map(tables.map((table) => [table.name, new Set(writtenTokens(fieldsOf(table.name, table.columns), table))]));

  const nameFault = ({ name, form, block }: TokenUse): "unknown-name" | "not-in-block" | null => {
    if (form === "case") return null;
    if (form === "_RowNumber" || form === "endorsements") return name === block ? null : "not-in-block";
    const entry = byName.get(name)?.[0];
    if (entry === undefined) return "unknown-name";
    const table = entry.columnIndex === null ? null : (set.questionPages[entry.pageIndex]?.questions[entry.questionIndex]?.formName ?? null);
    return table !== null && table !== block ? "not-in-block" : null;
  };
  const faultOf = (use: TokenUse): FileFault[] => {
    const kind = nameFault(use);
    if (kind !== null) return [{ kind, source: use.source }];
    return common.has(use.whole) || (use.block !== null && inBlock.get(use.block)?.has(use.whole)) ? [] : [{ kind: "wrong-form", source: use.whole }];
  };
  return [...faults, ...blocks.filter((table) => !inBlock.has(table)).map((table): FileFault => ({ kind: "block-table", source: table })), ...uses.flatMap(faultOf)];
}
