import { headingText, linesOf, ownTitle, type SpecSection } from "./spec-sections";

// The other parts of a specification that the text of a section names by number, such as "the list of hulls in 1.1" or "see part 3". The call
// of a section gets only its own section, so it cannot see the answers of such a list. Code finds the number and gives the text of that
// section to the calls that build and correct the section. The text is for reference only: the call of the other section builds its questions.
//
// A missed reference only leaves the call as it was, and a false one gives it the wrong text. So a number is a reference only when a section of the
// specification has it, and when the words around it clearly name a place:
// - A whole number, such as "section 3" or "part 3", only when the text points at it: after "see", "refer to", "in", "as", "as per", or "the table at", or before
//   "below" or "above". The next words must not make it a name, such as "section 8 notice".
// - "section 1.1", "sections 1.1 and 1.2".
// - A number with a dot directly after a word for a place in a text, or after that word and "in" or "at": "table 1.1", "the list in 1.1", "the
//   list (1.1)". Also after "see" at the start of a clause, "as per", and the section sign. "Parts" can be goods, so "part 1.1" is no reference.
// The sentence must not speak of another document, such as an Act, a policy, or a letter.
// A number with a dot after only "in", "at", "from", "under", or "to" can be an amount or a date, so it is no reference.
// "Part 3" is the text under the heading "Part 3", when the specification has such headings. In each other case it is section 3 with the
// sections under it.
//
// Limits:
// - "Section 3 has the crew" does not clearly point inside this specification, so it is no reference.
// - "Hulls are in 1.1" and "the excess from 1.1" have no word for a place, so they are no reference.
// - A name with no number, such as "see the list of hulls", is no reference.
// - A specification with no heading has no numbers, so it has no reference.
// - A part that is too long has no text here. The call gets its title, so it can say what it needs.

// text is null for a part that is too long to give.
export type SectionReference = { title: string; text: string | null };

// The most characters of one part. A longer part is not a list of answers, and it can make the call build the wrong questions.
export const MAX_REFERENCE_CHARS = 4000;
// The most characters of all the parts of one call.
export const MAX_ALL_REFERENCE_CHARS = 3 * MAX_REFERENCE_CHARS;
// A specification has at most this number of sections in a plan (MAX_PLAN_SECTIONS in spec-index.ts).
export const MAX_REFERENCES = 300;

const NUMBER = String.raw`\d{1,3}(?:\.\d{1,3})*`;
const DOTTED = String.raw`\d{1,3}(?:\.\d{1,3})+`;
const JOIN = String.raw`\s*(?:(?:,|&|-|–|\band\b|\bor\b|\bto\b)\s*)+`;
const END = String.raw`(?![\d%]|\.\d)`;
const WORDED = new RegExp(String.raw`\b(section|part|chapter|clause|paragraph)(s?)\s+(${NUMBER}(?:${JOIN}${NUMBER})*)${END}`, "gi");
const PLACE = String.raw`\b(?:lists?|tables?|sections?|chapters?|clauses?|paragraphs?|paras?|headings?|appendix|annex)`;
// "The list of hulls in 1.1", and not "the list of boats rated at 1.2".
const LINK = String.raw`(?:[ \t]+(?:(?:of[ \t]+(?:(?:the|our|all)[ \t]+)?[a-z]+[ \t]+)?in|at)[ \t]+|[ \t]*\([ \t]*|[ \t]+)`;
// "We often see 1.5" is no reference, so "see" must start a clause.
const SEE = String.raw`(?<=(?:^|[([.;:,|*_–—-])[ \t]*|\b(?:please|and|or)[ \t]+)see(?:[ \t]+also)?[ \t]+`;
const BARE = new RegExp(String.raw`(?:${PLACE}${LINK}|${SEE}|\bas per[ \t]+|§{1,2}[ \t]*)(${DOTTED}(?:${JOIN}${DOTTED})*)${END}`, "gim");
// After a number that can be an amount, only the end of a clause, a joining word, or the title of the section can come.
const AFTER = /^[ \t]*(?:$|[\n|)\]*_"'”’;:!?]|[.,](?!\d)|(?:and|or|if|when|where|but|is|are|has|have|gives?|says?|shows?|lists?|apply|applies|with|as|which|that|for|above|below|unless|because)\b)/i;

