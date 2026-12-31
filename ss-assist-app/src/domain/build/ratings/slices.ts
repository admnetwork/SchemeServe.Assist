import type { RatingItem } from "./items";

// A rate for each slice of a sum: "£3.00 for each £1,000 of the first £20,000, and £1.00 above that" (slice 12 Part B Task 24).
//
// The row of each band sets the premium with one formula: the sum x its rate, plus the part that the lower slices give more. So a sum S in
// the second slice of the example gives (S x 1 + 40,000) / 1,000. The result is exact, because the formula has whole numbers only (F35).

const REST = String.raw`\b(?:remainder|balance|thereafter)\b|\babove that\b`;
const SLICE = new RegExp(String.raw`\b(?:first|next)\s+(?:£|GBP\b|\d|(?:[a-z]+\s+)?(?:thousand|million)\b)|${REST}`, "i");
const MAYBE = new RegExp(String.raw`\b(?:first|next)\b|${REST}`, "i");
// "maybe": the text has such a word with no amount, such as "in the first year".
export function saysSlices(texts: readonly string[]): "yes" | "maybe" | "no" {
  const text = texts.join("\n");
  return SLICE.test(text) ? "yes" : MAYBE.test(text) ? "maybe" : "no";
}
// The words of a slice, for the check of the words that the rating does not use.
export const SLICE_WORDS = "first next remainder remaining balance thereafter above over part slice then rest up";

// A whole number with a number of decimals: 1.80 is 180 with 2.
type Scaled = { units: bigint; places: number };
function scaled(text: string): Scaled {
  const [whole, part = ""] = text.split(".");
  return { units: BigInt(whole + part), places: part.length };
}
const at = ({ units, places }: Scaled, wanted: number) => units * 10n ** BigInt(wanted - places);
const divisor = (a: bigint, b: bigint): bigint => (b === 0n ? (a < 0n ? -a : a) : divisor(b, a % b));

type Slice = { index: number; to?: string; rate?: string };

// The slices from 0 up to the one of the cell, for the same other answers. Undefined: they do not follow each other.
function slicesTo({ factors, cells }: Pick<RatingItem, "factors" | "cells">, index: number, sum: string): Slice[] | undefined {
  const place = factors.findIndex(({ question }) => question === sum);
  const others = (cell: number) => JSON.stringify(cells[cell]!.when.filter((_, one) => one !== place));
  const bands = cells.flatMap((cell, one) => {
    const match = cell.when[place];
    return match?.kind === "range" && others(one) === others(index) ? [{ index: one, from: match.from, to: match.to, ...(cell.state === "built" ? { rate: cell.value } : {}) }] : [];
  });
  const sorted = bands.sort((a, b) => Number(a.from ?? 0) - Number(b.from ?? 0));
  const found = sorted.slice(0, sorted.findIndex((one) => one.index === index) + 1);
  const follows = found.every(({ from }, one) => {
    const start = Number(from ?? 0);
    if (one === 0) return start === 0;
    const end = found[one - 1]!.to;
    // "20000.01" and "20001" start one step after 20,000.
    return end !== undefined && [0, 0.01, 1].some((step) => Math.abs(start - Number(end) - step) < 1e-6);
  });
  return found.length > 0 && follows ? found : undefined;
}

export const areSlices = (item: Pick<RatingItem, "factors" | "cells">, sum: string): boolean => item.cells.every((cell, index) => cell.state !== "built" || slicesTo(item, index, sum) !== undefined);

// The numbers that the bands of the slices can have: the ones of the text, the start of a slice after the end of the one below, and the end
// that "the next £30,000" gives.
export function sliceNumbers({ factors, cells }: Pick<RatingItem, "factors" | "cells">, sum: string, known: ReadonlySet<number>): Set<number> {
  const found = new Set(known);
  cells.forEach((_, index) => {
    const slices = slicesTo({ factors, cells }, index, sum) ?? [];
    const end = Number(slices.at(-1)?.to ?? NaN);
    const below = Number(slices.at(-2)?.to ?? NaN);
    for (const step of [0, 0.01, 1]) found.add(Math.round((below + step) * 100) / 100);
    if (known.has(Math.round((end - below) * 100) / 100)) found.add(end);
  });
  return found;
}

// The premium of a sum in the slice of the cell. Undefined: a lower slice has no rate.
export function sliceFormula(item: RatingItem, index: number, sum: string): string | undefined {
  const slices = slicesTo(item, index, sum);
  const rates = slices?.flatMap(({ rate }) => (rate === undefined ? [] : [scaled(rate)])) ?? [];
  if (slices === undefined || rates.length < slices.length) return undefined;
  const ends = slices.slice(0, -1).map(({ to }) => scaled(to ?? "0"));
  const [ratePlaces, endPlaces] = [rates, ends].map((list) => Math.max(0, ...list.map(({ places }) => places))) as [number, number];
  const own = at(rates.at(-1)!, ratePlaces);
  // Each lower rate is on its slice only. The own rate is on the full sum, so the difference of two rates counts up to each end.
  const more = ends.reduce((total, end, one) => total + at(end, endPlaces) * (at(rates[one]!, ratePlaces) - at(rates[one + 1]!, ratePlaces)), 0n);
  const [top, bottom] = [own * 10n ** BigInt(endPlaces), (item.basis === "per-1000" ? 1000n : 100n) * 10n ** BigInt(ratePlaces + endPlaces)];
  const common = divisor(divisor(top, more), bottom);
  const [rate, plus, by] = [top / common, more / common, bottom / common];
  return `([${sum}_Cover]*${rate}${plus === 0n ? "" : plus < 0n ? String(plus) : `+${plus}`})/${by}`;
}
