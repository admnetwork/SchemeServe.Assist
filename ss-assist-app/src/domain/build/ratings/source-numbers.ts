// The numbers of a source text, for the check that a rating item invents none (slice 12 Task 15).

const NUMBER = /[0-9][0-9,]*(?:\.[0-9]+)?/g;
// A specification writes a small count as a word: "Two claims", "No claims".
const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

export const PLAIN_NUMBER = /^[0-9]+(\.[0-9]+)?$/;

// Each number of the text with its place.
function placesIn(text: string): { value: number; start: number; end: number }[] {
  const at = (match: RegExpMatchArray, value: number) => ({ value, start: match.index ?? 0, end: (match.index ?? 0) + match[0].length });
  return [
    ...[...text.matchAll(NUMBER)].map((match) => at(match, Number(match[0].replaceAll(",", "")))),
    ...[...text.matchAll(/[a-z]+/gi)].flatMap((match) => (WORDS.includes(match[0].toLowerCase()) ? [at(match, WORDS.indexOf(match[0].toLowerCase()))] : [])),
  ];
}

export const numbersIn = (text: string): Set<number> => new Set(placesIn(text).map(({ value }) => value));

// The text before and after each place that gives the number.
export const numberPlaces = (text: string, value: number): { before: string; after: string }[] =>
  placesIn(text).filter((place) => place.value === value).map(({ start, end }) => ({ before: text.slice(Math.max(0, start - 40), start), after: text.slice(end, end + 12) }));
