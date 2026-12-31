import { specChecklist, type Checklist } from "./spec-checklist";
import { MAX_GENERAL_CHARS } from "./spec-general";
import { NO_ITEM, stem } from "./spec-place-words";
import type { SpecSection } from "./spec-sections";
import { contentWords, plainWords } from "./spec-texts";

// The place of each cover, when a table of the specification gives it apart from the section of the cover: "Hull | each of the boats" and "Crew
// liability | the policy". The call that builds the section of the hull does not see that table, so it can ask for the hull one time for the
// policy. So the calls that build and correct the section get the row of its cover, as a sentence about more than one subject (spec-general.ts). Such a
// row is about the cover and not about one question. So after the build it gives a doubt to the person and never a move (spec-place.ts).
//
// A table can also say where an excess, a charge, or a document goes. So code reads no table whose headings, section title, or words directly
// before it speak of such a thing. The name of the cover is in the first column. A row whose place code cannot read gives nothing.
//
// Limit: a cover for the policy that the build puts in the table of the items gives no doubt.

// heading has the heading of the column, and words has the words of the specification under it. noun is one word for the item, such as "boat", or
// null for the policy. row has the row with its header, and short has only its name and its place.
export type CoverPlace = { cover: string; heading: string; words: string; noun: string | null; sectionId: string; row: string; short: string };

const OTHER_THING = /\b(?:excess\w*|deductibles?|limits?|maximum|minimum|premiums?|pric\w+|costs?|charg\w+|fees?|rate[sd]?|rating|tax\w*|commissions?|discounts?|loadings?|pay\w*|paid|documents?|certificates?|wordings?|schedules?|claims?|claimed|sen[dt]|sends|issued?|survey\w*|inspect\w*|refer\w*|endorse\w*|authority)\b/;
const EACH_ITEM = /^(?:(?:for|in|at|on|to) )?(?:(?:each|every)(?: one)?(?: of(?: (?:the|our|your|their))?)?|per) (\w+)$/;
const THE_POLICY = /^(?:(?:for|on|to|per) )?(?:(?:the|a|each|one) )?(?:whole |entire )?policy$/;
const LINE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

const cellsOf = (row: string) => row.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((cell) => cell.replace(/\*\*|__|`/g, "").trim());

// The item of a cell: null for the policy, and undefined for other words.
function itemOf(cell: string): string | null | undefined {
  const words = plainWords(cell);
  if (THE_POLICY.test(words)) return null;
  const noun = EACH_ITEM.exec(words)?.[1];
  return noun === undefined || NO_ITEM.has(stem(noun)) ? undefined : stem(noun);
}

const rowText = (...rows: string[][]) => rows.map((cells) => `| ${cells.join(" | ")} |`).join("\n");

// The places that one table gives. More than one column can have them. Half of the rows or more must have words that code can read, and one of them
// must be for an item. A table that gives no cover to an item does not count.
function placesIn(text: string, sectionId: string): CoverPlace[] {
  const lines = text.split("\n").filter((line) => line.trim() !== "");
  const at = lines.findIndex((line) => LINE.test(line));
  if (at < 1) return [];
  const header = cellsOf(lines[at - 1]!);
  const rows = lines.slice(at + 1).map(cellsOf);
  if (OTHER_THING.test(plainWords(header[0] ?? ""))) return [];
  return header.flatMap((heading, column): CoverPlace[] => {
    const nouns = rows.map((row) => itemOf(row[column] ?? ""));
    const read = nouns.filter((noun) => noun !== undefined);
    if (column === 0 || OTHER_THING.test(plainWords(heading)) || read.length * 2 < rows.length || read.every((noun) => noun === null)) return [];
    const isShort = (_: string, index: number) => index === 0 || index === column;
    return rows.flatMap((row, index) => {
      const noun = nouns[index];
      return noun === undefined || nameWords(row[0]!) === "" ? [] : [{ cover: row[0]!, heading, words: row[column]!, noun, sectionId, row: rowText(header, row), short: rowText(header.filter(isShort), row.filter(isShort)) }];
    });
  });
}

const lastSentence = (text: string) => text.trim().split(/(?<=[.!?])\s+|\n/).at(-1) ?? "";

// The place of each cover in the tables of the specification. A cover with two different places has none, because code cannot know the right one.
export function coverPlaces(checklist: Checklist): CoverPlace[] {
  const all = checklist.sections.filter(({ title }) => !OTHER_THING.test(plainWords(title))).flatMap(({ sectionId, notRead }) =>
    notRead.flatMap(({ kind, text }, index) => {
      const before = notRead[index - 1];
      return kind !== "table" || (before?.kind === "text" && OTHER_THING.test(plainWords(lastSentence(before.text)))) ? [] : placesIn(text, sectionId);
    }),
  );
  const same = ({ cover }: CoverPlace) => all.filter((one) => nameWords(one.cover) === nameWords(cover));
  return all.filter((one) => same(one)[0] === one && same(one).every(({ noun }) => noun === one.noun));
}

// Words that a title can add to the name of a cover: "Hull cover", "Hull insurance", and "Hull (optional)".
const NOT_IN_NAME = new Set(["cover", "insurance", "optional"]);
const nameWords = (text: string) => [...contentWords(text)].map(stem).filter((word) => !NOT_IN_NAME.has(word)).sort().join(" ");

// The place of the cover that the title of a section names, such as "3. Hull", or null.
export function placeOfTitle(title: string, places: readonly CoverPlace[]): CoverPlace | null {
  const name = nameWords(title.replace(/^\d+(?:\.\d+)*\.?\s+/, ""));
  return name === "" ? null : (places.find(({ cover }) => nameWords(cover) === name) ?? null);
}

// The part of the body of a call that builds or corrects the section: the row of its cover. It is empty when no table of another section has the
// cover, so the request then has no such key. A specification with no heading has only made titles, so its calls get no row, and their own
// general sentences stay.
export function coverRowOf(sections: readonly SpecSection[], section: SpecSection): { general?: string[] } {
  const checklist = specChecklist(sections);
  const title = checklist.sections.find(({ sectionId }) => sectionId === section.id)?.title ?? "";
  const place = placeOfTitle(title, coverPlaces(checklist).filter(({ sectionId }) => sectionId !== section.id));
  const text = [place?.row, place?.short].find((one) => one !== undefined && one.length <= MAX_GENERAL_CHARS);
  return text === undefined ? {} : { general: [text] };
}
