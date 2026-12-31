import { numbersIn } from "./source-numbers";

// What the words beside a number of the specification say: a discount or a loading, and a referral (slice 12 Task 19). The model gives
// both as a yes or a no, and a wrong one gives a wrong price that both calculations agree on. So code reads the words too.

const DOWN = /\b(?:discount\w*|reduc\w+|rebate\w*|cheaper|deduct\w*|minus|off)\b|(?<!\bor )\b(?:less|lower)\b(?! than)/i;
const UP = /\b(?:load(?:ing|ings|ed)?|increas\w+|surcharge\w*|uplift\w*|extra|plus)\b|(?<!\bor )\b(?:more|higher)\b(?! than)/i;
// "add 20%" is a loading. "add 10% off" and "add 5% discount" are discounts, because the word comes directly after the number. "Add 20% to
// the discounted premium" has the two directions, so code cannot decide it.
const ADD = /\badd(?:s|ed|ing)?\s+(?:[£$€]\s*)?(?=\d)/i;
const ADD_DOWN = /\badd(?:s|ed|ing)?\s+[£$€]?\s*\d[\d,.]*\s*(?:%|per ?cent)?\s+(?:discount|off)\b/i;
// Here the word for a discount is not about the number.
const OTHER_DOWN = /\bdiscounted\s+(?:premium|price|rate)|\b(?:no|without|after|before)\s+(?:an?\s+|any\s+|the\s+|all\s+)?discounts?\b/i;
const REFERS = /(?<!\b(?:no|not|without|non)[ -])\brefer(?:s|red|ral|rals)?\b/i;
const LOOKS = /\b(?:refer|underwriter|approv|look|review|agree|discuss|contact|check)/i;
const AMOUNT = /[£€$%]|\b(?:GBP|EUR|USD|per ?cent)\b/i;

const CLAUSE = /[|\n;]|[.,:](?!\d)/;
// A cell of a table, or a sentence.
const PART = /[|\n;]|\.(?!\d)/;
const partsWith = (text: string, value: number, end: RegExp) => text.split(end).filter((part) => numbersIn(part).has(value)).join("\n");

export type Direction = "discount" | "loading";
type Found = Direction | "unclear" | undefined;
function directionIn(text: string): Found {
  if (!DOWN.test(text)) return UP.test(text) || ADD.test(text) ? "loading" : undefined;
  return UP.test(text) || OTHER_DOWN.test(text) || (ADD.test(text) && !ADD_DOWN.test(text)) ? "unclear" : "discount";
}
// Each part gives its own direction. The number can be in "one adds 10%" and in "six gives 10% off", and then it has two.
function directionsIn(parts: string): Found {
  const found = [...new Set(parts.split("\n").flatMap((part) => directionIn(part) ?? []))];
  return found.length > 1 ? "unclear" : found[0];
}

// The nearest words decide: the clause of the number, its sentence, its row, and then the header and the title. Undefined: they give no
// direction. "unclear": the nearest words give two, so no word that is further away can decide.
export function directionOf(value: number, text: string, around: readonly string[]): Found {
  for (const words of [partsWith(text, value, CLAUSE), partsWith(text, value, PART), text, ...around]) {
    const found = directionsIn(words);
    if (found !== undefined) return found;
  }
  return undefined;
}

export const isCommission = (text: string) => /\bcommission\b/i.test(text) && !DOWN.test(text) && !UP.test(text);
export const refersBeside = (value: number, text: string) => REFERS.test(partsWith(text, value, PART));
export const canRefer = (text: string) => LOOKS.test(text);

// The cells of a row of a table. A sentence has none.
export const rowCells = (text: string): string[] => (text.includes("|") ? text.split("|").map((cell) => cell.trim()).filter((cell) => cell !== "") : []);
// True when a cell of the row gives an amount and refers. The first cell is the name of the row, so it does not count.
export const hasAmountThatRefers = (text: string) => rowCells(text).slice(1).some((cell) => AMOUNT.test(cell) && /\d/.test(cell) && REFERS.test(cell));

// The words of a text, in lower case. "Grade II*" is not "Grade II".
export const wordsOf = (text: string): string[] => text.toLowerCase().match(/[a-z0-9]+\*?/g) ?? [];
export const hasWords = (text: readonly string[], words: readonly string[]) => words.length > 0 && text.some((_, start) => words.every((word, index) => text[start + index] === word));

// The words of the text for some of the covers, such as "theft-exposed covers". Undefined for "all covers", and when the text has none.
export function coverPhrase(text: string): string | undefined {
  const found = /\b(?:on|for|to|of)\s+(?:the\s+)?((?:[\w-]+\s+){1,3}covers?)\b/i.exec(text)?.[1];
  return found === undefined || /\b(?:all|each|every|any|both|these|other)\b/i.test(found) ? undefined : found;
}
