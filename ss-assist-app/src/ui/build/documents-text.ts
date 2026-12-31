import type { DocumentKind, RequestReason } from "../../domain/build/documents/requested";
import type { SpecUnit } from "../../domain/build/rules/units";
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
  times: "Assist did not understand all of this text, so it uses its default. To change the times, use the card of the document.",
  rules: "SchemeServe does not make the document at each of these times. You can change the times of the document.",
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

// A text of the specification with its section, and each cell with the name of its column.
export const textOf = (unit: SpecUnit) => `${unit.sectionTitle}: ${unit.cells.length > 0 ? unit.cells.map((cell, index) => (cell === "" ? "" : unit.header[index] ? `${unit.header[index]}: ${cell}` : cell)).filter((cell) => cell !== "").join("; ") : unit.text}`;

const list = new Intl.ListFormat("en-GB");
export const wholeList = (texts: readonly string[]): string => list.format(texts);
const MOST = 6;
export const listOf = (texts: readonly string[]): string => list.format(texts.length > MOST ? [...texts.slice(0, MOST), `${texts.length - MOST} more`] : texts);

// The label of a question can end with a question mark, and then the sentence needs no other mark.
export const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);
