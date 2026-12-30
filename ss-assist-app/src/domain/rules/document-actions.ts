import type { RuleAction } from "./types";

// The document actions of a rule, shared by the rule checks two-document-rules and missing-reference.
// Query B gives the four action type names (type ids 23, 65, 44, 45). The action type name gives the recipient kind.
// Reading DOCUMENT_NAME_PARAMETER: each of the four types names its document in the DocumentName parameter.
// Query D1 shows DocumentName on Generate Document only (docs/core-contract-questions.md, queries B and D1).

export const DOCUMENT_ACTION_TYPES: ReadonlyMap<string, string> = new Map([
  ["Generate Document", "document only"],
  ["Generate document and send to agent", "to agent"],
  ["Generate document and send to client", "to client"],
  ["Generate document and send to client and agent", "to client and agent"],
]);

// The parameter that names the document. Reading DOCUMENT_NAME_PARAMETER.
export const DOCUMENT_NAME = "DocumentName";

export function isDocumentAction(action: RuleAction): action is RuleAction & { actionTypeName: string } {
  return action.actionTypeName !== null && DOCUMENT_ACTION_TYPES.has(action.actionTypeName);
}

// The items whose name is the document name of a rule. An exact name wins. With none, a space at the end of either name
// does not count: a person cannot see it, and SQL Server ignores it in a comparison. A space inside the name and the
// case still count. No source of the run-time match of DocumentName is known.
export function byDocumentName<T extends { name: string | null }>(items: readonly T[], name: string): T[] {
  const exact = items.filter((item) => item.name === name);
  return exact.length > 0 ? exact : items.filter((item) => item.name !== null && item.name.trimEnd() === name.trimEnd());
}
