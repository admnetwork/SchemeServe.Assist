import type { Checklist, ChecklistItem } from "./spec-checklist";
import { contentWords, plainWords } from "./spec-texts";

// What the words of a specification say about the place of a cover (slice 11 Task 33): one time for the policy, or in each
// item of a table. Code reads clear words only. All other words give "unclear".

// The cover itself, or its amount. A sentence with another subject, such as "the same excess", says nothing about the place.
const SUBJECT = "(?:covers?|answers?|choice|questions?|limits?|sums? insured)";
const POLICY = [
  String.raw`\b(?:whole|entire|complete) (?:policy|fleet|schedule|portfolio|programme|account)\b`,
  String.raw`\bpolicy (?:level|wide)\b`,
  String.raw`\b(?:per|for the) policy\b(?! (?:period|term|year|holder|wording|fee|number|document))`,
  String.raw`^(?:(?:an? |this is an? )?(?:optional )?policy covers?)$`,
  String.raw`\bblanket(?: ${SUBJECT}| basis)?(?: (?:for|across|on) (?:each|every|all) \w+)?\b`,
  String.raw`\ball (?:the )?(?:\w+ ){1,3}(?:together|combined|as a whole|in total)\b`,
  String.raw`\b(?:one|single) ${SUBJECT} (?:\w+ ){0,2}(?:for|across) all \w+`,
  // "One answer for each boat" is an answer in each item, but "One answer covers every boat" and "Same for each boat" are not.
  String.raw`\b(?:one|single) (?:${SUBJECT} )?covers (?:each|every|all) \w+`,
  String.raw`\bsame (?:(?!questions?\b)${SUBJECT} )?(?:(?:is|applies|apply|used) )*(?:for|across|on|to) (?:each|every|all) \w+`,
  String.raw`\b(?:asked|answered|chosen|selected|given|applies) (?:only )?(?:once|one time)(?: only)?(?: for the policy)?$`,
].map((source) => new RegExp(source, "g"));
// The words that can come before the words for the policy in a clause about the cover. With any other word the clause can be
// about something else, such as "the discount applies to the whole policy", and code is then not certain.
const ABOUT_COVER = contentWords("cover asked answer answered choice chosen selected question limit sum insured required needed applies apply given available one once single same only all each always optional these maximum");
// The words that can come after them. "Selected per policy section" and "blanket cover not available" say something else.
const AFTER_POLICY = contentWords("cover limit sum insured question answer basis level only");
const NEGATED = /\b(?:not|never|no longer|instead of|rather than)(?: \w+){0,3} ?$/;
// Words of the price or the decision. A clause such as "rated per boat" is not about the place of the cover.
const OTHER_SUBJECT = /\b(?:premiums?|rated?|rates|discounts?|loadings?|excess(?:es)?|fees?|charges?|refer(?:s|red|rals?)?|declin\w*|endorse\w*|cancel\w*)\b/;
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

// A clause with a number is about an amount, such as "maximum GBP 5m for the whole policy".
function saysPolicy(clause: string, subject: ReadonlySet<string>): boolean {
  return !/\d/.test(clause) && POLICY.some((pattern) =>
    [...clause.matchAll(pattern)].some(({ index, 0: said }) => {
      const before = clause.slice(0, index);
      const after = clause.slice(index + said.length).replace(/\b(?:or|and)\b.*$/, "");
      if (![...contentWords(after)].every((word) => AFTER_POLICY.has(word))) return false;
      return !NEGATED.test(before) && !CONDITION.test(before) && [...contentWords(before.replace(/^.*\b(?:or|and)\b/, ""))].every((word) => ABOUT_COVER.has(word) || subject.has(word));
    }),
  );
}

const EACH = /\b(?:per|each|every) (\w+)/g;

type Reading = "policy" | "each" | "unclear";

