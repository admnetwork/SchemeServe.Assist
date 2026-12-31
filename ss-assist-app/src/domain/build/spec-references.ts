import { headingText, linesOf, ownTitle, type SpecSection } from "./spec-sections";

// The other parts of a specification that the text of a section names by number, such as "one of the hulls in 1.1" or "as part 3 gives". The call
// of a section gets only its own section, so it cannot see the answers of such a list. Code finds the number and gives the text of that
// section to the calls that build and correct the section. The text is for reference only: the call of the other section builds its questions.
//
// A number is a reference only when a section of the specification has it, and when the words around it name a place:
// - "section 3", "part 3", "sections 1.1 and 1.2".
// - A number with a dot after "in", "at", "see", "from", "under", "table", or "list", as in "the hulls at 1.1". A word such as "metres" or a
//   percent sign after it makes it an amount.
// "Part 3" is the text under the heading "Part 3", when the specification has such headings. In each other case it is section 3 with the
// sections under it.
//
// Limits:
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
const WORDED = new RegExp(String.raw`\b(section|part|chapter|clause)s?\s+(${NUMBER}(?:${JOIN}${NUMBER})*)${END}`, "gi");
// After a number with no word such as "section", only the end of a clause or a joining word can come.
const AFTER = String.raw`(?=[ \t]*(?:$|[\n|)\]*_"'”’;:!?]|[.,](?!\d)|(?:and|or|if|when|where|but|is|are|has|have|gives?|says?|shows?|lists?|with|as|which|that|for|above|below|unless|because)\b))`;
const BARE = new RegExp(String.raw`\b(?:in|at|see|from|under|table|list)[ \t]+(${DOTTED}(?:${JOIN}${DOTTED})*)${END}${AFTER}`, "gi");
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

// The part of the body of a call. It is empty when the section names no other part, so the request then has no such key.
export function referencesOf(sections: readonly SpecSection[], section: SpecSection): { references?: SectionReference[] } {
  if (ownTitle(section) === "") return {};
  const text = withoutContents(withoutHeadings(section.text));
  const headings = namedHeadings(sections);
  const named = [...[...text.matchAll(WORDED)].map((found) => ({ at: found.index, word: found[1]!.toLowerCase(), list: found[2]! })), ...[...text.matchAll(BARE)].map((found) => ({ at: found.index, word: null, list: found[1]! }))]
    .sort((a, b) => a.at - b.at)
    .flatMap(({ word, list }) => namedBy(word, list, sections, headings));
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
