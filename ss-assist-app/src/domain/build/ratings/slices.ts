import type { BandRates, RatingItem } from "./items";
import { priceWords } from "./price-places";
import type { GivenCell, GivenItem } from "./reply";

// A rate for each slice of a sum: "£3.00 for each £1,000 of the first £20,000, and £1.00 above that" (slice 12 Part B Task 24).
//
// The row of each band sets the premium with one formula: the sum x its rate, plus the part that the lower slices give more. So a sum S in
// the second slice of the example gives (S x 1 + 40,000) / 1,000. The formula has whole numbers only (F35).
//
// A rate with bands on its own sum can also be one rate on the full sum. Most texts do not say which one. So code decides only for the clear
// forms below, and the person answers for each other text.

// The words of a slice, for the check of the words that the rating does not use.
export const SLICE_WORDS = "first next remainder remaining balance thereafter above over part slice then rest up";
// The clear form: "the first £20,000", then "the next £30,000" for each slice in the middle, and a last slice with no end.
const SIZE = /\b(first|next)\s+(?:£|GBP\s?)?([0-9][0-9,]*(?:\.[0-9]+)?)(?![0-9]|\s*(?:%|k\b|m\b|thousand|million))/gi;
const ON_FULL = /\b(?:full|whole|entire|total|all)\b/i;
// "£1.00 for each £1,000 of the full sales".
const EACH_FULL = /\b(?:of|on)\s+(?:all\b|(?:the\s+)?(?:full|whole|entire|total)\b)/i;
// "The total sales up to £20,000" is a part of the sum, so a limit in the same clause, or directly after it, takes the full sum away.
const LIMIT = String.raw`(?:up to|above|over|below|under|beyond|between|from|exceed(?:s|ing)?|in excess of|(?:more|less) than|to\s+(?:£|GBP\s?)?[0-9,]+)\b`;
const FULL_TO_LIMIT = new RegExp(String.raw`${EACH_FULL.source}(?:(?!\band\b|[.;:]|,\s).)*(?:,\s+)?\b${LIMIT}`, "i");
const saysFull = (words: string) => EACH_FULL.test(words) && !FULL_TO_LIMIT.test(words);
// Two more clear forms for a part of the sum: "for each additional £1,000", and "of the amount above £20,000".
const EACH_PART = /\b(?:each|every|per)\s+additional\s+(?:£|GBP\s?)?1[, ]?000\b|\bof the amount (?:above|over)\s+(?:£|GBP\s?)?\d/i;
const NO_CHARGE = /(?:£|\bGBP\s?)0(?:\.0+)?(?![0-9.])|\bno (?:further |extra |additional |more )?(?:charge|premium|cost)\b/i;
export const saysNoCharge = (text: string): boolean => NO_CHARGE.test(text);

