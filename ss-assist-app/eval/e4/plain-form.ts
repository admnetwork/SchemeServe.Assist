// How the key scorer reads a build of the specification in plain language (slice 11 Task 35, Part C). The answer key is the same.
//
// The wording. The text has no list of questions, so a right build can use words that the key does not have. A question counts as
// built only when its wording is that of the key, or one that the expert accepted (PLAIN_ACCEPTED). Each other match uses the main
// words, of the key or of PLAIN_WORDS, and it is "to check". Code never decides that two wordings have the same meaning.
//
// The reasons. The text has no refs and no section numbers. So the section of a requirement is the one that holds its quote.

import { quoteFinder, type PieceSpan } from "../../src/domain/ingest/facts";
import type { SpecSection } from "../../src/domain/build/spec-sections";
import { hasText } from "../../src/domain/question-set/blank";
import type { Words } from "./answer-key";
import { PLAIN_ACCEPTED, PLAIN_QUOTES, PLAIN_WORDS } from "./plain-trace";
import { hasWords, RULE_WORD, wordsOf, type KeyForm, type SectionReason } from "./score-key";

// The link between a key and a specification with no headings. The second specification has one of its own (second/subject.ts).
export type AskedItem = Words & { ref: string; text: string };
export type MoreWords = Readonly<Record<string, readonly Words[]>>;
export type Trace = { quotes: Readonly<Record<string, string | readonly string[]>>; words: MoreWords; accepted: Readonly<Record<string, readonly string[]>> };
const PLAIN_TRACE: Trace = { quotes: PLAIN_QUOTES, words: PLAIN_WORDS, accepted: PLAIN_ACCEPTED };

// True when the words have the main words of the requirement.
const isAbout = (item: AskedItem, words: readonly string[], more: MoreWords) => [item, ...(more[item.ref] ?? [])].some((one) => hasWords(words, one));

// The sentences of the build that have the main words of the requirement, and no word about a rule that uses the answer.
function sentencesOn(item: AskedItem, sections: readonly SectionReason[], more: MoreWords): string[] {
  const own = wordsOf(item.text);
  return sections
    .filter(({ state }) => state !== "failed")
    .flatMap(({ reason }) => (reason ?? "").split(/(?<=[.;?!])\s+|\n/))
    .map((sentence) => sentence.trim())
    .filter((sentence) => {
      const words = wordsOf(sentence);
      return isAbout(item, words, more) && !words.some((word) => RULE_WORD.test(word) && !own.includes(word));
    });
}

const ASKS = /\?|\b(conditions?|when|if|only|unless|unclear|clear|confirm)\b/i;

// The line of the view for the condition that the build left out, or else the sentence with which the build asks when the question of the
// requirement shows, or null.
export const conditionAsked = (item: AskedItem, sections: readonly SectionReason[], more: MoreWords = PLAIN_WORDS): string | null =>
  sections.flatMap(({ leftOut = [] }) => leftOut).find((line) => isAbout(item, wordsOf(line.split(" always shows. ")[0]!), more)) ?? sentencesOn(item, sections, more).find((sentence) => ASKS.test(sentence)) ?? null;

export function plainForm(sections: readonly SpecSection[], { quotes, words, accepted }: Trace = PLAIN_TRACE): KeyForm {
  // The sections hold each character of the text one time, in order.
  const find = quoteFinder(sections.map(({ text }) => text).join(""));
  const places = new Map<string, PieceSpan[]>();
  const idsOf = ({ ref }: AskedItem): string[] => {
    const spans = places.get(ref) ?? find(quotes[ref] ?? "") ?? [];
    places.set(ref, spans);
    return sections.filter(({ start, end }) => spans.some((span) => span.start < end && span.end > start)).map(({ id }) => id);
  };
  return {
    moreWords: words,
    accepted,
    // A failed call is not a reason that helps the person, so its questions are lost with no message. But the view names the questions of a
    // failed section that a call read in its text. The person then knows which question is lost and why.
    statementOn(item, reasons) {
      // The reason of another section can have the same words about something else. So it counts only when no section holds the words, or when
      // that section gives no reason. A person then checks it.
      const ids = idsOf(item);
      const holding = reasons.filter(({ sectionId }) => sectionId !== undefined && ids.includes(sectionId));
      if (holding.length === 0) return sentencesOn(item, reasons, words)[0] ?? null;
      const [named] = sentencesOn(item, holding.filter(({ state }) => state !== "not-used"), words);
      if (named !== undefined) return named;
      const lost = holding.filter(({ state }) => state === "failed").flatMap(({ title, reason, asked = [] }) => asked.filter((text) => isAbout(item, wordsOf(text), words)).map((text) => `The section "${title}" failed (${reason ?? "failed"}), and the view names its question "${text}".`));
      if (lost[0] !== undefined) return lost[0];
      const own = holding.find(({ state, reason }) => state !== "failed" && hasText(reason));
      if (own === undefined) {
        // A failed call lost its questions, and no other section can say why.
        const [other] = holding.some(({ state }) => state === "failed") ? [] : sentencesOn(item, reasons.filter((one) => !holding.includes(one)), words);
        return other === undefined ? null : `To check, another section says: "${other}"`;
      }
      return own.state === "not-used" ? `The plan left out the section "${own.title}" with this reason: "${own.reason}"` : `The reason does not name the question: "${own.reason}"`;
    },
  };
}
