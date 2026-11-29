import { compositeSuffixes, parseControlType } from "../question-set/control-types";
import { foldWhiteSpace } from "./facts";

// The splits of a fact that code can prove. Spec: docs/specs/doing/slice-5-ingestion-and-quotes.md, "The evidence
// contract": code fills the conversion of a split that it can prove, so the model does not need to.
// The experiment's main failure was a split name or address with no conversion.

export type Split = {
  // The value of each part, by suffix, in the suffix order of the type.
  parts: Record<string, string>;
  // The conversion text that code fills.
  conversion: string;
};

// The email types copy one email into each part. Core reads the "Email" part (CRCS:1176-1181) and checks that the
// confirmation matches it (QA/DAL/ValidationData.cs:440-480).
const EMAIL_TYPES = new Set(["Client.Email"]);

function words(text: string): string[] {
  return foldWhiteSpace(text.replace(/,/g, " ")).split(" ").filter((word) => word !== "");
}

function sameWords(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((word, index) => word === b[index]);
}

function list(names: readonly string[]): string {
  if (names.length < 2) return names.join("");
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

function copyEmail(suffixes: readonly string[], fact: string, value: string | Readonly<Record<string, string>>): Split | null {
  const folded = foldWhiteSpace(fact);
  const values = typeof value === "string" ? suffixes.map(() => value) : suffixes.map((suffix) => value[suffix]);
  if (typeof value !== "string" && Object.keys(value).some((key) => !suffixes.includes(key))) return null;
  if (!values.every((part) => part !== undefined && foldWhiteSpace(part) === folded)) return null;
  return {
    parts: Object.fromEntries(suffixes.map((suffix) => [suffix, folded])),
    conversion: `Code copied the value into ${list(suffixes)}.`,
  };
}

// The split of a fact into the parts of a composite type, when code can prove it. The proof: the parts, in the
// suffix order of the type, give the words of the fact in the same order, with no word changed, added, or left out.
// A comma of the fact is not a word. An email type copies the fact into each part. Null when code cannot prove it.
export function provenSplit(controlType: string | null, fact: string, value: string | Readonly<Record<string, string>>): Split | null {
  const type = parseControlType(controlType);
  const suffixes = compositeSuffixes(controlType);
  if (type === null || suffixes.length === 0) return null;
  if (EMAIL_TYPES.has(type)) return copyEmail(suffixes, fact, value);
  if (typeof value === "string") return null;
  const keys = Object.keys(value);
  if (keys.some((key) => !suffixes.includes(key))) return null;
  const used = suffixes.filter((suffix) => value[suffix] !== undefined && foldWhiteSpace(value[suffix]) !== "");
  if (used.length === 0) return null;
  const joined = used.flatMap((suffix) => words(value[suffix]));
  if (!sameWords(joined, words(fact))) return null;
  return {
    parts: Object.fromEntries(used.map((suffix) => [suffix, foldWhiteSpace(value[suffix])])),
    conversion: `Code split the value into ${list(used)}.`,
  };
}

// The part of a fact that one disposition of a split takes (Nic, 2026-11-27, T9e). A split gives one fact to two or
// more questions, such as the claim-free years of the buildings and of the contents in one cell. The conversion of each
// disposition names its part in guillemets: Part «3» of the fact. A raw double quote ends a JSON string, so the prompt
// asks for guillemets (task 9g). Code also reads a part in double quotes from an earlier reply. The part is the first
// text in guillemets or in double quotes.
const NAMED_PART = /«([^»]+)»|["“]([^"”]+)["”]/u;

const WORD_CHAR = /[\p{L}\p{N}]/u;

// True when the part is in the text as whole tokens: a letter or a digit at an end of the part has no letter or digit
// next to it in the text. So "3" is not a part of "13 & 9+".
function hasTokens(text: string, part: string): boolean {
  for (let at = text.indexOf(part); at !== -1; at = text.indexOf(part, at + 1)) {
    const before = at === 0 ? "" : text[at - 1]!;
    const after = text[at + part.length] ?? "";
    const startClear = !WORD_CHAR.test(part[0]!) || !WORD_CHAR.test(before);
    const endClear = !WORD_CHAR.test(part[part.length - 1]!) || !WORD_CHAR.test(after);
    if (startClear && endClear) return true;
  }
  return false;
}

// The part that the conversion names, with white space folded, when it is in the fact value as whole tokens, with
// white space folded. Null when the conversion names no part, or the part is not in the fact value. Then code cannot
// check the split.
export function splitPart(conversion: string | undefined, fact: string): string | null {
  if (conversion === undefined) return null;
  const match = NAMED_PART.exec(conversion);
  if (match === null) return null;
  const part = foldWhiteSpace(match[1] ?? match[2]!);
  return part !== "" && hasTokens(foldWhiteSpace(fact), part) ? part : null;
}

// The currency signs that a sum can have. Code removes them with the thousands commas before it compares two numbers.
const CURRENCY = /[£$€]/gu;
const NUMBER = /^-?\d+(?:\.\d+)?$/;

// The text with white space folded, case ignored, and one trailing % removed.
function plainPart(text: string): string {
  return foldWhiteSpace(text).toUpperCase().replace(/\s*%$/u, "");
}

// The number that the text gives with no currency sign and no thousands commas, or null when it gives none.
function numberOf(text: string): number | null {
  const plain = plainPart(text).replace(CURRENCY, "").replace(/,(?=\d{3}(?:\D|$))/gu, "").replace(/\s/gu, "");
  return NUMBER.test(plain) ? Number(plain) : null;
}

// True when the value of a part of a split is its named part, after the folds that code can prove: white space folded,
// case ignored, one trailing % removed, and for a number, the currency signs and the thousands commas removed.
export function isSplitValue(value: string, part: string): boolean {
  if (plainPart(value) === plainPart(part)) return true;
  const a = numberOf(value);
  const b = numberOf(part);
  return a !== null && b !== null && a === b;
}

// An amount in a text: digits with optional thousands commas and decimals, and an optional currency sign.
const AMOUNT = /[£$€]?\d{1,3}(?:,\d{3})+(?:\.\d+)?|[£$€]?\d+(?:\.\d+)?/gu;
const OF_WHICH = /\bof which\b/giu;

// The subtraction of an "of which" part (Task 9k, rule 21 of the map-submission prompt). whole and part are the amounts
// as the fact writes them. value is the result of code, in plain digits.
export type SubLimit = { whole: string; part: string; value: string; conversion: string };

// The subtraction that gives the value, from the amounts of the texts of one fact: an amount before "of which" less an
// amount after it, in one text, where one of the part values is that second amount. Null when no pair gives the value.
// The value comes from the amounts of the fact, never from the model's value.
export function subLimitOf(texts: readonly string[], value: string, partValues: readonly string[]): SubLimit | null {
  const wanted = numberOf(value);
  if (wanted === null) return null;
  const parts = partValues.map(numberOf);
  for (const text of texts) {
    const amounts = [...text.matchAll(AMOUNT)].map((match) => ({ text: match[0], start: match.index, end: match.index + match[0].length }));
    for (const marker of text.matchAll(OF_WHICH)) {
      const wholes = amounts.filter((amount) => amount.end <= marker.index);
      const after = amounts.filter((amount) => amount.start >= marker.index + marker[0].length);
      for (const whole of wholes) {
        for (const part of after) {
          const a = numberOf(whole.text);
          const b = numberOf(part.text);
          if (a === null || b === null || b <= 0 || b >= a) continue;
          const result = Math.round((a - b) * 100) / 100;
          if (Math.abs(result - wanted) >= 0.005 || !parts.some((given) => given !== null && given === b)) continue;
          const plain = String(result);
          return { whole: whole.text, part: part.text, value: plain, conversion: `Code took the part ${part.text} from the amount ${whole.text}: ${plain}.` };
        }
      }
    }
  }
  return null;
}
