import type { ResultLine } from "../../domain/rule-test/actions";
import type { RuleTestResult } from "../../domain/rule-test/run";
import type { RuleAction } from "../../domain/rules/types";
import { DOCUMENT_NAME } from "../../domain/rules/document-actions";
import { documentEmail } from "../../domain/rules/document-email";
import { actionWords, type QuestionTexts, type WordPart, type Words } from "../../domain/rules/words";

// The words of one line of the combined result, artboard R06 (row RT6 of slice 19). They are the words of the rules view.
// An action type with no words from code gives its type and the names of its values in plain words. The names as SchemeServe
// has them show in Debug.

const text = (value: string): WordPart => ({ kind: "text", text: value });

const PLAIN_NAMES: Readonly<Record<string, string>> = {
  QuestionName: "question",
  AnswerValue: "answer",
  EndorsementValue: "endorsement",
  AuthLevel: "authority level",
  DocumentName: "document",
};

// "EmailTemplateSystemName" gives "email template system name".
export function plainName(name: string): string {
  return PLAIN_NAMES[name] ?? name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
}

const QUESTION_PARAMETERS: readonly string[] = ["QuestionName", "QuestionName1"];

export function resultActions(result: Pick<RuleTestResult, "trace">): Map<string, RuleAction> {
  return new Map(result.trace.flatMap(({ rule }) => rule.actions.map((action) => [`${rule.ruleId}-${action.actionId}`, action] as const)));
}

export function resultWords(line: ResultLine, action: RuleAction | undefined, names: QuestionTexts): Words {
  const words = action === undefined ? null : actionWords(action, names);
  if (words !== null) {
    // The words of Refer and Decline leave out the reason.
    const reason = line.parameters.find(({ name }) => name === "Reason")?.value;
    return reason === undefined ? words : [...words, text(`: “${reason}”`)];
  }
  const values = line.parameters.filter(({ value }) => value.trim() !== "").flatMap(({ name, value }, index): WordPart[] => {
    const found = QUESTION_PARAMETERS.includes(name) ? names.get(value) : undefined;
    return [text(`${index === 0 ? ": " : ", "}${plainName(name)} `), found === undefined ? { kind: "name", text: value } : { kind: "question", text: found }];
  });
  return [text(line.actionType), ...values];
}

// The line of the Emails group for a document. sends is false for a value such as "true", which sends no email. Null for a document that
// sends none by its rule, and for another action.
export type DocumentEmailLine = { words: Words; sends: boolean };

export function documentEmailLine({ kind, parameters }: Pick<ResultLine, "kind" | "parameters">): DocumentEmailLine | null {
  if (kind !== "document") return null;
  const { sends, isExpected, words } = documentEmail(parameters);
  if (!sends && isExpected) return null;
  const document = parameters.find(({ name }) => name === DOCUMENT_NAME)?.value;
  return { words: [...(document === undefined ? [text("A document ")] : [text("Document "), { kind: "name" as const, text: document }, text(" ")]), ...words], sends };
}
