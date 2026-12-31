import { numbersIn } from "./source-numbers";
import { rowCells } from "./source-words";

// The words of each price in a text that gives more than one price, for the first reading (slice 12 Part B Task 24). "£60 for the first
// £20,000, and £1.00 for each £1,000 above that" has one unit for the two numbers when code looks at the full text. So each number has its
// own words here: the text after it, up to the next price.

const NUMBER = /(?:£|\bGBP\s?)?[0-9][0-9,]*(?:\.[0-9]+)?/gi;
type Place = { value: number; start: number; end: number };
function placesOf(text: string, values: readonly number[]): Place[] {
  return [...text.matchAll(NUMBER)].flatMap((match) => {
    const value = Number(match[0].replace(/^(?:£|GBP\s?)/i, "").replaceAll(",", ""));
    return values.includes(value) ? [{ value, start: match.index, end: match.index + match[0].length }] : [];
  });
}

// The words after each place of the value. lead: the words before the first price of the text. Empty: the text does not have the number.
export function priceWords(text: string, value: number, values: readonly number[]): { lead: string; after: string[] } {
  const places = placesOf(text, values);
  return {
    lead: text.slice(0, places[0]?.start ?? 0),
    after: places.flatMap((place, index) => (place.value === value ? [text.slice(place.end, places[index + 1]?.start)] : [])),
  };
}

const columnsOf = (row: string) => row.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
// The header of the column that has the value. Undefined: the text is no row, or two columns have the value.
export function columnHeader(row: string, header: readonly string[], value: number): string | undefined {
  if (rowCells(row).length < 2) return undefined;
  const at = columnsOf(row).flatMap((cell, index) => (numbersIn(cell).has(value) ? [index] : []));
  return at.length === 1 ? header[at[0]!] : undefined;
}

// "for each £1,000", "per £100", and "0.5%".
const UNIT = /%|\bper ?cent\b|\bpercentage\b|‰|\b(?:each|every|per)\s+(?:additional\s+|extra\s+)?(?:£|GBP\s?)?\s?(?:1[, ]?000|100|thousand|hundred|mille)\b/i;
// "£3.00 for each £1,000 of the first £20,000, £2.00 for the next £30,000, and £1.00 for each £1,000 above that": the middle slice has the unit of
// the two others. It must have no other word, and it must be between the two rates. So "£60 for the next £30,000" is not a rate here.
const NEXT_ONLY = /^\s*(?:for|on|of)\s+the\s+next\s+(?:£|GBP\s?)?[0-9][0-9,]*(?:\.[0-9]+)?[\s,;]*(?:(?:and|then)\s*)*$/i;
const FIXED = /\b(?:fixed|flat)\b/i;
function isMiddleSlice(row: string, value: number, values: readonly number[]): boolean {
  const places = placesOf(row, values);
  const at = places.findIndex((place) => place.value === value);
  const [first, last] = [places[0], places.at(-1)];
  if (first === undefined || last === undefined || at < 1 || at > places.length - 2 || places.filter((place) => place.value === value).length > 1 || FIXED.test(row)) return false;
  const wordsOf = (index: number) => row.slice(places[index]!.end, places[index + 1]?.start);
  const unitOf = (index: number) => UNIT.exec(wordsOf(index))?.[0].toLowerCase().replace(/[£,\s]|gbp|additional|extra/g, "").replace(/^(?:every|per(?=\d))/, "each");
  const unit = unitOf(0);
  return unit !== undefined && unit === unitOf(places.length - 1) && NEXT_ONLY.test(wordsOf(at)) && value > Math.min(first.value, last.value) && value < Math.max(first.value, last.value);
}

type Text = { row: string; header: readonly string[] };
// True when a price of a list has its own unit and another price has none. The other one can be a fixed amount, and no rate.
export function hasMixedUnits(prices: readonly (Text & { value: number })[]): boolean {
  const values = prices.map(({ value }) => value);
  const said = prices.flatMap(({ row, header, value }) => {
    if (isMiddleSlice(row, value, values)) return [true];
    const { lead, after } = priceWords(row, value, values);
    // Another form of the number, such as a rate that code changed to its normal unit.
    if (after.length === 0) return [];
    return [UNIT.test(lead) || UNIT.test(columnHeader(row, header, value) ?? "") || after.every((words) => UNIT.test(words))];
  });
  return said.includes(true) && said.includes(false);
}
