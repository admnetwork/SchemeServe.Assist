import type { ChecklistItem, ChecklistSection } from "./spec-checklist";
import type { GeneralSentence } from "./spec-general";
import type { SpecSection } from "./spec-sections";
import { contentWords, plainWords } from "./spec-texts";

// The later sentences that change an earlier statement of a specification with no heading (slice 11 Task 35), such as "Add slate to the ground
// that a hive can stand on". Each section has its own call, so the call of the earlier section does not see such a sentence. The call that
// finds the sections gives a quote of each one, because it is the first call and it reads all the text. Code finds the quote and takes the
// whole sentence, as for a general sentence (spec-general.ts).
//
// The calls that list, build, or correct a section get the sentences as data, with the rule that the later one wins. The checklist then has the
// changed statement (withTextReads in spec-checklist-text.ts), so a build with the old statement has a fault.

export type Change = GeneralSentence;

// The sentences that can change a statement of the section: the ones after its start. A later statement wins, so an earlier sentence changes
// nothing. A sentence in the section itself stays, because the section can also have the old statement.
export const laterThan = (changes: readonly Change[] | undefined, { start }: Pick<SpecSection, "start">): Change[] => (changes ?? []).filter((one) => one.start >= start);

// The part of the body of a call. It is empty when there is no such sentence, so the request then has no such key.
export function changesOf(changes: readonly Change[] | undefined, section: Pick<SpecSection, "start"> | undefined): { changes?: string[] } {
  const later = section === undefined ? [] : laterThan(changes, section);
  return later.length === 0 ? {} : { changes: later.map(({ text }) => text) };
}

// True when the sentence has at least half of the words of the question.
export function isChangeOf(sentence: string, question: string): boolean {
  const [own, asked] = [contentWords(sentence), contentWords(question)];
  return asked.size > 0 && [...asked].filter((word) => own.has(word)).length * 2 >= asked.size;
}

const hasWords = (text: string, words: string) => plainWords(words) !== "" && ` ${plainWords(text)} `.includes(` ${plainWords(words)} `);

// The sentence that has the quote and that is about the question, or null.
export const changeWith = (later: readonly Change[], quote: string, question: string): Change | null => later.find(({ text }) => hasWords(text, quote) && isChangeOf(text, question)) ?? null;

// The questions of a table that a later sentence can change. Code reads a table with no model, so its section then needs a call.
export const changedRows = ({ items }: Pick<ChecklistSection, "items">, later: readonly Change[]): ChecklistItem[] => items.filter((item) => item.from === undefined && later.some(({ text }) => isChangeOf(text, item.text)));

// The words that take a question back, such as "Forget what I said about". A model says which question it is, and code checks that the
// sentence has such a word.
const TAKES_BACK = /\b(?:forget|ignore|disregard|scrap|drop|remove|delete|strike|cancel|withdraw|(?:leave|take) (?:it |that |this |them )?out|no longer|no need|not|never|without|instead)\b|n['\u2019]t\b/i;
export const takesBack = (sentence: string): boolean => TAKES_BACK.test(sentence);

// True when the sentence names the type of the answer.
export const namesType = (sentence: string, type: string): boolean => (type === "yes/no" ? hasWords(sentence, "yes or no") || hasWords(sentence, "yes no") : hasWords(sentence, type));
