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
type Text = { row: string; header: readonly string[] };
// True when a price of a list has its own unit and another price has none. The other one can be a fixed amount, and no rate.
export function hasMixedUnits(prices: readonly (Text & { value: number })[]): boolean {
  const values = prices.map(({ value }) => value);
  const said = prices.flatMap(({ row, header, value }) => {
    const { lead, after } = priceWords(row, value, values);
    // Another form of the number, such as a rate that code changed to its normal unit.
    if (after.length === 0) return [];
    return [UNIT.test(lead) || UNIT.test(columnHeader(row, header, value) ?? "") || after.every((words) => UNIT.test(words))];
  });
  return said.includes(true) && said.includes(false);
}
