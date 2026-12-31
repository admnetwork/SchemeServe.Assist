import type { ResultLine } from "../../domain/rule-test/actions";
import type { RuleTestResult } from "../../domain/rule-test/run";
import type { RuleAction } from "../../domain/rules/types";
import { DOCUMENT_NAME } from "../../domain/rules/document-actions";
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
  const values = line.parameters.flatMap(({ name, value }, index): WordPart[] => {
    const found = QUESTION_PARAMETERS.includes(name) ? names.get(value) : undefined;
    return [text(`${index === 0 ? ": " : ", "}${plainName(name)} `), found === undefined ? { kind: "name", text: value } : { kind: "question", text: found }];
  });
  return [text(line.actionType), ...values];
}

// The email that a document action also sends. The case page has the same sentences (jobs/case/consequence-words.ts). The rule engine
// sends one when the rule has no SendEmail value, for each document action (docs/rule-engine.md, "Actions").
const DOCUMENT_EMAIL_WORDS = {
  sends: (template: string | undefined) => (template === undefined ? "also sends an email, and Assist cannot read its template" : "also sends an email with template "),
  sendsNoValue: (template: string | undefined) => `also sends an email, because SendEmail has no value${template === undefined ? "" : ", with template "}`,
} as const;

// isCertain is false when Assist cannot read SendEmail. Null for a document that sends no email, and for another action.
export type DocumentEmail = { words: Words; isCertain: boolean };

export function documentEmail({ kind, parameters }: Pick<ResultLine, "kind" | "parameters">): DocumentEmail | null {
  if (kind !== "document") return null;
  const valueOf = (name: string) => parameters.find((item) => item.name === name)?.value;
  const [document, template, send] = [valueOf(DOCUMENT_NAME), valueOf("EmailTemplateSystemName"), valueOf("SendEmail")];
  const name = (value: string | undefined): Words => (value === undefined ? [] : [{ kind: "name", text: value }]);
  const lower = send?.trim().toLowerCase();
  if (lower === "false") return null;
  if (send !== undefined && lower !== "true") {
    const lead = document === undefined ? "a document" : "document ";
    return { words: [text(`Assist cannot read if ${lead}`), ...name(document), text(" also sends an email. SendEmail is "), ...name(send), ...(template === undefined ? [] : [text(", with template "), ...name(template)])], isCertain: false };
  }
  const sentence = send === undefined ? DOCUMENT_EMAIL_WORDS.sendsNoValue(template) : DOCUMENT_EMAIL_WORDS.sends(template);
  return { words: [text(document === undefined ? "A document" : "Document "), ...name(document), text(` ${sentence}`), ...name(template)], isCertain: true };
}