// The number is of a part of another document, or it is a count such as "part 1 of 3".
const DOCUMENT = String.raw`(?:acts?|regulations?|orders?|directive|polic(?:y|ies)|wording|certificate|agreement|contract|treaty|code|standard|guide|handbook|manual)`;
const OF_ANOTHER = [
  /^[\s,(]*of\b(?!\s+(?:this|the|our)\s+(?:specification|spec|document|brief)\b)/i,
  /^(?:[ \t]+\d|\((?:\d{1,2}|[a-z])\))/i,
  new RegExp(String.raw`^[\s,(]*(?:in|from|under|to)\s+(?:[\p{L}\d'’-]+\s+){0,6}${DOCUMENT}\b`, "iu"),
  /^[\s,(]*(?:\p{L}[\p{L}'’-]*\s+){1,6}(?:Act|Regulations|Order|Directive)\b/u,
];
const AFTER_ANOTHER = new RegExp(String.raw`\b${DOCUMENT}(?:['’]s)?(?:\s+\d{4})?[\s,(]*$`, "i");
// The words that point at a whole number. "See part 3 or part 1" points at both.
const POINTS_AT = new RegExp(String.raw`\b(?:see(?:\s+also)?|refer\s+to|in|as(?:\s+per)?|(?:lists?|tables?)\s+at)\s+(?:(?:section|part|chapter|clause|paragraph)s?\s+${NUMBER}${JOIN})*$`, "i");
const NEAR = /^[ \t]+(?:below|above)\b/i;
// A sentence that speaks of another document. A new line starts a sentence only in a list or a table.
const SPEAKS_OF_ANOTHER = new RegExp(String.raw`\b(?:${DOCUMENT}|wordings|clauses|notices?|leases?|statutes?|law|proposal\s+forms?|registers?|registered|letters?|e-?mails?)\b|\bschedule\s+\d`, "i");
const SENTENCE_END = /[.!?]["”’)]?\s|\n\s*(?:\n|[|*•-]|\d+[.)]\s)/g;
const sentenceAt = (text: string, at: number): string => {
  const ends = [...text.matchAll(SENTENCE_END)].map((found) => found.index + found[0].length);
  return text.slice(ends.filter((end) => end <= at).at(-1) ?? 0, ends.find((end) => end > at) ?? text.length);
};
const TITLE_NUMBER = new RegExp(String.raw`^(${NUMBER})\.?\s`);
const NAMED_HEADING = /^(section|part|chapter|clause)\s+(\d{1,3})\b/i;
const HEADING_MARK = /^ {0,3}(?:#{1,6}[ \t]|\*\*|__)/;
const ONLY_A_REFERENCE = new RegExp(String.raw`^(?:(?:see )?(?:section|part|chapter|clause)s?\s+)?${NUMBER}(?:${JOIN}${NUMBER})*$`, "i");

const cellsOf = (row: string) => row.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());

// The text without the columns of a table in which each row has only a reference. Such a table is a list of contents, and its section needs none of
// the parts.
function withoutContents(text: string): string {
  return text.replace(/(?:^[ \t]*\|.*(?:\n|$))+/gm, (table) => {
    const rows = table.split("\n").filter((row) => row.trim() !== "").map(cellsOf);
    const body = rows.slice(rows.findIndex((row) => row.every((cell) => /^:?-+:?$/.test(cell))) + 1);
    const isContents = (column: number) => body.length > 1 && body.every((row) => ONLY_A_REFERENCE.test(row[column] ?? ""));
    return rows.map((row) => `| ${row.map((cell, column) => (isContents(column) ? "" : cell)).join(" | ")} |\n`).join("");
  });
}

// The text without its headings. The heading of the next part can be at the end of a section, and it names no other part.
const withoutHeadings = (text: string) => linesOf(text).map(({ text: line }) => (/^ {0,3}#{1,6}[ \t]/.test(line) || (HEADING_MARK.test(line) && NAMED_HEADING.test(headingText(line))) ? "" : line)).join("\n");

type Heading = { word: string; number: string; at: number };

// The headings such as "Part 3. Boats we refuse", with their places. Many of them have no section of their own.
function namedHeadings(sections: readonly SpecSection[]): Heading[] {
  return sections.filter((section) => ownTitle(section) !== "").flatMap(({ title, text, start }) =>
    linesOf(text).flatMap((line) => {
      const words = headingText(line.text);
      const found = HEADING_MARK.test(line.text) || (line.at === 0 && words === title) ? NAMED_HEADING.exec(words) : null;
      return found === null ? [] : [{ word: found[1]!.toLowerCase(), number: found[2]!, at: start + line.at }];
    }),
  );
}

const numberOf = (section: SpecSection) => TITLE_NUMBER.exec(ownTitle(section))?.[1] ?? null;

// The sections with this number, and the ones under it.
function sectionsAt(word: string | null, number: string, sections: readonly SpecSection[], headings: readonly Heading[]): SpecSection[] {
  const same = headings.filter((one) => one.word === word);
  const place = same.findIndex((one) => one.number === number);
  if (place !== -1) return sections.filter(({ start }) => start >= same[place]!.at && start < (same[place + 1]?.at ?? Number.POSITIVE_INFINITY));
  return sections.filter((section) => {
    const own = numberOf(section);
    return own !== null && (own === number || own.startsWith(`${number}.`));
  });
}

type Named = { title: string; sections: SpecSection[] };

// The parts that one list of numbers names, such as "1.1, 1.2 and 2.2" or "1.1 to 1.3".
function namedBy(word: string | null, list: string, sections: readonly SpecSection[], headings: readonly Heading[]): Named[] {
  const numbers = [...list.matchAll(new RegExp(NUMBER, "g"))].map(({ 0: number, index }) => ({ number, isRange: /(?:\bto|-|–)\s*$/.test(list.slice(0, index)) }));
  const found = numbers.map(({ number }) => sectionsAt(word, number, sections, headings));
  return numbers.flatMap(({ number, isRange }, index): Named[] => {
    const [from, to] = [found[index - 1]?.at(-1), found[index]!];
    const between = isRange && from !== undefined && to.length > 0 ? sections.filter(({ start }) => start > from.start && start < to[0]!.start) : [];
    return [...between.map((section) => ({ title: section.title, sections: [section] })), ...(to.length === 0 ? [] : [{ title: to.length === 1 ? to[0]!.title : `${word === null ? "Section" : `${word[0]!.toUpperCase()}${word.slice(1).toLowerCase()}`} ${number}`, sections: to }])];
  });
}

type Mention = { at: number; word: string | null; list: string };

// The lists of numbers in the text that name a place.
function mentionsIn(text: string, sections: readonly SpecSection[]): Mention[] {
  const titles = sections.map(ownTitle);
  const endsWell = (list: string, end: number) => {
    const number = list.slice(list.search(new RegExp(String.raw`${NUMBER}$`)));
    const rest = text.slice(end);
    return AFTER.test(rest) || titles.some((title) => TITLE_NUMBER.exec(title)?.[1] === number && rest.trimStart().startsWith(title.replace(TITLE_NUMBER, "").trim()));
  };
  const isOther = (at: number, end: number) => SPEAKS_OF_ANOTHER.test(sentenceAt(text, at)) || OF_ANOTHER.some((words) => words.test(text.slice(end, end + 200))) || AFTER_ANOTHER.test(text.slice(Math.max(0, at - 60), at));
  const worded = [...text.matchAll(WORDED)].flatMap((found): Mention[] => {
    const [whole, word, plural, list] = found as unknown as [string, string, string, string];
    const end = found.index + whole.length;
    const isWhole = list.split(new RegExp(JOIN, "i")).some((number) => !number.includes("."));
    if (isOther(found.index, end) || (!isWhole && word.toLowerCase() === "part")) return [];
    const first = new RegExp(`^${NUMBER}`).exec(list)![0];
    // "As section 1, 2 boats at most" names section 1 only.
    const isAll = endsWell(list, end) || (!isWhole && plural !== "");
    if (isWhole) {
      const isPointedAt = POINTS_AT.test(text.slice(Math.max(0, found.index - 100), found.index)) || NEAR.test(text.slice(end));
      if (!isPointedAt || (!isAll && !endsWell(first, end - list.length + first.length))) return [];
    }
    return [{ at: found.index, word: word.toLowerCase(), list: isAll ? list : first }];
  });
  const bare = [...text.matchAll(BARE)].flatMap((found): Mention[] => {
    const end = found.index + found[0].length;
    return isOther(found.index, end) || !endsWell(found[1]!, end) ? [] : [{ at: found.index, word: null, list: found[1]! }];
  });
  // "Section 1.1" has both forms.
  return [...worded, ...bare].sort((a, b) => a.at - b.at);
}

// The part of the body of a call. It is empty when the section names no other part, so the request then has no such key.
export function referencesOf(sections: readonly SpecSection[], section: SpecSection): { references?: SectionReference[] } {
  if (ownTitle(section) === "") return {};
  const text = withoutContents(withoutHeadings(section.text));
  const headings = namedHeadings(sections);
  const named = mentionsIn(text, sections).flatMap(({ word, list }) => namedBy(word, list, sections, headings));
  const references: SectionReference[] = [];
  const given = new Set([section.id]);
  let size = 0;
  for (const part of named) {
    const others = part.sections.filter(({ id }) => !given.has(id));
    const length = others.reduce((sum, one) => sum + one.text.length, 0);
    if (others.length === 0 || references.length + others.length > MAX_REFERENCES) continue;
    if (length > MAX_REFERENCE_CHARS || size + length > MAX_ALL_REFERENCE_CHARS) {
      if (!references.some(({ title }) => title === part.title)) references.push({ title: part.title, text: null });
      continue;
    }
    size += length;
    for (const one of others) {
      given.add(one.id);
      references.push({ title: one.title, text: one.text });
    }
  }
  return references.length === 0 ? {} : { references };
}
