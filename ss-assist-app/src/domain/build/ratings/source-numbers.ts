// The numbers of a source text, for the check that a rating item invents none (slice 12 Task 15).

const NUMBER = /[0-9][0-9,]*(?:\.[0-9]+)?/g;
// A specification writes a small count as a word: "Two claims", "No claims".
const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

export const PLAIN_NUMBER = /^[0-9]+(\.[0-9]+)?$/;

export function numbersIn(text: string): Set<number> {
  const found = new Set([...text.matchAll(NUMBER)].map(([digits]) => Number(digits.replaceAll(",", ""))));
  for (const word of text.toLowerCase().match(/[a-z]+/g) ?? []) if (WORDS.includes(word)) found.add(WORDS.indexOf(word));
  return found;
}
