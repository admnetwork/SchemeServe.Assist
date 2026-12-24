import type { Checklist, ChecklistItem } from "./spec-checklist";
import { contentWords, plainWords } from "./spec-texts";

// What the words of a specification say about the place of a cover (slice 11 Task 33): one time for the policy, or in each
// item of a table. Code reads clear words only. All other words give "unclear".

export type PlaceWords = "policy" | "each" | "unclear";

const POLICY = [
  String.raw`\b(?:whole|entire|complete) (?:policy|fleet|schedule|portfolio|programme|account)\b`,
  String.raw`\bpolicy (?:level|wide)\b`,
  String.raw`\b(?:per|for the) policy\b(?! (?:period|term|year|holder|wording|fee|number|document))`,
  String.raw`^(?:(?:an? |this is an? )?(?:optional )?policy covers?)$`,
  String.raw`\bblanket\b`,
  String.raw`\ball (?:the )?(?:\w+ ){1,3}(?:together|combined|as a whole|in total)\b`,
  String.raw`\b(?:one|single) (?:\w+ ){1,4}(?:for|across) all\b`,
  // "One answer for each boat" is an answer in each item, but "One answer covers every boat" and "Same for each boat" are not.
  String.raw`\b(?:one|single) (?:\w+ ){0,3}covers (?:each|every|all)\b`,
  String.raw`\bsame (?:(?!questions?\b)\w+ ){0,3}(?:for|across|on) (?:each|every|all)\b`,
  String.raw`\b(?:asked|answered|chosen|selected|given|applies) (?:only )?(?:once|one time)\b(?! (?:for|per|in|on|to|at) (?:each |every )?(?!the\b|policy\b)\w+)`,
].map((source) => new RegExp(source, "g"));
const NEGATED = /\b(?:not|never|no longer|instead of|rather than)(?: \w+){0,3} ?$/;
// Words of the price or the decision. A clause such as "the discount applies to the whole policy" is not about the cover.
const OTHER_SUBJECT = /\b(?:premiums?|rated?|rates|discounts?|loadings?|excess(?:es)?|fees?|charges?|refer(?:s|red|rals?)?|declin\w*|endorse\w*|cancel\w*)\b/;
const COVER_SUBJECT = /\b(?:covers?|asked|answer(?:s|ed)?|chosen|selected|questions?|limits?|sums?)\b/;
const EXCEPTION = /\b(?:except|excluding|unless|other than|apart from|but not)\b/;
const CONDITION = /\b(?:if|when|where)\b/;
// The sentence speaks of the covers or the questions of its section.
const ALL_COVERS = /\b(?:covers|questions|answers?|section|asked|chosen|selected|these)\b/;
// Words that each cover can have, so they do not name one.
const NOT_A_NAME = new Set(["cover", "covered", "coverage", "required", "require", "insured", "insurance", "insure", "want", "wanted", "need", "needed", "include", "included", "selected", "optional"]);

// The words that name the subject of a cover, such as "hull".
export const subjectOf = (text: string) => new Set([...contentWords(text)].filter((word) => !NOT_A_NAME.has(word)));

// "Properties" gives "property".
const stem = (word: string) => word.replace(/ies$/, "y").replace(/s$/, "");
// The words for one item of a table, from its text.
const itemNouns = (tableText: string) => new Set([...plainWords(tableText).split(" ").filter((word) => word !== "").map(stem), "item"]);

// A sentence as its clauses, because "refer if selected, one cover for the whole policy" says two things.
type Sentence = string[];
const sentencesOf = (text: string): Sentence[] => text.split(/(?<=[.;!?])\s+|\n/).map((sentence) => sentence.split(/[;:()]|,(?!\d)|\s[-–—]\s/).map(plainWords).filter((clause) => clause !== "")).filter((clauses) => clauses.length > 0);

function saysPolicy(clause: string): boolean {
  return POLICY.some((pattern) =>
    [...clause.matchAll(pattern)].some(({ index }) => {
      const before = clause.slice(0, index);
      const other = OTHER_SUBJECT.exec(before);
      return !NEGATED.test(before) && !CONDITION.test(before) && (other === null || COVER_SUBJECT.test(before.slice(other.index)));
    }),
  );
}

const EACH = /\b(?:per|each|every) (\w+)/g;

