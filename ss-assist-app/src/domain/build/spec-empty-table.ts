import type { Checklist, ChecklistItem, ChecklistSection } from "./spec-checklist";
import { hasConditionWords, isRule } from "./spec-checklist";
import { stem as withoutPlural } from "./spec-place-words";
import { contentWords } from "./spec-texts";

// If the specification says that a list can have no item (slice 11 Tasks 33 and 35). SchemeServe always checks the first row of a MultiPage, so a
// required column refuses each quote with no item. Code then makes the columns optional.
//
// That change is wrong when the list always has an item, so code needs a certain proof. Only words about the list count: "the dogs, if any", "if there
// are no dogs", and "zero or more dogs". "If any dog on the list bites, give its vet" is about one item, and it says nothing about an empty list. When
// the words can be about an empty list, code changes nothing, and the person gets the sentence.

export type EmptyWords = { isCertain: boolean; text: string };

const NO_ITEM = contentWords("each every all give details detail information below above list table schedule section page following new other question answer name");
const LIST = "\u0001";
const stem = (word: string) => (word === "people" ? "person" : withoutPlural(word));
const WORD = /[\p{L}\p{N}]+/gu;
// The items of a table, such as "dog" for "Details of each dog in the kennel". It is the last word before the first link word that names an item. The
// words before it can be a part of the name, such as "extra" of "Extra helpers".
function itemOf(tableText: string): { noun: string; before: ReadonlySet<string> } | null {
  for (const part of tableText.toLowerCase().split(/\b(?:of|in|on|at|for|to|with|by|from|that|which|who)\b|[,;:()]/)) {
    const words = (part.match(WORD) ?? []).filter((word) => contentWords(word).size > 0 && ![...contentWords(word)].some((one) => NO_ITEM.has(one))).map(stem);
    if (words.length > 0) return { noun: words.at(-1)!, before: new Set(words.slice(0, -1)) };
  }
  return null;
}
// "Details of the dogs" and "Dogs" are the same list, and "The walks of each dog" is another one.
export const isSameList = (a: string, b: string): boolean => itemOf(a) !== null && itemOf(a)?.noun === itemOf(b)?.noun;
// The text with one mark for each name of the items.
function marked(text: string, tableText: string): string {
  const item = itemOf(tableText);
  if (item === null) return text;
  const isBefore = (word: string) => item.before.has(stem(word.toLowerCase()));
  return text.replace(/[\p{L}\p{N}]+(?:[ -][\p{L}\p{N}]+)*/gu, (run) => {
    const out: string[] = [];
    for (const word of run.split(/([ -])/)) {
      if (stem(word.toLowerCase()) !== item.noun) {
        out.push(word);
        continue;
      }
      while (out.length > 1 && isBefore(out.at(-2)!)) out.splice(-2);
      out.push(LIST);
    }
    return out.join("");
  });
}

const END = String.raw`(?=\s*(?:$|[.,;:!?)\]]))`;
const OF_LIST = String.raw`(?:(?:list|table|schedule|section) of (?:the |all )?${LIST}|${LIST}(?: (?:list|table|schedule|section|details))?)`;
const CERTAIN = [
  // "List the dogs, if any." and "Dogs (if there are any)".
  String.raw`${LIST}[\s,(\u2013\u2014-]*(?:if|where|when) (?:there (?:is|are) )?any${END}`,
  // "If there are no dogs, go on." A word after the dogs, such as "under one year", limits which dogs.
  String.raw`\b(?:if|where|when) there (?:is|are) (?:any|no) ${LIST}${END}`,
  String.raw`\b(?:if|where|when) any ${LIST}${END}`,
  String.raw`\b(?:zero|no|none|nil|0) or more ${LIST}`,
  String.raw`${LIST}[\s,(]*or none\b`,
  String.raw`(?:^|[,;:.]\s*)(?:the |all |these |this |our )?${OF_LIST} (?:is|are) (?:always )?optional\b(?! (?:for|if|when|where|unless)\b)`,
  String.raw`(?:^|[,;:.]\s*)(?:the |all |these |this |our )?${OF_LIST} (?:can|may) be (?:left )?(?:empty|none|blank)\b`,
  String.raw`\boptional ${LIST}${END}`,
].map((source) => new RegExp(source, "i"));

