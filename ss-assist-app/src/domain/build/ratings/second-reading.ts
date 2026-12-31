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

// The ends of the parts of the sum that the text gives: "first £20,000" and "next £30,000" give 20,000 and 50,000. Undefined: the rate of a
// band is on the full sum.
export function partEnds({ bands, cells, source }: RatingItem): number[] | "of-the-bands" | undefined {
  if (bands === undefined) return undefined;
  if (bands.byPerson || bands.used === null) return bands.used === "slices" ? "of-the-bands" : undefined;
  const lines = [...(source.header ?? []), ...new Set(cells.flatMap((cell) => cell.source ?? []))];
  const ends: number[] = [];
  for (const line of lines) {
    const words = wordsOf(line);
    words.forEach((word, index) => {
      const size = amountOf(words[index + 1]);
      if (size === undefined || (word !== "first" && word !== "next")) return;
      if (word === "first") ends.length = 0;
      ends.push((ends.at(-1) ?? 0) + size);
    });
  }
  return ends.length === 0 ? undefined : ends;
}

const EACH = ["each", "every", "per"];
// True when the text gives the amount of the cell for each thing: in the words after the amount, or in the header and the lines above when
// nothing comes after it.
export function isForEach({ source }: RatingItem, cell: Cell): boolean {
  if (cell.edited || cell.state !== "built") return true;
  const words = wordsOf(cell.source ?? source.text);
  const at = words.findIndex((word) => amountOf(word) === Number(cell.value) && /^(?:£|gbp)/.test(word));
  const after = at === -1 ? [] : words.slice(at + 1);
  const next = after.findIndex((word) => amountOf(word) !== undefined || word === "and");
  const own = next === -1 ? after : after.slice(0, next);
  if (own.length > 0) return own.slice(0, 2).some((word) => EACH.includes(word));
  return [...(source.header ?? []), ...(source.context ?? "").split("\n")].some((line) => wordsOf(line).some((word) => EACH.includes(word)));
}
