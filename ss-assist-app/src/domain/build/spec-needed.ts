import type { Checklist, ChecklistItem } from "./spec-checklist";
import { ABOUT_ALL, MUST, NEED_NOT, SENTENCE_END } from "./spec-checklist-text";
import { isChangeOf } from "./spec-changes";
import type { GeneralSentence } from "./spec-general";
import type { SpecSection } from "./spec-sections";
import { plainWords } from "./spec-texts";

// The sentence of a specification that says that each answer is needed (slice 11 Task 35), such as "The keeper must answer all
// questions, unless the text calls one optional". A build with too many optional questions must never be silent:
// - When the sentence is certain, with no word outside a short list, each question with no other words about it is required (ChecklistItem.neededBy). An optional question
//   of the build is then a fault for the correction, with the exceptions of SchemeServe (expectedRequired in spec-compare.ts).
// - When it is not certain, for example because it is about one part only, the person gets the optional questions (partsNotChecked).

const EXCEPTION = /[,;(]?\s*\b(?:except|unless|other than|apart from|but not)\b/i;
// The exception names what the specification itself says about a question. Code looks for these words, so the exception is no doubt.
const SAID = /\b(?:optional(?:ly)?|says?|said|stated?|marked|calls?|called|noted?|conditional|appl(?:y|ies)|relevant)\b/i;
// The words of a sentence about all the questions. With another word, the sentence can be about some of them only, such as "All questions about claims".
const KNOWN = new Set(
  "a all an and any answer answered answers are asked be before broker by can client complete completed compulsory customer detail details each essential every fact facts field fields fill filled for from give given gives has have in insurer is it mandatory must necessary need needed needs of on our or please proposer provided quotation quote question questions required requires so that the them they these those to underwriter us we with you your".split(" "),
);
// An exception can also have the words for what the specification says about a question.
const KNOWN_LATER = new Set("applies apply but called calls case cases certain circumstances conditional else except if is marked matter matters not note noted one ones only optional optionally other otherwise relevant said say says something specification state stated states text than this unless what when where which".split(" "));
const hasOnly = (text: string, ...lists: ReadonlySet<string>[]) => plainWords(text).split(" ").every((word) => word === "" || lists.some((list) => list.has(word)));

const LIMIT = /\b(?:if|when|where|only|not|never|no|most|some|this|these|those|here|above|below|following|section|part|page|table|list)\b|n['\u2019]t\b/i;

// "certain", "not-certain", or null for a sentence that needs no answer.
export function neededBySentence(text: string): "certain" | "not-certain" | null {
  const at = EXCEPTION.exec(text)?.index ?? text.length;
  const [head, tail] = [text.slice(0, at), text.slice(at)];
  if (!ABOUT_ALL.test(head) || !MUST.test(head)) return null;
  return LIMIT.test(head) || NEED_NOT.test(head) || !hasOnly(head, KNOWN) || !hasOnly(tail, KNOWN, KNOWN_LATER) || (tail.trim().length > 1 && !SAID.test(tail)) ? "not-certain" : "certain";
}

const REQUIRED_HEADING = /required|mandatory|compulsory|optional|^m\/o/i;
const GOES_ON = /^(?:it|this|that|the answer)\b/i;

// True when the specification asks the question in some cases only. The sentence can then also need its answer in these cases, and code is not certain.
const isForSomeCases = ({ condition, doubt }: ChecklistItem) => condition !== null || doubt !== undefined;

// True when the specification has words about the required setting of this question.
function hasOwnWords(item: ChecklistItem, sentences: readonly string[], here: string): boolean {
  if (item.required !== null || item.requiredWords !== undefined) return true;
  if (item.other.some(({ heading, text }) => REQUIRED_HEADING.test(heading) || NEED_NOT.test(text)) || NEED_NOT.test(`${item.notes ?? ""} ${item.text}`)) return true;
  if (sentences.some((sentence) => isChangeOf(sentence, item.text))) return true;
  // "We ask for the name. It is optional."
  const own = item.from?.sentence;
  if (own === undefined) return false;
  const all = here.replace(/\s+/g, " ");
  const at = all.indexOf(own);
  const next = at === -1 ? "" : all.slice(at + own.length).trim().split(/(?<=[.!?])\s/, 1)[0]!;
  return NEED_NOT.test(own) || (GOES_ON.test(next) && NEED_NOT.test(next));
}

export function withNeeded(checklist: Checklist, sections: readonly SpecSection[], general: readonly Pick<GeneralSentence, "text">[] | undefined): Checklist {
  const found = (general ?? []).flatMap(({ text }) => {
    const how = neededBySentence(text);
    return how === null ? [] : [{ text, how }];
  });
  // A sentence in a section with headings comes from the call that lists its questions. It can be about that section only.
  const inSections = checklist.sections.flatMap(({ sectionId, model }) => (model?.state === "read" ? model.dropped.filter(({ part, text }) => part === "general" && !found.some((one) => one.text === text) && neededBySentence(text) !== null).map(({ text }) => ({ text, sectionId })) : []));
  if (found.length + inSections.length === 0) return checklist;
  const certain = found.find(({ how }) => how === "certain")?.text;
  // A table of the text has one question on each line, and it is in the items.
  const sentences = sections.flatMap(({ text }) => text.split("\n").filter((line) => !line.includes("|")).join("\n").split(SENTENCE_END)).filter((one): one is string => one !== undefined && NEED_NOT.test(one) && neededBySentence(one) === null);
  const textOf = new Map(sections.map(({ id, text }) => [id, text]));
  return {
    ...checklist,
    needed: [...found.map(({ text, how }) => ({ text, isCertain: how === "certain" })), ...inSections.map(({ text, sectionId }) => ({ text, isCertain: false, sectionId }))],
    sections: checklist.sections.map((section) => ({
      ...section,
      items: section.items.map((item): ChecklistItem => (hasOwnWords(item, sentences, textOf.get(section.sectionId) ?? "") ? item : certain === undefined || isForSomeCases(item) ? { ...item, canBeNeeded: true } : { ...item, required: "required", neededBy: certain })),
    })),
  };
}
