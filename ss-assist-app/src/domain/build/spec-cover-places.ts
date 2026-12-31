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
// Code reads a table only when each row of one column has such words. The name of the cover is in the first column.

// words has the words of the specification, and noun is one word for the item, such as "boat", or null for the policy. row has the row with its
// header, and short has only its name and its place.
export type CoverPlace = { cover: string; words: string; noun: string | null; sectionId: string; row: string; short: string };

const EACH_ITEM = /^(?:(?:for|in|at|on|to) )?(?:(?:each|every)(?: one)?(?: of(?: (?:the|our|your|their))?)?|per) (\w+)$/;
const THE_POLICY = /^(?:(?:for|on|to|per) )?(?:(?:the|a|each|one) )?(?:whole |entire )?policy$/;
const LINE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

const cellsOf = (row: string) => row.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.replace(/\*\*|__|`/g, "").trim());

// The item of a cell: null for the policy, and undefined for other words.
function itemOf(cell: string): string | null | undefined {
  const words = plainWords(cell);
  if (THE_POLICY.test(words)) return null;
  const noun = EACH_ITEM.exec(words)?.[1];
  return noun === undefined || NO_ITEM.has(stem(noun)) ? undefined : stem(noun);
}

const rowText = (...rows: string[][]) => rows.map((cells) => `| ${cells.join(" | ")} |`).join("\n");

// The place of each cover of a table. A table that gives no cover to an item does not count.
export function coverPlaces(checklist: Checklist): CoverPlace[] {
  return checklist.sections.flatMap(({ sectionId, notRead }) => notRead.map((part) => ({ sectionId, ...part }))).flatMap(({ sectionId, kind, text }): CoverPlace[] => {
    const lines = text.split("\n").filter((line) => line.trim() !== "");
    const at = lines.findIndex((line) => LINE.test(line));
    if (kind !== "table" || at < 1) return [];
    const header = cellsOf(lines[at - 1]!);
    const rows = lines.slice(at + 1).map(cellsOf);
    const column = (rows[0] ?? []).findIndex((_, index) => index > 0 && rows.every((row) => itemOf(row[index] ?? "") !== undefined));
    if (column === -1 || rows.every((row) => itemOf(row[column]!) === null)) return [];
    const isShort = (_: string, index: number) => index === 0 || index === column;
    return rows.filter((row) => row[0] !== "").map((row) => ({ cover: row[0]!, words: row[column]!, noun: itemOf(row[column]!) ?? null, sectionId, row: rowText(header, row), short: rowText(header.filter(isShort), row.filter(isShort)) }));
  });
}

const nameWords = (text: string) => [...contentWords(text)].map(stem).sort().join(" ");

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