function readSentence(clauses: Sentence, nouns: ReadonlySet<string>): PlaceWords {
  if (EXCEPTION.test(clauses.join(" "))) return "unclear";
  const found = clauses.map((clause) => {
    const each = [...clause.matchAll(EACH)].filter(([, noun]) => nouns.has(stem(noun!)));
    const isEach = each.some(({ index }) => !NEGATED.test(clause.slice(0, index)));
    const isPolicy = saysPolicy(clause);
    // "Same for each boat" is one answer for the policy.
    const isOne = isPolicy && /\b(?:same|covers|blanket)\b/.test(clause);
    return { isEach: isEach && !isOne && !OTHER_SUBJECT.test(clause), isPolicy: isPolicy || (each.length > 0 && !isEach) };
  });
  const [isEach, isPolicy] = [found.some((one) => one.isEach), found.some((one) => one.isPolicy)];
  return isEach === isPolicy ? "unclear" : isPolicy ? "policy" : "each";
}

// A cell such as "Level: Policy" gives its place with one word.
const PLACE_HEADING = /\b(?:level|basis|scope|applies|asked|place)\b/i;
const cellsOf = ({ notes, other }: ChecklistItem) => [notes ?? "", ...other.map(({ heading, text: cell }) => (PLACE_HEADING.test(heading) && /^\w+$/.test(cell.trim()) ? `per ${cell}` : cell))];

export type CoverWords = {
  text: string;
  sectionId: string;
  // The row of the cover, and the rows of the amounts that depend on it.
  rows: readonly ChecklistItem[];
};

// The sentences about the cover. The rows of the cover and of its amounts count, and each sentence outside the lists that names
// the cover. A sentence of its own section also counts when it speaks of the covers there and names no other one.
function sentencesAbout(checklist: Checklist, { text, sectionId, rows }: CoverWords): { own: Sentence[]; all: Sentence[] } {
  const names = (words: string, subject: ReadonlySet<string>) => {
    const has = contentWords(words);
    return subject.size > 0 && [...subject].every((word) => has.has(word));
  };
  const subject = subjectOf(text);
  const outside = checklist.sections.flatMap((section) => {
    const others = section.sectionId === sectionId ? section.items.filter((item) => !rows.includes(item)).map((item) => subjectOf(item.text)) : [];
    return [section.title, ...section.notRead.map((part) => part.text)].flatMap(sentencesOf).filter((clauses) => {
      const words = clauses.join(" ");
      return names(words, subject) || (section.sectionId === sectionId && ALL_COVERS.test(words) && !others.some((other) => names(words, other)));
    });
  });
  const own = [...rows.flatMap(cellsOf).flatMap(sentencesOf), ...outside];
  return { own, all: [...own, ...[text, ...rows.map((row) => row.text)].flatMap(sentencesOf)] };
}

// When one sentence is clear for the policy, the result is "policy", also when another one says "each", because the cover then
// stays where the reply put it.
export function placeWords(checklist: Checklist, cover: CoverWords, tableText: string): PlaceWords {
  const nouns = itemNouns(tableText);
  const found = sentencesAbout(checklist, cover).all.map((sentence) => readSentence(sentence, nouns));
  return found.includes("policy") ? "policy" : found.includes("each") ? "each" : "unclear";
}

// A clause that says only where the cover is asked. Words such as "GBP 500 per boat" say something about the amount.
const ASKED_FOR = /^(?:(?:the |this |these )?(?:covers?|questions?) )?(?:is |are )?(?:applies |apply |asked |answered |chosen |selected |available |given )?(?:separately |individually |once )?(?:per|(?:for|to|in|on|at) (?:each|every)|each|every) (\w+)$/;
// "Per policy" is not an item, and "per year" or "per claim" is about an amount or a time.
const NO_ITEM = new Set(["policy", "year", "annum", "month", "week", "day", "period", "term", "quote", "claim", "event", "occurrence", "loss", "cover", "question", "section", "answer", "person", "time", "case"]);

// The items for which the specification clearly asks the cover, such as "boat" of "Applies per boat". It is empty when the
// specification does not say it, or when it also says "for the policy".
export function askedItems(checklist: Checklist, cover: CoverWords): string[] {
  const { own } = sentencesAbout(checklist, cover);
  if (placeWords(checklist, cover, "") === "policy") return [];
  return [...new Set(own.filter((clauses) => !EXCEPTION.test(clauses.join(" "))).flatMap((clauses) => clauses.flatMap((clause) => ASKED_FOR.exec(clause)?.[1] ?? [])).map(stem))].filter((noun) => !NO_ITEM.has(noun));
}

export const isItemOf = (noun: string, tableText: string) => itemNouns(tableText).has(noun);