function readSentence(clauses: Sentence, nouns: ReadonlySet<string>, subject: ReadonlySet<string>): Reading {
  if (EXCEPTION.test(clauses.join(" "))) return "unclear";
  const found = clauses.map((clause) => {
    const each = [...clause.matchAll(EACH)].filter(([, noun]) => nouns.has(stem(noun!)));
    const isEach = each.some(({ index }) => !NEGATED.test(clause.slice(0, index)));
    const isPolicy = saysPolicy(clause, subject);
    // "Same for each boat" is one answer for the policy, and "same excess for each boat" is not about the cover.
    const isOne = /\bsame\b/.test(clause) || (isPolicy && /\b(?:covers|blanket)\b/.test(clause));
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
  // The row of the cover, or no row. The rows of its amounts do not count, because their words are about the amount.
  rows: readonly ChecklistItem[];
};

// The sentences about the cover. titles has the title of a section, which is a heading and not a statement: it can be a sign
// that the cover is for each item, but it never says that the cover is for the policy. here has its row, and the text of its section that names it or speaks of the covers there and
// names no other one. elsewhere has the sentences of the other sections that name it.
function sentencesAbout(checklist: Checklist, { text, sectionId, rows }: CoverWords): { here: Sentence[]; elsewhere: Sentence[]; titles: Sentence[] } {
  const names = (words: string, subject: ReadonlySet<string>) => {
    const has = contentWords(words);
    return subject.size > 0 && [...subject].every((word) => has.has(word));
  };
  const subject = subjectOf(text);
  const outside = checklist.sections.map((section) => {
    const isOwn = section.sectionId === sectionId;
    const others = isOwn ? section.items.filter((item) => !rows.includes(item)).map((item) => subjectOf(item.text)) : [];
    const isAbout = (clauses: Sentence) => {
      const words = clauses.join(" ");
      return names(words, subject) || (isOwn && ALL_COVERS.test(words) && !others.some((other) => names(words, other)));
    };
    return { isOwn, titles: sentencesOf(section.title).filter(isAbout), sentences: section.notRead.flatMap((part) => sentencesOf(part.text)).filter(isAbout) };
  });
  const of = (isOwn: boolean) => outside.filter((one) => one.isOwn === isOwn).flatMap(({ sentences }) => sentences);
  return { here: [...rows.flatMap(cellsOf).flatMap(sentencesOf), ...of(true)], elsewhere: of(false), titles: outside.flatMap(({ titles }) => titles) };
}

// What the specification clearly says about the place of the cover. policy tells if its row or its section says it, or only
// another section. eachHere is true when its row or its section says "each".
export type PlaceWords = { each: boolean; eachHere: boolean; policy: "here" | "elsewhere" | null };

export function placeWords(checklist: Checklist, cover: CoverWords, tableText: string): PlaceWords {
  const { here, elsewhere, titles } = sentencesAbout(checklist, cover);
  const read = (sentences: readonly Sentence[]) => sentences.map((sentence) => readSentence(sentence, itemNouns(tableText), subjectOf(cover.text)));
  const [own, other] = [read([...here, ...[cover.text, ...cover.rows.map((row) => row.text)].flatMap(sentencesOf)]), read(elsewhere)];
  return { eachHere: own.includes("each"), each: [...own, ...other, ...read(titles)].includes("each"), policy: own.includes("policy") ? "here" : other.includes("policy") ? "elsewhere" : null };
}

// True when the row of the question names the items of the table with a word such as "each". The word "all" counts only in
// words about where the cover applies, because "yes for all boats" is about the answer. Code does not know what the words say about them, so this is a reason for a doubt and never for a move.
export function mentionsItems({ text, rows }: CoverWords, tableText: string): boolean {
  const nouns = new Set([...itemNouns(tableText)].filter((noun) => !NO_ITEM.has(noun)));
  const clauses = rows.flatMap(cellsOf).flatMap(sentencesOf).flat();
  const subject = subjectOf(text);
  const isForAll = (clause: string) => {
    const before = /^(.*?)\b(?:(?:applies|apply|applicable) to|for) all\b/.exec(clause)?.[1];
    return before !== undefined && [...contentWords(before)].every((word) => ABOUT_COVER.has(word) || subject.has(word));
  };
  return clauses.some((clause) => (/\b(?:each|every|per|level)\b/.test(clause) || isForAll(clause)) && !/\b(?:not|never) (?:\w+ ){0,3}(?:each|every|per|all)\b/.test(clause) && !saysPolicy(clause, subject) && clause.split(" ").some((word) => nouns.has(stem(word))));
}

// A clause that says only where the cover is asked. Words such as "GBP 500 per boat" say something about the amount.
const ASKED_FOR = /^(?:(?:the |this |these )?(?:covers?|questions?) )?(?:is |are )?(?:applies |apply |asked |answered |chosen |selected |available |given )?(?:separately |individually |once )?(?:per|(?:for|to|in|on|at) (?:each|every)|each|every) (\w+)$/;
// "Per policy" is not an item, and "per year" or "per claim" is about an amount or a time.
const NO_ITEM = new Set(["policy", "year", "annum", "month", "week", "day", "period", "term", "quote", "claim", "event", "occurrence", "loss", "cover", "question", "section", "answer", "person", "time", "case"]);

// The items for which the specification clearly asks the cover, such as "boat" of "Applies per boat". It is empty when the
// specification does not say it.
export function askedItems(checklist: Checklist, cover: CoverWords): string[] {
  const { here, elsewhere, titles } = sentencesAbout(checklist, cover);
  return [...new Set([...here, ...elsewhere, ...titles].filter((clauses) => !EXCEPTION.test(clauses.join(" "))).flatMap((clauses) => clauses.flatMap((clause) => ASKED_FOR.exec(clause)?.[1] ?? [])).map(stem))].filter((noun) => !NO_ITEM.has(noun));
}

export const isItemOf = (noun: string, tableText: string) => itemNouns(tableText).has(noun);

// Words that a sentence about the covers in general can have. Another word can name one cover, or another subject.
const ABOUT_COVERS = contentWords("cover covers insurance arranged chosen selected asked taken given set separately individually each every per for by");

// True when a sentence of the specification says that the covers in general are for each item: "Cover is arranged boat by boat". It is no
// proof for the place of one cover, so it only permits a move that has another reason, such as an amount for each item.
export function coversAreForItems(checklist: Checklist, tableText: string): boolean {
  const nouns = new Set([...itemNouns(tableText)].filter((noun) => !NO_ITEM.has(noun)));
  const isForItems = (clause: string) => {
    const each = [...clause.matchAll(EACH), ...clause.matchAll(/\b(\w+) by \1\b/g)].filter(([, noun]) => nouns.has(stem(noun!)));
    if (each.length === 0 || !/\b(?:covers?|insurance)\b/.test(clause) || OTHER_SUBJECT.test(clause) || each.some(({ index }) => NEGATED.test(clause.slice(0, index)))) return false;
    return !/\bsame\b/.test(clause) && [...contentWords(clause)].every((word) => ABOUT_COVERS.has(word) || nouns.has(stem(word)));
  };
  return checklist.sections.some(({ notRead }) => notRead.some(({ text }) => sentencesOf(text).some((clauses) => !EXCEPTION.test(clauses.join(" ")) && clauses.some(isForItems))));
}

// True when the words name the cover, such as "where hull cover is selected".
export function namesCover(words: string, cover: string): boolean {
  const [subject, own] = [subjectOf(cover), contentWords(words)];
  return subject.size > 0 && [...subject].every((word) => own.has(word));
}
