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

// The words that the question shares with the sentence.
const sharedWith = (own: ReadonlySet<string>, question: string) => [...contentWords(question)].filter((word) => own.has(word)).length;

// True when the sentence is about this question and not more about another one. "Forget the vet name" has a half of the words of "Owner name", but it
// is about "Vet name". With the same count, the question must have all its words in the sentence.
export function isClearChangeOf(sentence: string, question: string, others: readonly string[]): boolean {
  if (!isChangeOf(sentence, question)) return false;
  const own = contentWords(sentence);
  const shared = sharedWith(own, question);
  const most = Math.max(0, ...others.filter((other) => plainWords(other) !== plainWords(question)).map((other) => sharedWith(own, other)));
  return shared > most || (shared === most && shared === contentWords(question).size);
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

// Words that take an answer away. A plain "not" is no such word, because "Not many use gravel" takes nothing away.
const LEAVES = /\b(?:remove|drop(?![ -]?down)|delete|scrap|strike|forget|ignore|withdraw|leave out|take (?:out|away)|no longer|not\b.*\bany ?(?:more|longer))\b/i;
const STAYS = /(?:\b(?:not|never|cannot)|n['\u2019]t) (?:remove|drop|delete|scrap|strike|forget|ignore|withdraw|leave out|take (?:out|away))\b|\b(?:keeps?|stays?)\b/i;
const ADDS = /\b(?:add(?:s|ed|ing)?|also|too|as well|additional(?:ly)?|another|more|extra|further|plus|includ\w*|new)\b/i;

// True when the sentence can take an answer away.
export const hasTakeAway = (sentence: string): boolean => LEAVES.test(sentence) && !STAYS.test(sentence);

// True when the sentence has all the answers in one list, such as "grass, clay or slate". The words of two answers at different places are no list.
function listsAll(sentence: string, options: readonly string[]): boolean {
  const all = [...new Set(options.map(plainWords))].filter((one) => one !== "").sort((a, b) => b.length - a.length);
  if (all.length < 2) return false;
  const one = `(?:${all.join("|")})(?![\\p{L}\\p{N}])`;
  const runs = plainWords(sentence).match(new RegExp(`(?<![\\p{L}\\p{N}])${one}(?:(?: or| and)? ${one})*`, "gu")) ?? [];
  return runs.some((run) => all.every((option) => hasWords(run, option)));
}

// True when one of the later sentences takes the old answer away: it names the answer with such a word, or it gives the complete new list.
export function takesAway(sentences: readonly string[], option: string, options: readonly string[]): boolean {
  const isNamed = (sentence: string) => sentence.split(/[,;:]\s|\bbut\b/i).some((part) => hasWords(part, option) && hasTakeAway(part));
  return sentences.some((sentence) => isNamed(sentence) || (!ADDS.test(sentence) && listsAll(sentence, options)));
}

// True when the sentence names the type of the answer.
export const namesType = (sentence: string, type: string): boolean => (type === "yes/no" ? hasWords(sentence, "yes or no") || hasWords(sentence, "yes no") : hasWords(sentence, type));