const pounds = (value: number, decimals = 0) => `£${value.toLocaleString("en-GB", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
const step = (value: number) => Math.round(value * 100) / 100;
type Line = { cells: number[]; ends: number[]; sizes: number[] };

// The slices of the cells with the same other answers, when their texts have the clear form. textOf: the row or the sentence of a cell, and
// its header.
function clearLine(given: GivenItem, place: number, cells: number[], textOf: (cell: GivenCell) => readonly string[]): Line | undefined {
  const text = [...new Set(cells.flatMap((index) => textOf(given.cells[index]!)))].join("\n");
  const sizes = [...text.matchAll(SIZE)].map(([, word, size]) => ({ isFirst: word!.toLowerCase() === "first", size: Number(size!.replaceAll(",", "")) }));
  const bands = cells.map((index) => given.cells[index]!.when[place]!);
  const last = bands.at(-1)!;
  if (ON_FULL.test(text) || sizes.length === 0 || sizes.some(({ isFirst }, index) => isFirst !== (index === 0))) return undefined;
  if (sizes.length !== bands.length && !(sizes.length === bands.length - 1 && last.to === null)) return undefined;
  let below = 0;
  const ends = sizes.map(({ size }) => (below = step(below + size)));
  // The model can give the size of a slice in place of its end.
  const isEnd = sizes.every(({ size }, index) => [ends[index], size].includes(Number(bands[index]!.to ?? NaN)));
  const isStart = bands.every(({ from }, index) => (index === 0 ? Number(from ?? 0) === 0 : [ends[index - 1]!, Number(bands[index - 1]!.to)].some((end) => [0, 0.01, 1].some((more) => step(Number(from ?? NaN) - end) === more))));
  return isEnd && isStart ? { cells, ends, sizes: sizes.map(({ size }) => size) } : undefined;
}

// What the words of each price say about its band, when no band has the words "first" and "next". Undefined: the words are not clear.
function saidOf(given: GivenItem, place: number, cells: number[], textOf: (cell: GivenCell) => readonly string[]): "full" | Line | undefined {
  const all = cells.map((index) => given.cells[index]!);
  const values = all.flatMap(({ value }) => (value === null ? [] : [Number(value)]));
  const words = all.map((cell) => (cell.value === null ? [] : priceWords(textOf(cell)[0] ?? "", Number(cell.value), values).after));
  if (words.some((own) => own.length !== 1) || all.some((cell) => textOf(cell).some((text) => text.search(SIZE) !== -1))) return undefined;
  if (words.every(([own]) => saysFull(own!))) return "full";
  if (words.length < 2 || !words.every(([own], index) => EACH_PART.test(own!) === (index > 0)) || all.some((cell) => textOf(cell).some((text) => ON_FULL.test(text)))) return undefined;
  const bands = all.map(({ when }) => when[place]!);
  const ends = bands.flatMap(({ to }) => (to === null ? [] : [Number(to)]));
  const follow = bands.every(({ from }, index) => (index === 0 ? Number(from ?? 0) === 0 : [0, 0.01, 1].some((more) => step(Number(from ?? NaN) - (ends[index - 1] ?? NaN)) === more)));
  return follow ? { cells, ends, sizes: [] } : undefined;
}

// The bands of a rate on its own sum, and the item with the ends of the slices. Undefined: the item has one rate for each case, or only the
// first band has a rate, and the two answers then give one price.
export function readBands(given: GivenItem, sum: string, textOf: (cell: GivenCell) => readonly string[]): { given: GivenItem; bands: BandRates } | undefined {
  const place = given.factors.findIndex(({ question }) => question === sum);
  if (place === -1 || given.cells.some(({ when }) => when.length !== given.factors.length)) return undefined;
  const lines = new Map<string, number[]>();
  given.cells.forEach(({ when }, index) => {
    if (when[place]!.from === null && when[place]!.to === null) return;
    const key = JSON.stringify(when.filter((_, one) => one !== place));
    lines.set(key, [...(lines.get(key) ?? []), index]);
  });
  const start = (index: number) => Number(given.cells[index]!.when[place]!.from ?? 0);
  const all = [...lines.values()].map((cells) => [...cells].sort((a, b) => start(a) - start(b)));
  if (all.length === 0) return undefined;
  const said = all.map((cells) => clearLine(given, place, cells, textOf) ?? saidOf(given, place, cells, textOf));
  if (said.every((one) => one === "full")) return { given, bands: { used: "full" } };
  const clear = said.flatMap((one) => (one === undefined || one === "full" ? [] : [one]));
  if (clear.length < all.length) {
    // A band with no price above the first one gives no other answer.
    const isPriced = ({ result, value }: GivenCell) => result === "number" && Number(value) !== 0;
    return all.some((cells) => cells.slice(1).some((index) => given.cells[index]!.result !== "refer") && cells.some((index) => isPriced(given.cells[index]!))) ? { given, bands: { used: null } } : undefined;
  }
  const cells = given.cells.map((cell) => ({ ...cell, when: [...cell.when] }));
  const added: GivenCell[] = [];
  for (const { cells: own, ends } of clear) {
    own.forEach((index, at) => {
      const cell = cells[index]!;
      cell.when[place] = { answers: null, from: at === 0 ? null : String(step(ends[at - 1]! + 0.01)), to: ends[at] === undefined ? null : String(ends[at]) };
      if (cell.result === "no-change" && textOf(cell).some(saysNoCharge)) Object.assign(cell, { result: "number", value: "0" });
    });
    const top = cells[own.at(-1)!]!;
    const end = ends[own.length - 1];
    // The text gives no slice above the last end, or the model left it out.
    if (end !== undefined) {
      const quote = (textOf(top)[0] ?? "").replace(/^\s*[-*•]\s+/, "").replace(/\.$/, "");
      const when = top.when.map((match, at) => (at === place ? { answers: null, from: String(step(end + 0.01)), to: null } : match));
      const reason = `The rates are for slices of the sum, and no slice starts above ${pounds(end)}. The specification says: "${quote}". Type the rate above it, or Refer.`;
      added.push({ ...top, label: `Above ${pounds(end)}`, when, result: "not-decided", value: null, isDiscount: false, alsoRefers: false, reason });
    }
  }
  return { given: { ...given, cells: [...cells, ...added] }, bands: { used: "slices", ends: [...new Set(clear.flatMap(({ ends }) => ends))], sizes: [...new Set(clear.flatMap(({ sizes }) => sizes))] } };
}

// The price of one sum with each answer, for the first cells that show a difference.
function exampleOf({ basis, cells, factors }: RatingItem, sum: string): string {
  const place = factors.findIndex(({ question }) => question === sum);
  const first = cells.find((cell) => cell.state === "built" && cell.when[place]?.kind === "range" && Number((cell.when[place] as { from?: string }).from ?? 0) === 0);
  const match = first?.when[place];
  if (first?.state !== "built" || match?.kind !== "range" || match.to === undefined) return "";
  const end = Number(match.to);
  const other = (cell: RatingItem["cells"][number]) => JSON.stringify(cell.when.filter((_, index) => index !== place));
  const next = cells.find((cell) => cell.state === "built" && other(cell) === other(first) && cell.when[place]?.kind === "range" && [0, 0.01, 1].includes(step(Number((cell.when[place] as { from?: string }).from ?? NaN) - end)));
  const band = next?.when[place];
  if (next?.state !== "built" || band?.kind !== "range") return "";
  const value = Math.min(end * 1.5, Number(band.to ?? Infinity));
  const unit = basis === "per-1000" ? 1000 : 100;
  return ` For a sum of ${pounds(value)}, the full sum gives ${pounds((value * Number(next.value)) / unit, 2)}, and the parts give ${pounds((end * Number(first.value) + (value - end) * Number(next.value)) / unit, 2)}.`;
}

export const bandsAsk = (item: RatingItem, sum: string | undefined, quote: string): { reason: string; does: string; blocks: true; bands: true } | undefined =>
  // With no rate in a band, there is nothing to decide.
  item.bands === undefined || item.bands.used !== null || sum === undefined || !item.cells.some(({ state }) => state === "built") ? undefined : { reason: `The specification says: "${quote}". Is the rate of a band for the full sum, or only for the part in the band?${exampleOf(item, sum)}`, does: "Use the full sum", blocks: true, bands: true };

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
