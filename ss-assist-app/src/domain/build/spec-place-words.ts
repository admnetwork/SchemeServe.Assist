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
export const stem = (word: string) => word.replace(/ies$/, "y").replace(/s$/, "");
// The words for one item of a table, from its text.
const itemNouns = (tableText: string) => new Set([...plainWords(tableText).split(" ").filter((word) => word !== "").map(stem), "item"]);

// The text without the words that only say "in each item", such as "for this boat" and "for all boats", for a table of boats.
export function withoutItems(text: string, tableText: string): string {
  const nouns = itemNouns(tableText);
  return plainWords(text).replace(/ (?:for|of|across|in|on|at) (?:this|that|each|every|all)(?: the)? (\w+)/g, (found: string, noun: string) => (nouns.has(stem(noun)) ? "" : found));
}

// A sentence as its clauses, because "refer if selected, one cover for the whole policy" says two things.
type Sentence = string[];
const clausesOf = (sentence: string): Sentence => sentence.split(/[;:()]|,(?!\d)|\s[-–—]\s/).map(plainWords).filter((clause) => clause !== "");
const sentencesOf = (text: string): Sentence[] => text.split(/(?<=[.;!?])\s+|\n/).map(clausesOf).filter((clauses) => clauses.length > 0);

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
// names no other one. shared has the ones of them that start with "it" after a sentence about this cover and another question. elsewhere has the sentences of the other sections that name it.
function sentencesAbout(checklist: Checklist, { text, sectionId, rows }: CoverWords): { here: Sentence[]; elsewhere: Sentence[]; titles: Sentence[]; shared: Sentence[] } {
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
    // "It is asked one time" is about the question of the sentence before it. "The hull survey" is another question than "hull cover", but "hull cover
    // and the hull survey" names both.
    const goesOn = (before: Sentence | undefined, clauses: Sentence): "other" | "both" | null => {
      if (before === undefined || !/^(?:it|this|that)\b/.test(clauses[0]!) || names(clauses.join(" "), subject)) return null;
      const words = before.join(" ");
      const named = others.filter((other) => names(words, other));
      if (named.length === 0) return null;
      const count = (word: string) => words.split(" ").filter((one) => contentWords(one).has(word)).length;
      return subject.size > 0 && [...subject].every((word) => count(word) > named.filter((other) => other.has(word)).length) ? "both" : "other";
    };
    const found = section.notRead.flatMap((part) => sentencesOf(part.text).flatMap((clauses, index, all) => (isAbout(clauses) ? [{ clauses, after: goesOn(all[index - 1], clauses) }] : []))).filter(({ after }) => after !== "other");
    return { isOwn, titles: sentencesOf(section.title).filter(isAbout), sentences: found.map(({ clauses }) => clauses), shared: found.flatMap(({ clauses, after }) => (after === "both" ? [clauses] : [])) };
  });
  const of = (isOwn: boolean) => outside.filter((one) => one.isOwn === isOwn).flatMap(({ sentences }) => sentences);
  return { here: [...rows.flatMap(cellsOf).flatMap(sentencesOf), ...of(true)], elsewhere: of(false), titles: outside.flatMap(({ titles }) => titles), shared: outside.flatMap(({ shared }) => shared) };
}

// What the specification clearly says about the place of the cover. policy tells if its row or its section says it, or only
// another section, or a sentence that can be about another question. eachHere is true when its row or its section says "each".
export type PlaceWords = { each: boolean; eachHere: boolean; policy: "here" | "elsewhere" | null };

