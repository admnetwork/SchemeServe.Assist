import type { Checklist } from "./spec-checklist";
import { NO_ITEM, stem } from "./spec-place-words";
import { contentWords, plainWords } from "./spec-texts";

// The place of each cover, when a table of the specification gives it apart from the section of the cover: "Hull | each of the boats" and "Crew
// liability | the policy". The call that builds the section of the hull does not see that table, so it can ask for the hull one time for the
// policy. Such a row is about the cover and not about one question, so it gives a doubt to the person and never a move (spec-place.ts).
//
// Code reads a table only when each row of one column has such words. The name of the cover is in the first column.

// words has the words of the specification, and noun is one word for the item, such as "boat".
export type CoverPlace = { cover: string; words: string; noun: string };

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

// The covers that a table gives to each item.
export function coverPlaces(checklist: Checklist): CoverPlace[] {
  return checklist.sections.flatMap(({ notRead }) => notRead).flatMap(({ kind, text }): CoverPlace[] => {
    const lines = text.split("\n").filter((line) => line.trim() !== "");
    const at = lines.findIndex((line) => LINE.test(line));
    if (kind !== "table" || at === -1) return [];
    const rows = lines.slice(at + 1).map(cellsOf);
    const column = (rows[0] ?? []).findIndex((_, index) => index > 0 && rows.every((row) => itemOf(row[index] ?? "") !== undefined));
    return column === -1 ? [] : rows.flatMap((row) => {
      const [cover, words] = [row[0]!, row[column]!];
      const noun = itemOf(words);
      return cover === "" || noun === null || noun === undefined ? [] : [{ cover, words, noun }];
    });
  });
}

const nameWords = (text: string) => [...contentWords(text)].map(stem).sort().join(" ");

// The place of the cover that the title of a section names, such as "3. Hull", or null.
export function placeOfTitle(title: string, places: readonly CoverPlace[]): CoverPlace | null {
  const name = nameWords(title.replace(/^\d+(?:\.\d+)*\.?\s+/, ""));
  return name === "" ? null : (places.find(({ cover }) => nameWords(cover) === name) ?? null);
}
