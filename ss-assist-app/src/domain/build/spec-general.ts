import { changesOf, type Change } from "./spec-changes";
import { ABOUT_ALL, MUST, NEED_NOT, SENTENCE_END } from "./spec-checklist-text";
import { PAGE_LINES, specQuotePlaces } from "./spec-quote";
import { specBlocks } from "./spec-rule-text";
import type { SpecSection } from "./spec-sections";

// The general sentences of a specification with no heading (slice 11 Task 35): the ones that say how to ask the questions of more than one
// subject, such as what each question is asked for, where it goes, and if its answer is needed. They are often in a section that no page
// uses, so no call would see them. The call that finds the sections gives a quote of each one. Code finds the quote and takes the whole sentence.
//
// The plan call, and each call of a section, get the sentences as data. A sentence in the text of the section itself is not sent
// again. A specification with headings has none. Its calls have this key only for the row of a cover (spec-cover-places.ts).

export type GeneralSentence = { text: string; start: number; end: number };

export const MAX_GENERAL_CHARS = 600;
export const MAX_GENERAL_SENTENCES = 20;
const MAX_PLACES = 50;

type Place = { start: number; end: number };

const wordsOf = (text: string) => text.replace(PAGE_LINES, " ").replace(/\s+/g, " ").trim();

// The sentences of the text, without the rows of a table.
function sentencesOf(text: string): Place[] {
  return specBlocks(text, "")
    .filter(({ kind }) => kind === "text" || kind === "item")
    .flatMap(({ start, end }) => {
      const starts = [start, ...[...text.slice(start, end).matchAll(SENTENCE_END)].map((found) => start + found.index + found[0].length)];
      return starts.map((from, index) => ({ start: from, end: starts[index + 1] ?? end }));
    });
}

// quotes are those of the model. byCode has the parts of the text whose call failed. There, the pattern finds a sentence about all questions.
export function generalSentences(text: string, quotes: readonly string[], byCode: readonly Place[]): { general: GeneralSentence[]; notUsed: number } {
  if (quotes.length === 0 && byCode.length === 0) return { general: [], notUsed: 0 };
  const sentences = sentencesOf(text);
  const find = specQuotePlaces(text, MAX_PLACES);
  const found = new Map<number, GeneralSentence>();
  let notUsed = 0;
  const add = (touched: readonly Place[]): boolean => {
    const [first, last] = [touched[0], touched.at(-1)];
    if (first === undefined || last === undefined) return false;
    const words = wordsOf(text.slice(first.start, last.end));
    if (words === "" || words.length > MAX_GENERAL_CHARS) return false;
    for (const { start, end } of touched) found.set(start, { text: wordsOf(text.slice(start, end)), start, end });
    return true;
  };
  for (const quote of quotes) {
    const places = find(quote);
    // A quote that starts or ends in a table is not a sentence. A quote that fits two different sentences does not say which one it means.
    const touched = places.map((place) => sentences.filter(({ start, end }) => start < place.end && end > place.start));
    const isClear = new Set(touched.filter((all) => all.length > 0).map((all) => wordsOf(text.slice(all[0]!.start, all.at(-1)!.end)))).size === 1;
    const isUsed = isClear && touched.some(add);
    if (!isUsed) notUsed += 1;
  }
  for (const part of byCode) {
    for (const one of sentences.filter(({ start }) => start >= part.start && start < part.end)) {
      const words = wordsOf(text.slice(one.start, one.end));
      if (ABOUT_ALL.test(words) && (MUST.test(words) || NEED_NOT.test(words))) add([one]);
    }
  }
  const all = [...found.values()].sort((a, b) => a.start - b.start);
  return { general: all.slice(0, MAX_GENERAL_SENTENCES), notUsed: notUsed + Math.max(all.length - MAX_GENERAL_SENTENCES, 0) };
}

// The part of the body of a call that builds or corrects a section: the sentences, the later changes (spec-changes.ts), and the mark of a specification with no heading. A
// specification with headings has no such keys, so its request does not change.
export function dividedOf(isDivided: boolean, general: readonly GeneralSentence[] | undefined, section?: Pick<SpecSection, "start" | "end">, changes?: readonly Change[]): { general?: string[]; changes?: string[]; divided?: true } {
  return isDivided ? { divided: true, ...generalOf(general, section), ...changesOf(changes, section) } : {};
}

// The part of the body of a call: the sentences that are not in the text of the section. It is empty when there is none, so the
// request then has no such key.
export function generalOf(general: readonly GeneralSentence[] | undefined, section?: Pick<SpecSection, "start" | "end">): { general?: string[] } {
  const others = (general ?? []).filter(({ start, end }) => section === undefined || start < section.start || end > section.end);
  return others.length === 0 ? {} : { general: others.map(({ text }) => text) };
}