const EMPTY_WORDS = /\b(?:if|where|when) (?:there (?:is|are) )?any\b\s*(?:$|[.,;:!?)\]])|\b(?:zero|none|nil|0) or more\b|\b(?:can|may) be (?:left )?(?:empty|none)\b|\bor none\b/i;
// "If the owner keeps dogs": the dogs come after a verb, and nothing limits which dogs. "If the dog bites" and "if one of the dogs is ill" speak of one item.
const CAN_HAVE_NONE = new RegExp(String.raw`\b(?:if|when|where|unless|only for|provided that)\b([^,;:.]*?)${LIST}(?! (?:that|which|who|whose|with|without|under|over|aged|older|younger|is|are|has|have|was|were|needs?|does|do|can)\b)`, "i");
const ONLY_NAMES_ONE = /^\s*(?:(?:any|the|a|an|each|every|one|no|either|this|that|all|some|of|other|single)\s+)*$|\b(?:of|for|to|in|on|at|by|with|about) (?:(?:any|the|an?|each|every|one|this|that|all)\s+)*$/i;

// "Dogs, where applicable" and "List the dogs if the owner has them": the condition comes after the list. "The vet of the dog, if known" is about one
// column, and "List each dog if it has bitten" is about one item.
const CONDITION_AFTER = new RegExp(String.raw`^(.*?)${LIST}[\s,(\u2013\u2014-]*(?:if|when|where|wherever|unless|only (?:if|when|where|for))\b(?! (?:it|he|she|one|this|that|the|a|an|any|each) (?:is|are|has|have|was|does|can)\b)(?!.*${LIST})`, "i");
const IS_ONE_ITEM = /\b(?:any|an?|each|every|one|no|this|that)\s+$/i;
const IS_PART_OF = /\b(?:of|for|to|in|on|at|by|with|about)\s+(?:(?:the|all|any|our|your|their)\s+)*$/i;
const IS_LIST_OF = /\b(?:details?|lists?|tables?|schedules?|information|particulars)\s+(?:of|for|about|on)\s+(?:(?:the|all|any|our|your|their)\s+)*$/i;

function readSentence(sentence: string, tableText: string, columns: readonly string[]): EmptyWords | null {
  const words = marked(sentence.replace(/\s+/g, " ").trim(), tableText);
  const text = sentence.replace(/\s+/g, " ").trim();
  // "The list can be empty" does not say which list.
  if (!words.includes(LIST)) return /\b(?:list|table|schedule)\b/i.test(words) && !isRule(sentence) && /\b(?:can|may) be (?:left )?(?:empty|none)\b/i.test(words) ? { isCertain: false, text } : null;
  if (CERTAIN.some((one) => one.test(words))) return { isCertain: true, text };
  if (EMPTY_WORDS.test(words)) return { isCertain: false, text };
  if (isRule(sentence)) return null;
  // "The vet of the dog is optional" is about one column.
  const own = contentWords(words.replaceAll(LIST, " "));
  const isAboutColumn = columns.some((column) => [...contentWords(marked(column, tableText).replaceAll(LIST, " "))].some((word) => own.has(word)));
  if (/\boptional(ly)?\b/i.test(words)) return isAboutColumn ? null : { isCertain: false, text };
  const found = hasConditionWords(sentence) ? CAN_HAVE_NONE.exec(words) : null;
  if (found !== null && !ONLY_NAMES_ONE.test(found[1]!)) return { isCertain: false, text };
  const after = CONDITION_AFTER.exec(words)?.[1];
  return after !== undefined && !IS_ONE_ITEM.test(after) && (!IS_PART_OF.test(after) || IS_LIST_OF.test(after)) ? { isCertain: false, text } : null;
}

// What the section says about an empty list. rows has the items of the checklist that are the table itself.
export function emptyWords(table: { text: string; columns: readonly string[] }, section: Checklist["sections"][number], rows: readonly ChecklistItem[]): EmptyWords | null {
  // The row of the table is optional, or it has a condition. Code read it in a table, or it checked the words that the model gave.
  const own = rows.find(({ required, condition }) => required === "optional" || required === "conditional" || condition !== null);
  if (own !== undefined) return { isCertain: true, text: own.condition ?? own.from?.setting ?? own.text };
  const doubt = rows.find((item) => item.doubt?.canHide === true);
  const sentencesOf = ({ notRead }: ChecklistSection) => notRead.filter(({ kind }) => kind === "text").flatMap((part) => part.text.split(/(?<=[.;:!?])\s+|\n[ \t]*\n|\n(?=[ \t]*(?:[-*\u2022]|\d+[.)])\s)/));
  const isTitleOfList = hasConditionWords(section.title) && new RegExp(String.raw`^[\d.\s]*${LIST}[\s,(\u2013\u2014-]*(?:if|when|where|only)\b`, "i").test(marked(section.title, table.text));
  const found = [
    ...(isTitleOfList ? [{ isCertain: true, text: section.title }] : []),
    ...[section.title, ...sentencesOf(section)].flatMap((sentence) => readSentence(sentence, table.text, table.columns) ?? []),
    ...(doubt === undefined ? [] : [{ isCertain: false, text: doubt.doubt!.text }]),
  ];
  return found.find(({ isCertain }) => isCertain) ?? found[0] ?? null;
}
