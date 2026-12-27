import { counted } from "../chat/index-text";
import type { DocxText } from "../office/docx";
import type { MarkdownBlock } from "../office/markdown";
import { itemWords, type Specification, type SpecSection } from "./document";
import { REFUSALS, SUMMARY_PARTS, type Refusal, type SchemeSummary, type SummaryItem, type SummaryPart, type SummarySentence, type SummaryUnit } from "./summary";

// The summary in the document (slice 13 Task 33): its words, for the page and for the files.

export const PART_TITLE: Readonly<Record<SummaryPart, string>> = {
  covers: "What the product covers",
  audience: "Who it is for",
  refers: "What it refers",
  declines: "What it declines",
};

export const NO_SENTENCE = "The summary has no sentence here. That does not prove that the scheme has nothing here.";

// Why Assist refused a sentence. It stands after the number of the sentences.
const REFUSAL_TEXT: Readonly<Record<Refusal, string>> = {
  "no-item": "named no item",
  "unknown-item": "named an item that does not exist",
  figure: "had a number, an amount, a percentage, or a date that its items do not have",
  note: "did not keep the words of an author apart from the facts",
  decision: "said that the product refers or declines, and its items do not say so",
};

export const summaryItemWords = ({ kind, source }: SummaryItem): string => (kind === "note" ? `author's note on ${itemWords(source)}` : itemWords(source));
const itemList = (items: readonly SummaryItem[]): string => items.map(summaryItemWords).join(", ");

// The mark of a sentence, before its items.
export const markText = ({ isEdited }: Pick<SummarySentence, "isEdited">): string =>
  isEdited ? "Edited by a person, and not checked. The sentence of the model named: " : "Written by the model from the items named: ";

// Such as "unit 2 (rule 5001 to rule 5400, 410 items)".
export function unitWords({ number, items }: SummaryUnit): string {
  const [first, last] = [items[0]!, items.at(-1)!].map(({ source }) => itemWords(source));
  return `unit ${number} (${first === last ? first : `${first} to ${last}`}, ${counted(items.length, "item")})`;
}

// What the summary does not have, one text for each line. The caller lists the rules that no sentence names.
export function coverageTexts({ sentences, units, refused, unnamed, deciding, input }: SchemeSummary): string[] {
  const total = REFUSALS.reduce((sum, reason) => sum + refused[reason], 0);
  const reasons = REFUSALS.filter((reason) => refused[reason] > 0).map((reason) => `${refused[reason]} ${REFUSAL_TEXT[reason]}`);
  const removed = sentences.filter(({ text }) => text.trim() === "").length;
  const unitsIn = (wanted: string) => units.filter(({ state }) => state === wanted).map(({ unit }) => unitWords(unit));
  const [open, empty] = [unitsIn("no-answer"), unitsIn("no-sentence")];
  return [
    ...(open.length === 0 ? [] : [`The model gave no answer for ${counted(open.length, "unit")} of ${units.length}: ${open.join("; ")}. The summary has nothing from there.`]),
    ...(empty.length === 0 ? [] : [`The model answered, but no sentence shows for ${counted(empty.length, "unit")} of ${units.length}: ${empty.join("; ")}. Read these items yourself.`]),
    total === 0 ? "Assist refused no sentence of the model." : `Assist refused ${counted(total, "sentence")} of the model: ${reasons.join("; ")}.`,
    ...(removed === 0 ? [] : [`A person removed ${counted(removed, "sentence")}.`]),
    deciding === 0
      ? "The model got no rule that refers or declines."
      : unnamed.length === 0
        ? "Each rule that refers or declines is in a sentence."
        : `${unnamed.length} of ${counted(deciding, "rule")} that ${deciding === 1 ? "refers or declines is" : "refer or decline are"} in no sentence.`,
    ...inputTexts(input),
  ];
}

// What did not go to the model.
export function inputTexts({ rulesOff, notesLeft, held }: SchemeSummary["input"]): string[] {
  return [
    ...(rulesOff === 0 ? [] : [`${counted(rulesOff, "rule")} did not go to the model, because ${rulesOff === 1 ? "it does" : "they do"} not run.`]),
    ...(notesLeft === 0 ? [] : [`${counted(notesLeft, "note")} did not go to the model, because the item of ${notesLeft === 1 ? "the note" : "each note"} did not go.`]),
    ...(held === 0 ? [] : [`Assist held back a part of ${counted(held, "item")}, because the part can hold a password, a key, or a bank number.`]),
  ];
}

const bullets = (items: readonly DocxText[]): MarkdownBlock => ({ kind: "list", ordered: false, items });
const heading = (text: string): MarkdownBlock => ({ kind: "heading", level: 3, text });

function summarySection(summary: SchemeSummary): SpecSection {
  const { sentences, unnamed } = summary;
  const parts = SUMMARY_PARTS.map((part) => {
    const own = sentences.filter((sentence) => sentence.part === part && sentence.text.trim() !== "");
    const lines = own.map((sentence): DocxText => [sentence.text.trim(), ` (${markText(sentence)}${itemList(sentence.items)}.)`]);
    return { items: 0, blocks: [heading(PART_TITLE[part]), lines.length === 0 ? ({ kind: "paragraph", text: NO_SENTENCE } as const) : bullets(lines)] };
  });
  const missing = [...coverageTexts(summary), ...(unnamed.length === 0 ? [] : [`The rules in no sentence: ${itemList(unnamed)}.`])];
  return { id: "summary", title: "Summary", layer: "summary", entries: [...parts, { items: 0, blocks: [heading("What the summary does not have"), bullets(missing)] }] };
}

// The document with the summary directly after the scheme. Without a summary, the caller uses the document as it is.
export function withSummary(document: Specification, summary: SchemeSummary): Specification {
  const [first, ...rest] = document.sections;
  const section = summarySection(summary);
  const own = document.gapLine === undefined ? section : { ...section, lead: `${document.gapLine} The summary can miss what stands there.` };
  return { ...document, sections: [first!, own, ...rest] };
}
