import type { Cell, RatingItem } from "./items";

// The second reading of a text, for the second calculation (expected-price.ts) only. The review found that both calculations gave the same
// wrong price, because both used one reading of the text. So this file reads the same words in another way, and it uses no code of the first
// reading (slices.ts, each-thing.ts). When the two readings are different, the prices are different too, and the import stops.
//
// The answer of a person is not a reading, so both calculations use it.

const wordsOf = (text: string) => text.toLowerCase().split(/[\s|]+/).filter((word) => word !== "");
const amountOf = (word: string | undefined): number | undefined => {
  const plain = (word ?? "").replace(/^(?:gbp|£)/, "").replace(/[.,;:)]+$/, "").replaceAll(",", "");
  return /^[0-9]+(?:\.[0-9]+)?$/.test(plain) ? Number(plain) : undefined;
};

// The ends of the parts of the sum that the text of the cells gives: "first £20,000" and "next £30,000" give 20,000 and 50,000. The cells are
// those of one case, because each list of an item has its own ends. Undefined: the rate of a band is on the full sum.
export function partEnds({ bands, source }: RatingItem, cells: readonly Cell[], place: number): number[] | "of-the-bands" | undefined {
  if (bands === undefined) return undefined;
  if (bands.byPerson || bands.used === null) return bands.used === "slices" ? "of-the-bands" : undefined;
  const lines = [...(source.header ?? []), ...new Set(cells.flatMap((cell) => cell.source ?? []))].map(wordsOf);
  const lists: number[][] = [];
  const others: number[] = [];
  let isPart = false;
  for (const words of lines) {
    words.forEach((word, index) => {
      const size = amountOf(words[index + 1]);
      if (word === "additional" && size === 1000) isPart = true;
      if (word === "amount" && size === undefined && ["above", "over"].includes(words[index + 1] ?? "")) isPart = true;
      if (size === undefined) return;
      if (["to", "above", "over"].includes(word)) others.push(size);
      if (word === "first") lists.push([size]);
      if (word === "next") lists.at(-1)?.push((lists.at(-1)?.at(-1) ?? 0) + size);
    });
  }
  if (lists.length === 0) return isPart ? [...new Set(others)].sort((a, b) => a - b) : undefined;
  // One text can have the lists of two cases. The list of this case is the one with its ends.
  const given = cells.flatMap(({ when }) => { const match = when[place]; return match?.kind === "range" && match.to !== undefined ? [Number(match.to)] : []; });
  return lists.find((ends) => ends.length === given.length && ends.every((end) => given.includes(end))) ?? lists.at(-1);
}

const EACH = ["each", "every", "per"];
const WHOLE = ["policy", "whole", "entire", "all", "total", "single", "flat", "fixed"];
const letters = (text: string) => text.toLowerCase().split(/[^a-z]+/);
const speaksOfWhole = (text: string) => letters(text).some((word, index, all) => WHOLE.includes(word) || (word === "any" && all[index + 1] === "number") || (word === "one" && ["premium", "price", "charge", "cost", "amount"].includes(all[index + 1] ?? "")));
const saysEach = (text: string) => letters(text).some((word) => EACH.includes(word));

// True when the text gives the amount of the cell for each thing. The words after the amount decide. When there are none, the header of its
// column decides, or a line above. A word for the policy or the whole in the row, the header, or a line above says that it is not so.
export function isForEach({ source }: RatingItem, cell: Cell): boolean {
  if (cell.edited || cell.state !== "built") return true;
  const row = cell.source ?? source.text;
  const words = wordsOf(row);
  const at = words.findIndex((word) => amountOf(word) === Number(cell.value) && /^(?:£|gbp)/.test(word));
  const columns = row.trim().split("|");
  const column = columns.findIndex((text) => wordsOf(text).some((word) => amountOf(word) === Number(cell.value)));
  const after = columns.length > 1 ? wordsOf(columns[column] ?? "").slice(1) : at === -1 ? [] : words.slice(at + 1);
  const next = after.findIndex((word) => amountOf(word) !== undefined || word === "and");
  const own = next === -1 ? after : after.slice(0, next);
  if (own.length > 0) return own.slice(0, 2).some((word) => EACH.includes(word));
  // The row has a "|" at its start, and the header has none.
  const header = columns.length > 1 ? (source.header ?? []).map((one) => one.split("|")[column - 1] ?? "") : [];
  const above = (source.context ?? "").split("\n").filter((line) => !line.includes("|") && line.trim().endsWith(":"));
  return ![row, ...header, ...above].some(speaksOfWhole) && [...header, ...above].some(saysEach);
}
