import { answerType } from "./spec-answer-types";
import { isRule, type ChecklistItem, type ChecklistSection } from "./spec-checklist";
import { resolveCondition, type ResolvedCondition } from "./spec-condition-text";
import { PAGE_LINES } from "./spec-quote";
import { plainWords } from "./spec-texts";

// The condition of a whole table, in a sentence beside it: "Show the table only if K1 is Yes", or "If so, we want a table of the walks" (slice 11
// Tasks 33 and 39). A row of the checklist cannot hold it. The needs of a plan (spec-condition-needs.ts) and the compare of a build use it.
//
// Code reads a sentence only when the table is what it shows, asks for, or needs. "If a dog is ill, say so in the table" is about one item.

// shownBy is null when code cannot read the question and its answers for certain.
export type TableCondition = { text: string; shownBy: ResolvedCondition | null };

const NAME = String.raw`(?:(?!(?:of|in|on|at|for|to|with|by|from|and|or|if|when|where|unless)\b)[\p{L}\p{N}'’“”"-]+\s+){0,4}`;
const TABLE = String.raw`${NAME}(?:table|list|schedule|grid)\b(?:\s+["“][^"”]*["”]|\s+(?:below|above)|\s+(?:of|for|about|with)\s+[^,;:]*?)?`;
const ASK = String.raw`(?:show|display|ask(?:\s+for)?|complete|fill\s+in|give(?:\s+us)?|provide|include|request|use|want|need)`;
const WHEN = String.raw`(?:if|when|where|unless)`;
const IS_SHOWN = String.raw`(?:(?:is|are|applies|apply|shows|appears|(?:should|must|will)\s+be)\s+)(?:(?:only|also|shown|displayed|visible|asked(?:\s+for)?|needed|required|relevant|applicable|completed|used)\s+)*`;
const POLITE = String.raw`(?:(?:then|please|also|only|we|you|they|the\s+(?:broker|client)|must|should|will|would|like|to)\s+)*`;
const FORMS = [
  // "Show the table only if K1 is Yes."
  String.raw`^${POLITE}${ASK}\s+${TABLE},?\s+(?:only\s+)?(?<when>${WHEN}\s+.+)$`,
  // "This table is only shown when K1 is Yes."
  String.raw`^${TABLE}\s+${IS_SHOWN}(?<when>${WHEN}\s+.+)$`,
  // "If K1 is Yes, we need a table of the walks" and "If K1 is Yes, the table applies."
  String.raw`^(?<when>${WHEN}\s+.+?),\s*${POLITE}(?:${ASK}\s+${TABLE}|${TABLE}\s+(?:is|are|applies|apply|shows|appears|should|must|will)\b)`,
].map((source) => new RegExp(source, "iu"));

// "If so", and "If the answer is yes". They are about the question directly before.
const IF_YES = /^(?:if|when|where) (?:so|yes|(?:the answer|it|this|that) is (?:a )?yes)$/;

const oneLine = (text: string) => text.replace(PAGE_LINES, " ").replace(/\s+/g, " ").trim();
// A new line ends a sentence only after an empty line or before a bullet, because the text of a PDF has a line end in each sentence.
const sentencesOf = ({ notRead }: ChecklistSection): string[] =>
  notRead.filter(({ kind }) => kind === "text").flatMap(({ text }) => text.replace(PAGE_LINES, " ").split(/\r?\n[ \t]*\r?\n|\r?\n(?=[ \t]*(?:[-*•]|\d+[.)])\s)/)).flatMap((part) => oneLine(part.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "")).split(/(?<=[.!?;])\s+/));

// The one yes/no question that a model read in the sentence, with the answer "Yes".
function yesTo(sentence: string | undefined, items: readonly ChecklistItem[]): ResolvedCondition | null {
  if (sentence === undefined) return null;
  const [item, other] = items.filter(({ from }) => from !== undefined && oneLine(from.sentence) === sentence);
  return item === undefined || other !== undefined || item.type === null || answerType(item.type).kind !== "yes-no" ? null : { itemId: item.id, answers: ["Yes"] };
}

// The conditions of the tables that the text of a section gives. items has the questions of all sections.
export function tableConditions(section: ChecklistSection, items: readonly ChecklistItem[]): TableCondition[] {
  const sentences = sentencesOf(section);
  return sentences.flatMap((sentence, index): TableCondition[] => {
    const words = sentence.replace(/[.;:]$/, "");
    const when = isRule(sentence) ? undefined : FORMS.map((form) => form.exec(words)?.groups?.when).find((found) => found !== undefined);
    if (when === undefined) return [];
    if (!IF_YES.test(plainWords(when).trim())) return [{ text: sentence, shownBy: resolveCondition(when, { id: "", sectionId: section.sectionId, condition: null }, items) }];
    const before = sentences[index - 1];
    return [{ text: before === undefined ? sentence : `${before} ${sentence}`, shownBy: yesTo(before, section.items) }];
  });
}
