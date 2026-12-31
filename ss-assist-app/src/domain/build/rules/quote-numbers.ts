import { isNumberControl } from "../../ingest/check-mapping";
import { parseControlType } from "../../question-set/control-types";
import type { QuestionSet } from "../../question-set/types";
import { controlsOf, findControl, plainNumbers } from "../spec-conditions";
import { isDateMeasure, withPound, type ResultTest, type RuleResultCondition } from "./result";

// The numbers in the words of a rule (slice 18). Code compares them with the numbers of the conditions. It cannot know which number a
// condition needs, so each difference is a question for the person and never a fault.

// text is the number as the specification writes it, and start is its place. values has each number that the text can mean: "5m" is 5 metres
// or 5 million, and "£5m" is 5 million. metres has the ones that an amount of money cannot mean.
// isPlain is false when a sign, a letter, a word such as "million", or a second group of digits touches the digits.
type Found = { text: string; start: number; values: number[]; metres: number[] };
export type Amount = Found & { isPlain: boolean };

const SCALES: Readonly<Record<string, number>> = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, bn: 1e9, billion: 1e9 };
// A code such as "R8" or "R-8" is no number. In "31-90", the "-" is no sign.
const AMOUNT = /(?<![\p{L}\d.,/]|\p{L}[-−])([-−])?(£\s?|GBP\s*)?(\d+(?:[.,]\d+)*)((?:[ \u00a0]\d{3}(?![\d.,]*\d))*)(\s?%|\s*(?:thousand|million|billion|bn|m)\b|\p{L}[\p{L}\d]*|\/\d+)?/giu;
const PLAIN = /^(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/;

const withoutLevel = (quote: string, authorityLevel: number | null) => quote.split("|").filter((cell) => cell.trim() !== String(authorityLevel)).join("|");

// The numbers in digits, without an identifier such as "0010" and the cell with the authority level.
export function amountsIn(quote: string, authorityLevel: number | null): Amount[] {
  return [...withoutLevel(quote, authorityLevel).matchAll(AMOUNT)].flatMap(({ 0: all, 1: sign, 2: pound, 3: digits, 4: groups, 5: after, index }): Amount[] => {
    if (/^0\d/.test(digits!)) return [];
    const isNumber = PLAIN.test(digits!);
    const numbers = isNumber ? [Number(digits!.replaceAll(",", ""))] : digits!.split(/[.,]/).map(Number);
    const parts = groups === "" ? [] : groups!.trim().split(/\s/);
    const joined = parts.length > 0 && /^\d{1,3}$/.test(digits!) ? [Number(digits! + parts.join(""))] : [];
    const word = after?.trim().toLowerCase() ?? "";
    const scale = SCALES[word];
    // "10 000" is one number, and not also 10 and 0.
    const each = [...(joined.length > 0 ? joined : [...numbers, ...parts.map(Number)]), ...(word.startsWith("/") ? [Number(word.slice(1))] : [])];
    const metres = word === "m" && pound === undefined ? each : [];
    const scaled = scale === undefined ? each : [...metres, ...(joined.length > 0 ? joined : numbers).map((one) => Math.round(one * scale * 1e6) / 1e6)];
    const signed = (values: number[]) => (sign === undefined ? values : values.map((one) => -one));
    return [{ text: all.trim(), start: index, values: signed(scaled), metres: signed(metres), isPlain: isNumber && sign === undefined && parts.length === 0 && (word === "" || word === "%") }];
  });
}

const UNITS = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");

const OTHERS: Readonly<Record<string, number>> = { nil: 0, once: 1, twice: 2 };
const MULTIPLES: Readonly<Record<string, number>> = { dozen: 12, hundred: 100, thousand: 1e3, million: 1e6 };

// The numbers in words, such as "twenty-five", "two hundred", and "a dozen". "nil" is 0.
function wordsIn(text: string): Found[] {
  const found: Found[] = [];
  let [total, part, isOpen, canAdd, start, last] = [0, 0, false, true, 0, 0];
  const end = () => {
    if (isOpen) found.push({ text: text.slice(start, last), start, values: [total + part], metres: [] });
    [total, part, isOpen, canAdd] = [0, 0, false, true];
  };
  const words = [...text.toLowerCase().matchAll(/[a-z]+|[^a-z\s-]/g)];
  words.forEach(({ 0: word, index }, at) => {
    const multiple = MULTIPLES[word];
    const unit = word === "a" && MULTIPLES[words[at + 1]?.[0] ?? ""] !== undefined ? 1 : (OTHERS[word] ?? UNITS.indexOf(word));
    const ten = TENS.indexOf(word);
    if (unit >= 0 || ten >= 0) {
      // "two three" is two numbers, and "twenty three" is one.
      if (isOpen && (!canAdd || (part % 100 > 0 && (ten >= 0 || unit > 9)))) end();
      if (!isOpen) start = index;
      part += ten >= 0 ? (ten + 2) * 10 : unit;
      [isOpen, canAdd] = [true, ten >= 0];
    } else if (isOpen && multiple !== undefined) {
      [total, part] = multiple < 1e3 ? [total, (part || 1) * multiple] : [total + (part || 1) * multiple, 0];
      canAdd = true;
    } else {
      if (!(isOpen && word === "and" && part % 100 === 0)) end();
      return;
    }
    last = index + word.length;
  });
  end();
  return found;
}

// Each number of the text, in digits or in words, in order.
export const numbersIn = (text: string): Pick<Found, "text" | "start" | "values">[] => [...amountsIn(text, null), ...wordsIn(text)].sort((a, b) => a.start - b.start);

// The words beside a number that say on which side of it the limit is. "No more than 20" and "over 20" have the same limit, after 20.
const AFTER_BEFORE = /\b(?:(?:more|greater|higher|larger|longer|older) than|over|above|exceed(?:s|ed|ing)?|at most|up to|maximum(?: of)?)\s*$/i;
const BEFORE_BEFORE = /\b(?:(?:less|fewer|lower|smaller|shorter|younger) than|under|below|at least|minimum(?: of)?)\s*$/i;
const NEXT = String.raw`\b(?!\s+than\b|\s*[£\d])`;
const AFTER_NEXT = new RegExp(String.raw`^\s*(?:or|and) (?:less|fewer|under|below|lower|younger)${NEXT}`, "i");
const BEFORE_NEXT = new RegExp(String.raw`^\s*(?:\+|(?:or|and) (?:more|over|above|greater|older)${NEXT})`, "i");

// The limit that the words give: the words, and if the number itself is before the limit. null when the words do not say it.
function edgeOf(text: string, { text: words, start }: Found): { text: string; isAfter: boolean } | null {
  const [before, next] = [text.slice(0, start), text.slice(start + words.length)];
  for (const [pattern, isAfter] of [[AFTER_BEFORE, true], [BEFORE_BEFORE, false]] as const) {
    const found = pattern.exec(before);
    if (found !== null) return { text: text.slice(found.index, start + words.length), isAfter };
  }
  for (const [pattern, isAfter] of [[AFTER_NEXT, true], [BEFORE_NEXT, false]] as const) {
    const found = pattern.exec(next);
    if (found !== null) return { text: words + found[0], isAfter };
  }
  return null;
}

// The words that refer or decline a side of a number, such as "Decline over 20". With the other words, the text can give the side to accept.
const ACTS = /\b(?:refer|declin)/i;
const CAN_ACCEPT = /\b(?:accept\w*|must|need\w*|requir\w*|no|not|never|none|unless|except|only|otherwise|without|within|if less|can|may|allow\w*|permit\w*)\b|n['’]t\b/i;
const ABOVE = /^(?:(?:more|greater|higher|larger|longer|older) than|over|above|exceed)/i;
const BELOW = /^(?:(?:less|fewer|lower|smaller|shorter|younger) than|under|below)/i;
const isAboveOf = (words: string) => (ABOVE.test(words) ? true : BELOW.test(words) ? false : null);

// The number of a condition that the words of the rule do not have. inText has the numbers that they have. edge has the words of the text
// when only the limit is wrong by one, such as "at least 20" for "over 20". isOtherSide: true when the condition is on the other side of the
// number, such as "at most 20" for "Decline over 20". edge then has the words too.
export type DoubtfulNumber = { question: string; test: ResultTest; number: string; inText: string[]; edge: string | null; isOtherSide?: true };

// For whole numbers, "over 50" is "at least 51". This is the number of the text for each test, from the number of the condition.
const STEP: Partial<Record<ResultTest, number>> = { "at-least": -1, "less-than": -1, "more-than": 1, "at-most": 1 };
// "Any claim in the last 5 years" gives no number for the condition "more than 0".
const IS_ANY: Partial<Record<ResultTest, number>> = { "more-than": 0, "at-most": 0, "at-least": 1, "less-than": 1 };
const NOTHING = /\b(zero|nil|no|none|not|without|blank|empty|missing)\b/i;

// With no number in the words, code has nothing to compare.
export function doubtfulNumbers({ quote, authorityLevel, anyOf }: { quote: string; authorityLevel: number | null; anyOf: readonly (readonly RuleResultCondition[])[] }, set: QuestionSet): DoubtfulNumber[] {
  const text = withoutLevel(quote, authorityLevel);
  const amounts: Found[] = [...amountsIn(quote, authorityLevel), ...wordsIn(text)].sort((a, b) => a.start - b.start);
  if (amounts.length === 0) return [];
  const inText = [...new Set(amounts.map((one) => one.text))];
  const controls = controlsOf(set);
  const found = anyOf.flat().flatMap(({ question, measure, test, answers }) => {
    const type = parseControlType(findControl(controls, question)?.field.controlType ?? null);
    if (measure === "answer" && !isNumberControl(type)) return [];
    const step = measure === "row-count" || measure === "age" || type === "Number" ? STEP[test] : undefined;
    const isMoney = measure === "answer" && type === "Money";
    return (plainNumbers(answers.map(withPound)) ?? []).flatMap((answer) => {
      const number = Number(answer);
      if (number === IS_ANY[test] || (number === 0 && NOTHING.test(quote))) return [];
      // "1 year" is 12 months.
      const others = measure === "months-since" ? [number / 12] : measure === "years-since" ? [number * 12] : [];
      const own = amounts.filter(({ values, metres }) => values.some((one) => (one === number || others.includes(one) || (step !== undefined && one === number + step)) && !(isMoney && metres.includes(one))));
      const edges = step === undefined ? [] : own.map((one) => ({ values: one.values, edge: edgeOf(text, one) }));
      const sides = ACTS.test(text) && !CAN_ACCEPT.test(text) && test in STEP ? own.flatMap((one) => edgeOf(text, one)?.text ?? "") : [];
      if (sides.length > 0 && sides.every((words) => isAboveOf(words) === (test === "at-most" || test === "less-than"))) return [{ question, test, number: answer, inText, edge: sides[0]!, isOtherSide: true }];
      // The limit of the condition is half a step after or before its number.
      const limit = number + (test === "more-than" || test === "at-most" ? 0.5 : -0.5);
      const isGood = own.length > 0 && (edges.length === 0 || edges.some(({ values, edge }) => edge === null || values.some((one) => one + (edge.isAfter ? 0.5 : -0.5) === limit)));
      return isGood ? [] : [{ question, test, number: answer, inText, edge: edges[0]?.edge?.text ?? null }];
    });
  });
  return [...new Map(found.map((one) => [JSON.stringify(one), one])).values()];
}
