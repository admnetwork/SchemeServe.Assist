import { isNumberControl } from "../../ingest/check-mapping";
import { parseControlType } from "../../question-set/control-types";
import type { QuestionSet } from "../../question-set/types";
import { controlsOf, findControl, plainNumbers } from "../spec-conditions";
import { withPound, type ResultTest, type RuleResultCondition } from "./result";

// The numbers in the words of a rule (slice 18). Code compares them with the numbers of the conditions. It cannot know which number a
// condition needs, so each difference is a question for the person and never a fault.

// text is the number as the specification writes it. values has each number that the text can mean: "5m" is 5 metres or 5 million, and "£5m" is 5 million.
// isPlain is false when a sign, a letter, a word such as "million", or a second group of digits touches the digits.
export type Amount = { text: string; values: number[]; isPlain: boolean };

const SCALES: Readonly<Record<string, number>> = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, bn: 1e9, billion: 1e9 };
// A code such as "R8" or "R-8" is no number. In "31-90", the "-" is no sign.
const AMOUNT = /(?<![\p{L}\d.,/]|\p{L}[-−])([-−])?(£\s?|GBP\s*)?(\d+(?:[.,]\d+)*)((?:[ \u00a0]\d{3}(?![\d.,]*\d))*)(\s?%|\s*(?:thousand|million|billion|bn)\b|\p{L}[\p{L}\d]*|\/\d+)?/giu;
const PLAIN = /^(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/;

// The numbers in digits, without an identifier such as "0010" and the cell with the authority level.
export function amountsIn(quote: string, authorityLevel: number | null): Amount[] {
  const text = quote.split("|").filter((cell) => cell.trim() !== String(authorityLevel)).join("|");
  return [...text.matchAll(AMOUNT)].flatMap(([all, sign, pound, digits, groups, after]): Amount[] => {
    if (/^0\d/.test(digits!)) return [];
    const isNumber = PLAIN.test(digits!);
    const numbers = isNumber ? [Number(digits!.replaceAll(",", ""))] : digits!.split(/[.,]/).map(Number);
    const parts = groups === "" ? [] : groups!.trim().split(/\s/);
    const joined = parts.length > 0 && /^\d{1,3}$/.test(digits!) ? [Number(digits! + parts.join(""))] : [];
    const word = after?.trim().toLowerCase() ?? "";
    const scale = SCALES[word];
    const each = [...numbers, ...parts.map(Number), ...joined, ...(word.startsWith("/") ? [Number(word.slice(1))] : [])];
    const scaled = scale === undefined ? each : [...(word === "m" && pound === undefined ? each : []), ...(joined.length > 0 ? joined : numbers).map((one) => Math.round(one * scale * 1e6) / 1e6)];
    return [{ text: all.trim(), values: sign === undefined ? scaled : scaled.map((one) => -one), isPlain: isNumber && sign === undefined && parts.length === 0 && (word === "" || word === "%") }];
  });
}

const UNITS = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");

// The numbers in words, such as "twenty-five" and "two hundred". "nil" is 0.
function wordsIn(quote: string): number[] {
  const found: number[] = [];
  let [total, part, isOpen, canAdd] = [0, 0, false, true];
  const end = () => {
    if (isOpen) found.push(total + part);
    [total, part, isOpen, canAdd] = [0, 0, false, true];
  };
  for (const word of quote.toLowerCase().match(/[a-z]+|[^a-z\s-]/g) ?? []) {
    const [unit, ten] = [word === "nil" ? 0 : UNITS.indexOf(word), TENS.indexOf(word)];
    if (unit >= 0 || ten >= 0) {
      // "two three" is two numbers, and "twenty three" is one.
      if (isOpen && (!canAdd || (part % 100 > 0 && (ten >= 0 || unit > 9)))) end();
      part += ten >= 0 ? (ten + 2) * 10 : unit;
      [isOpen, canAdd] = [true, ten >= 0];
    } else if (isOpen && word === "hundred") [part, canAdd] = [(part || 1) * 100, true];
    else if (isOpen && (word === "thousand" || word === "million")) [total, part, canAdd] = [total + (part || 1) * SCALES[word]!, 0, true];
    else if (!(isOpen && word === "and" && part % 100 === 0)) end();
  }
  end();
  return found;
}

// The number of a condition that the words of the rule do not have. inText has the numbers that they have.
export type DoubtfulNumber = { question: string; test: ResultTest; number: string; inText: string[] };

// For whole numbers, "over 50" is "at least 51". This is the number of the text for each test, from the number of the condition.
const STEP: Partial<Record<ResultTest, number>> = { "at-least": -1, "less-than": -1, "more-than": 1, "at-most": 1 };
// "Any claim in the last 5 years" gives no number for the condition "more than 0".
const IS_ANY: Partial<Record<ResultTest, number>> = { "more-than": 0, "at-most": 0, "at-least": 1, "less-than": 1 };
const NOTHING = /\b(zero|nil|no|none|not|without|blank|empty|missing)\b/i;

// With no digits in the words, code has nothing to compare.
export function doubtfulNumbers({ quote, authorityLevel, anyOf }: { quote: string; authorityLevel: number | null; anyOf: readonly (readonly RuleResultCondition[])[] }, set: QuestionSet): DoubtfulNumber[] {
  const amounts = amountsIn(quote, authorityLevel);
  if (amounts.length === 0) return [];
  const controls = controlsOf(set);
  const known = new Set([...amounts.flatMap(({ values }) => values), ...wordsIn(quote)]);
  const found = anyOf.flat().flatMap(({ question, measure, test, answers }) => {
    const type = findControl(controls, question)?.field.controlType ?? null;
    if (measure === "answer" && !isNumberControl(type)) return [];
    const step = measure === "row-count" || parseControlType(type) === "Number" ? STEP[test] : undefined;
    const isKnown = (number: number) => known.has(number) || (step !== undefined && known.has(number + step)) || number === IS_ANY[test] || (number === 0 && NOTHING.test(quote));
    return (plainNumbers(answers.map(withPound)) ?? []).filter((number) => !isKnown(Number(number))).map((number) => ({ question, test, number, inText: [...new Set(amounts.map(({ text }) => text))] }));
  });
  return [...new Map(found.map((one) => [JSON.stringify(one), one])).values()];
}
