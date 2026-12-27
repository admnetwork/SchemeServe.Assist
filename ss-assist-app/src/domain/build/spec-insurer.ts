import { contentWords, plainWords } from "./spec-texts";

// A question that gives the role of the insurer to the person who answers (slice 11 Task 35). "We", "us", and "our" in a specification are the insurer.
// So "the most we will pay for one boat" is not "the most that you will pay for one boat". The rule of the prompts (QUESTION_TEXT_RULE in build-page.ts)
// does not stop each such change.
//
// The result is a fault, so the check must be certain. The same verb or noun follows the two words, and another word near it is the same. A
// form with "have" or "are" gives nothing, because it is often about the client: "have we had a claim".

// insurer has the words of the specification, and person has the words of the question.
export type InsurerAsPerson = { insurer: string; person: string };

const setOf = (words: string) => new Set(words.split(" "));
const MODALS = setOf("will would can could may might shall should must do does did not never also only then to normally usually");
// A specification asks with these verbs, or the client also does it.
const NOT_OF_INSURER = setOf("need want ask require know see hear tell give like think look get expect receive say write wish have has had having is are was were be been being own make made suffer suffered lose lost claim employ run live work trade keep use a an the any all each every no one this that these those it");
// The person who answers has these things too. "Our side" in an accident is the side of the client.
const NOT_OF_LIMIT = setOf("policy policies cover covers insurance quote quotes quotation premium premiums contract agreement certificate client clients customer customers insured broker brokers insurer proposer address name email phone contact business company office staff claim claims loss losses question questions form side");
const ADJECTIVES = setOf("own current standard usual normal new existing latest first last main total average highest lowest overall");
// Only an insurer has these in an insurance form, so no other word must be the same.
const OF_INSURER = setOf("limit limits maximum minimum appetite underwriter underwriters");
const NO_NOUN = setOf("for of in on at by to from with and or but if when where which that who is are was were will would can could may might shall should must do does did has have had be per the a an");

const stem = (word: string) => (word === "paid" ? "pay" : word.length > 4 ? word.replace(/(?:ed|ing|s)$/, "") : word.replace(/s$/, ""));

// before and after are the words near the phrase. isCertain is true when they do not matter.
type Phrase = { key: string; text: string; near: ReadonlySet<string>; isCertain: boolean };

function phrasesIn(text: string, subject: string, object: string, owner: string): Phrase[] {
  return text.split(/[.;:!?()]+/).flatMap((clause) => {
    const words = plainWords(clause).split(" ").filter((word) => word !== "");
    const nearTo = (from: number, to: number) => new Set([...contentWords([...words.slice(Math.max(0, from - 5), from), ...words.slice(to, to + 5)].join(" "))].filter((word) => !MODALS.has(word)));
    const phrase = (kind: string, from: number, to: number, key: string, isCertain = false): Phrase => ({ key: `${kind} ${key}`, text: words.slice(from, to).join(" "), near: nearTo(from, to), isCertain });
    return words.flatMap((word, at): Phrase[] => {
      const found: Phrase[] = [];
      if (word === subject) {
        let verb = at + 1;
        while (MODALS.has(words[verb] ?? "")) verb += 1;
        const name = words[verb];
        if (name !== undefined && !NOT_OF_INSURER.has(name) && !NO_NOUN.has(name)) found.push(phrase("does", at, verb + 1, stem(name)));
      }
      // "You" is the subject and the object. "Paid by us" has its role in the word before.
      if (word === object && ["by", "with", "from"].includes(words[at - 1] ?? "")) {
        const verb = words[at - 2] ?? "";
        if (verb !== "" && !NOT_OF_INSURER.has(verb) && !NO_NOUN.has(verb)) found.push(phrase(words[at - 1]!, at - 2, at + 1, stem(verb)));
      }
      if (word === owner) {
        let noun = at + 1;
        while (ADJECTIVES.has(words[noun] ?? "")) noun += 1;
        const [name, next] = [words[noun], words[noun + 1]];
        // "Our boat policy" is not about a boat.
        if (name !== undefined && !NO_NOUN.has(name) && !NOT_OF_LIMIT.has(name) && (next === undefined || NO_NOUN.has(next))) found.push(phrase("has", at, noun + 1, [...words.slice(at + 1, noun), stem(name)].join(" "), OF_INSURER.has(name)));
      }
      return found;
    });
  });
}

// words has the words of the specification for the question. The result is null when code is not certain of the two roles.
export function insurerAsPerson(words: readonly string[], text: string): InsurerAsPerson | null {
  if (words.some((one) => /\byou(?:r|rs|rself|rselves)?\b/i.test(one))) return null;
  const asked = words.flatMap((one) => phrasesIn(one, "we", "us", "our"));
  for (const person of phrasesIn(text, "you", "you", "your")) {
    const insurer = asked.find((one) => one.key === person.key && (one.isCertain || [...one.near].some((word) => person.near.has(word))));
    if (insurer !== undefined) return { insurer: insurer.text, person: person.text };
  }
  return null;
}
