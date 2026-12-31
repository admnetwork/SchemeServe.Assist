import type { DocumentKind, RequestReason } from "../../domain/build/documents/requested";
import type { LeftOutReason } from "../../domain/build/documents/statement-of-fact";

// The words of the review of the documents.

export const DOCUMENT_NAMES: Readonly<Record<DocumentKind, string>> = { statement: "Statement of Fact", schedule: "Policy Schedule" };

export const REASON_TEXT: Readonly<Record<RequestReason, string>> = {
  "no-match": "Assist found no question for this item.",
  "part-only": "The document has only a part of this item.",
  "not-used": "Assist did not use this text of the specification.",
  wording: "The specification asks for this text, but does not give the words.",
  off: "This part is off.",
  "left-out": "You left this out.",
  rules: "Assist does not set when SchemeServe makes the document. Set it in SchemeServe.",
};

export const LEFT_OUT_TEXT: Readonly<Record<LeftOutReason, string>> = {
  "no-answer": "it holds no answer",
  type: "Assist cannot print this type of question",
  name: "SchemeServe cannot print a question with this system id",
  "schemeserve-page": "it is on a page of SchemeServe",
  "never-shows": "no person sees it",
  excluded: "the question set keeps it out of documents",
  "no-columns": "the table has no columns",
};

const list = new Intl.ListFormat("en-GB");
export const wholeList = (texts: readonly string[]): string => list.format(texts);
const MOST = 6;
export const listOf = (texts: readonly string[]): string => list.format(texts.length > MOST ? [...texts.slice(0, MOST), `${texts.length - MOST} more`] : texts);

// The label of a question can end with a question mark, and then the sentence needs no other mark.
export const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);
