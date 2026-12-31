import type { OpenWords } from "./items";
import type { GivenCell, GivenItem } from "./reply";
import { columnHeader } from "./price-places";
import { sentencesOf } from "./left-over";
import { numberPlaces } from "./source-numbers";

// "Multiply the premium by 1.15" is a loading of 15%, and "x 0.80" is a discount of 20% (slice 12 Part B Task 24). The model gives the number
// of the text, and a loading of SchemeServe is a percentage. So code calculates the percentage. It does this only when the text says "multiply",
// "times", or "x" about each number of the item. The other texts keep the number, and the checks of the units then find it.

const DIRECT = /(?:(?<![a-z])[x×*]|\btimes|\bmultipl(?:y|ied|ies)\b[^.;\d]*\bby|\bfactor of)\s*$/i;
// "Multiply by 1.15 for two rings, and by 1.40 for three": the second number has only "by". Another verb between the two takes it away.
const LATER = /\bmultipl(?:y|ied|ies)\b(?![\s\S]*\b(?:add|increas|reduc|load|discount|deduct|divid|plus|minus|less|more)\w*)[\s\S]*\bby\s*$/i;
const HEADER = /\b(?:factor|multiplier|multiply by)\b/i;
// "Loading factor: 50%" is a loading of 50%, and not a half of the premium.
const LOADING_HEADER = /\b(?:loadings?|discounts?|increases?|reductions?)\b/i;
const PERCENT = /^\s*(?:%|per ?cent\b)/i;
const OTHER_UNIT = /^\s*(?:per\b(?! ?cent)|for each\b|for every\b)/i;
const AMOUNT = /(?:[£€$]|\b(?:GBP|EUR|USD))\s*$/i;

// The unit of a factor: "times" for 1.15, and "percent" for 115%. Undefined: it is no factor.
function factorUnit(value: number, text: string, header: readonly string[]): "times" | "percent" | undefined {
  const isPlain = ({ before, after }: { before: string; after: string }) => !OTHER_UNIT.test(after) && !AMOUNT.test(before);
  const title = columnHeader(text, header, value) ?? "";
  const inColumn = HEADER.test(title);
  const own = (text.includes("|") ? [text] : sentencesOf(text)).flatMap((sentence) => numberPlaces(sentence, value).map((place) => ({ ...place, sentence })));
  const isAll = own.length > 0 && own.every(({ sentence, ...place }) => {
    if (!isPlain(place)) return false;
    if (inColumn || DIRECT.test(place.before)) return true;
    return LATER.test(sentence.slice(0, sentence.indexOf(place.before) + place.before.length));
  });
  if (isAll && LOADING_HEADER.test(title) && own.some(({ after }) => PERCENT.test(after))) return undefined;
  return !isAll ? undefined : own.every(({ after }) => PERCENT.test(after)) ? "percent" : own.some(({ after }) => PERCENT.test(after)) ? undefined : "times";
}

function askFor(cells: readonly GivenCell[]): OpenWords {
  const [first] = cells;
  const value = first?.value ?? "";
  const names = new Intl.ListFormat("en-GB").format([...new Set(cells.map((cell) => `${cell.value}%`))]);
  const now = Math.round((100 + (first?.isDiscount ? -1 : 1) * Number(value)) * 10_000) / 10_000;
  return {
    reason: `The specification gives ${names} as a factor. The rating ${first?.isDiscount ? "takes off" : "adds"} ${value}%, so the premium becomes ${now}% of what it was. As a part of the full premium, it becomes ${value}%. Say if the rating is correct, or change the numbers.`,
    does: first?.isDiscount ? "Take the percentages off the premium" : "Add the percentages to the premium",
  };
}

type Source = { text: string; header: readonly string[] };

// The item with percentages, and the numbers that code calculated. ask: the number can be a loading and a factor, so code changed nothing. Undefined: the text does not say that each number is a factor.
export function asPercentages(given: GivenItem, sourceOf: (cell: GivenCell) => Source | undefined): { given: GivenItem; numbers: string[]; ask?: OpenWords } | undefined {
  if (given.basis !== "loading") return undefined;
  const isNumber = ({ result, value }: GivenCell) => result === "number" && value !== null;
  const priced = given.cells.filter(isNumber);
  const units = new Set(priced.map((cell) => { const source = sourceOf(cell); return source === undefined || Number(cell.value) <= 0 ? undefined : factorUnit(Number(cell.value), source.text, source.header); }));
  const [unit] = units;
  if (unit === undefined || units.size > 1) return undefined;
  // "Factor: 10%" can be a loading of 10%. With a number of 100% or more in the list, each one is a part of the full premium.
  if (unit === "percent" && !priced.some(({ value }) => Number(value) >= 100)) return { given, numbers: [], ask: askFor(priced) };
  const full = unit === "percent" ? 100 : 1;
  const cells = given.cells.map((cell): GivenCell => {
    if (!isNumber(cell)) return cell;
    const change = Math.round((Number(cell.value) / full - 1) * 1_000_000) / 10_000;
    return change === 0 && !cell.alsoRefers ? { ...cell, result: "no-change", value: null, isDiscount: false } : { ...cell, value: String(Math.abs(change)), isDiscount: change < 0 };
  });
  return { given: { ...given, cells }, numbers: cells.flatMap(({ value }) => value ?? []) };
}