export function placeWords(checklist: Checklist, cover: CoverWords, tableText: string): PlaceWords {
  const { here, elsewhere, titles, shared } = sentencesAbout(checklist, cover);
  const read = (sentences: readonly Sentence[]) => sentences.map((sentence) => readSentence(sentence, itemNouns(tableText), subjectOf(cover.text)));
  const isShared = read(shared).includes("policy");
  const [own, other] = [read([...here.filter((sentence) => !isShared || !shared.includes(sentence)), ...[cover.text, ...cover.rows.map((row) => row.text)].flatMap(sentencesOf)]), read(elsewhere)];
  return { eachHere: own.includes("each"), each: [...own, ...other, ...read(titles)].includes("each"), policy: own.includes("policy") ? "here" : isShared || other.includes("policy") ? "elsewhere" : null };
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
export const NO_ITEM = new Set(["policy", "year", "annum", "month", "week", "day", "period", "term", "quote", "claim", "event", "occurrence", "loss", "cover", "question", "section", "answer", "person", "time", "case"]);

// The items for which the specification clearly asks the cover, such as "boat" of "Applies per boat". It is empty when the
// specification does not say it.
export function askedItems(checklist: Checklist, cover: CoverWords): string[] {
  const { here, elsewhere, titles } = sentencesAbout(checklist, cover);
  return [...new Set([...here, ...elsewhere, ...titles].filter((clauses) => !EXCEPTION.test(clauses.join(" "))).flatMap((clauses) => clauses.flatMap((clause) => ASKED_FOR.exec(clause)?.[1] ?? [])).map(stem))].filter((noun) => !NO_ITEM.has(noun));
}

export const isItemOf = (noun: string, tableText: string) => itemNouns(tableText).has(noun);

// Words that a sentence about the covers in general can have, in its clause about the items and before it. Another word can name one
// cover, another subject, or a case such as "in our old scheme".
const ABOUT_COVERS = contentWords("cover covers insurance arranged arrange arranges chosen choose chooses selected select selects picked pick picks asked ask asks taken given set separate separately individual individually own different each every per for by client customer broker proposer");
// Words that the clauses after it can also have: "with some optional covers at policy level where we say so".
const AFTER_ITEMS = contentWords("optional policy level say says said state stated some other others we so");
// The sentence denies, limits, or asks about what it says, or it is about the past.
const NO_STATEMENT = /\?|\b(?:no|not|never|none|nor|cannot|without|rather|instead|but|however|although|though|only|or|same|if|when|unless|until|provided|subject|depend\w*|must|was|were|had|used|would|could|might|may)\b|n['’]t\b/i;
const FOR_ITEMS = [EACH, /\b(\w+) by \1\b/g];

const SPEAKS_OF = { covers: /\b(?:covers?|insurance)\b/, questions: /\bquestions?\b/ } as const;
const QUESTIONS = contentWords("question questions answer answered answers");

// The items for which a sentence arranges the covers, or the questions, in general. noun is one word, such as "boat".
export type GeneralItems = { noun: string; about: "covers" | "questions" };

// A judge of the sentences that a model reads in running text. It is stricter than placeWords, which reads the rows and the notes of a table.
// A sentence says "each item" only as a whole: each word that code does not know makes the result "no proof". subject has the words of one
// cover that the sentence can also have. about tells what the sentence must speak of.
function sayForItems(texts: readonly string[], tableText: string, subject: ReadonlySet<string>, about: GeneralItems["about"] = "covers"): boolean {
  const nouns = new Set([...itemNouns(tableText)].filter((noun) => !NO_ITEM.has(noun)));
  const hasOnly = (words: string, ...known: ReadonlySet<string>[]) => [...contentWords(words)].every((word) => nouns.has(stem(word)) || known.some((one) => one.has(word)));
  const says = (sentence: string) => {
    if (NO_STATEMENT.test(sentence) || EXCEPTION.test(sentence) || /\d/.test(sentence)) return false;
    const clauses = clausesOf(sentence);
    const at = clauses.findIndex((clause) => FOR_ITEMS.some((pattern) => [...clause.matchAll(pattern)].some(([, noun]) => nouns.has(stem(noun!)))));
    if (at === -1) return false;
    const until = clauses.slice(0, at + 1).join(" ");
    // "Where" before the items is a condition. After them, it can say which covers are for the policy.
    if (!SPEAKS_OF[about].test(until) || CONDITION.test(until) || ![...subject].every((word) => contentWords(until).has(word))) return false;
    return hasOnly(until, ABOUT_COVERS, subject, ...(about === "questions" ? [QUESTIONS] : [])) && hasOnly(clauses.slice(at + 1).join(" "), ABOUT_COVERS, AFTER_ITEMS);
  };
  // A PDF breaks a sentence over lines, so a line is not a sentence here.
  return texts.flatMap(sentencesIn).some(says);
}

const sentencesIn = (text: string) => text.split(/\n\s*\n/).flatMap((block) => block.replace(/\s+/g, " ").split(/(?<=[.!?])\s+/));

const textsOf = (sections: Checklist["sections"]) => sections.flatMap(({ notRead }) => notRead.map(({ text }) => text));

// True when a sentence of the specification says that the covers in general are for each item: "Cover is arranged boat by boat", or "Each boat
// has its own cover". It is no proof for the place of one cover, so it only permits a move that has another reason, such as an amount for each
// item.
export const coversAreForItems = (checklist: Checklist, tableText: string): boolean => sayForItems(textsOf(checklist.sections), tableText, new Set());

// Words that can give a question to the policy. FOR_POLICY has the ones that speak of nothing else.
const POLICY_WORDS = /\b(?:policy|policies|once|one time|single|whole|entire|complete|overall|blanket)\b/;
const FOR_POLICY = /\b(?:once|one time|(?:per|for the|whole|entire) policy|policy (?:level|wide))\b/;
const GOES_ON = /^(?:it|this|that|they|these|those)\b/;

// True when a sentence names the question and has words for the policy, also when code cannot read what it says. It is a reason to stop a move, and
// never a proof. A sentence names the question with a half of its words. With clear words for the policy, one word that no other question of the
// specification has is enough. The next sentence can go on about it with "it".
export function canBeForPolicy(checklist: Checklist, { text, rows }: CoverWords): boolean {
  const items = checklist.sections.flatMap((section) => section.items);
  const others = new Set(items.filter((item) => !rows.includes(item)).flatMap((item) => [...contentWords(item.text)]));
  const names = [text, ...rows.map((row) => row.text)].map(contentWords).filter((words) => words.size > 0);
  const own = new Set(names.flatMap((words) => [...words]).filter((word) => !others.has(word) && !/\d/.test(word)));
  const isNamed = (sentence: string) => {
    const has = contentWords(sentence);
    return names.some((words) => [...words].filter((word) => has.has(word)).length * 2 >= words.size) || (FOR_POLICY.test(plainWords(sentence)) && [...own].some((word) => has.has(word)));
  };
  const saysPolicyOf = (sentence: string) => POLICY_WORDS.test(plainWords(sentence));
  if (rows.flatMap(cellsOf).some(saysPolicyOf) || [text, ...rows.flatMap((row) => [row.text, row.from?.sentence ?? ""])].some(saysPolicyOf)) return true;
  return [...checklist.sections.map(({ title }) => title), ...textsOf(checklist.sections)].some((block) => {
    // A message in quotation marks also ends a sentence.
    const sentences = sentencesIn(block).flatMap((sentence) => sentence.split(/(?<=[.!?]["”'’])\s+/));
    return sentences.some((sentence, index) => isNamed(sentence) && (saysPolicyOf(sentence) || (GOES_ON.test(plainWords(sentences[index + 1] ?? "")) && saysPolicyOf(sentences[index + 1]!))));
  });
}

// True when the question or its row is about all the items of the table, such as "How many boats" and "Value of all boats". One answer is then for
// the policy. Each plural of the item counts, because code does not know what the words say about the items.
export function isAboutAllItems(checklist: Checklist, { text, rows }: CoverWords, tableText: string): boolean {
  const nouns = new Set([...[...contentWords(tableText)].filter((word) => !ABOUT_TABLE.has(word)).map((word) => stem(word.replace(/ie$/, "y"))), ...generalItems(checklist).map(({ noun }) => noun), "item"]);
  return [text, ...rows.flatMap((row) => [row.text, row.from?.quote ?? "", ...cellsOf(row)])].map(plainWords).some((words) => {
    const all = words.split(" ");
    return all.some((word, index) => nouns.has(stem(word)) && (stem(word) !== word || /\b(?:all|any|each of|how many|number of)\b/.test(all.slice(Math.max(0, index - 4), index).join(" "))));
  });
}

// The items of each such sentence, also when no table has them.
export function generalItems(checklist: Checklist): GeneralItems[] {
  const sentences = textsOf(checklist.sections).flatMap(sentencesIn);
  const found = sentences.flatMap((sentence) => {
    const nouns = new Set(FOR_ITEMS.flatMap((pattern) => [...plainWords(sentence).matchAll(pattern)].map(([, noun]) => stem(noun!))));
    return [...nouns].flatMap((noun) => (["covers", "questions"] as const).filter((about) => !NO_ITEM.has(noun) && sayForItems([sentence], noun, new Set(), about)).map((about) => ({ noun, about })));
  });
  return found.filter((one, index) => found.findIndex(({ noun, about }) => noun === one.noun && about === one.about) === index);
}

// True when a sentence of the section of the cover names it and says that it is for each item: "Hull cover is asked for each boat".
export function coverIsForItems(checklist: Checklist, { text, sectionId }: CoverWords, tableText: string): boolean {
  const subject = subjectOf(text);
  return subject.size > 0 && sayForItems(textsOf(checklist.sections.filter((section) => section.sectionId === sectionId)), tableText, subject);
}

// Words of a table text that name no item, such as "Property details".
const ABOUT_TABLE = contentWords("detail list schedule table information");

// The one noun for an item of the table, or null: "boat" for "Boats", "Boat details", and "For each boat, give the details below".
function itemNoun(tableText: string): string | null {
  const each = [...new Set([...plainWords(tableText).matchAll(EACH)].map(([, noun]) => stem(noun!)))].filter((noun) => !NO_ITEM.has(noun));
  const own = each.length > 0 ? each : [...contentWords(tableText)].filter((word) => !ABOUT_TABLE.has(word)).map((word) => stem(word.replace(/ie$/, "y")));
  return own.length === 1 ? own[0]! : null;
}

// Another person or thing, or a second statement.
const OTHER_THING = /\b(?:the|that|this|these|those|each|every|any|all|other|another|same|we|us|you|they|who|whom|whose|whether|their|his|her|our|your|proposer|insured|insurer|client|customer|applicant|broker|owner|policy|policies)\b/;

// The words that a quote says about one item of the table, or null: "laid up" in "whether the boat is laid up". The item must be the subject, so the
// word after it is a verb, or a word that cannot make a longer name such as "the boat owner". No other thing can be there.
function saidOfItem(quote: string, noun: string): string | null {
  // The words that follow a comma can be about the answer: "whether the boat is laid up, and a yes brings more questions".
  const asked = quote.split(/[,;:](?!\d)|(?<=[.!?])\s/).map(plainWords).flatMap((clause) => {
    // "If the boat is let" at the start is a condition, and it asks nothing.
    const [, one, rest] = /(?:\bwhether|(?<=\w )if) (?:the|that|this|each) (\w+) ((?:is|has|was|will|can|does|needs|contains) .+)$/.exec(clause) ?? /^(?:is|has|was|will|can|does) (?:the|that|this|each) (\w+) ((?:in|on|at|near|within|under|used|let|empty|a|an|ever|currently|undergoing|\w{3,}ed)\b.*)$/.exec(clause) ?? [];
    return one === undefined ? [] : [{ one, rest: rest!, before: clause.slice(0, clause.indexOf(` ${one} `)) }];
  });
  const [only] = asked;
  return asked.length === 1 && only!.one === noun && !OTHER_THING.test(only!.rest) && !/\b(?:policy|policies|proposer|insured|client|once)\b/.test(only!.before) ? only!.rest : null;
}

// True when the question asks about one item of the table. A quote can hold more than one question, such as "if the boat is let and for a list of past
// insurers". So the text of the question must also be about the item, or have the words that the quote says about it. With a second part after
// "and", it must then also name the item.
export function asksAboutItem(quote: string, text: string, tableText: string): boolean {
  const noun = itemNoun(tableText);
  if (noun === null || NO_ITEM.has(noun)) return false;
  const said = saidOfItem(quote, noun);
  if (said === null) return false;
  if (saidOfItem(text, noun) !== null) return true;
  const [first = "", ...more] = said.split(" and ");
  const words = contentWords(text);
  return [...contentWords(first)].some((word) => words.has(word)) && (more.length === 0 || [...words].some((word) => stem(word) === noun));
}

// True when the words say that a question is for each item, and these are the items of the table: "For each dog" and the table "Dogs", or a table
// with the words "each dog" in its text. A table such as "Dog visits" has other items, so the answer is then false.
export function isForItemsOf(words: string, tableText: string): boolean {
  const eachIn = (text: string) => [...plainWords(text).matchAll(EACH)].map(([, noun]) => stem(noun!)).filter((noun) => !NO_ITEM.has(noun));
  const nouns = eachIn(words);
  const own = [...contentWords(tableText)].filter((word) => !ABOUT_TABLE.has(word)).map(stem);
  const isItem = (noun: string) => eachIn(tableText).includes(noun) || (own.length === 1 && stem(own[0]!.replace(/ie$/, "y")) === noun);
  return nouns.length > 0 && nouns.every(isItem) && sentencesOf(words).every((clauses) => readSentence(clauses, new Set(nouns), new Set()) === "each");
}

// True when the words name the cover, such as "where hull cover is selected".
export function namesCover(words: string, cover: string): boolean {
  const [subject, own] = [subjectOf(cover), contentWords(words)];
  return subject.size > 0 && [...subject].every((word) => own.has(word));
}
