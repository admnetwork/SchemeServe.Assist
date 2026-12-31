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
  return tokenAt(text, part, 0) !== -1;
}

// The first place of the part in the text as whole tokens, from the offset from, or -1.
function tokenAt(text: string, part: string, from: number): number {
  for (let at = text.indexOf(part, from); at !== -1; at = text.indexOf(part, at + 1)) {
    const before = at === 0 ? "" : text[at - 1]!;
    const after = text[at + part.length] ?? "";
    const startClear = !WORD_CHAR.test(part[0]!) || !WORD_CHAR.test(before);
    const endClear = !WORD_CHAR.test(part[part.length - 1]!) || !WORD_CHAR.test(after);
    if (startClear && endClear) return at;
  }
  return -1;
}

// True when each value is in the text as whole tokens, in the order of the list, with white space folded and case
// ignored (review of Task 9l). The parts of a composite value keep the word order of the fact, as provenSplit does.
export function areTokensInOrder(values: readonly string[], text: string): boolean {
  const folded = foldWhiteSpace(text).toUpperCase();
  let from = 0;
  for (const value of values) {
    const part = foldWhiteSpace(value).toUpperCase();
    if (part === "") return false;
    const at = tokenAt(folded, part, from);
    if (at === -1) return false;
    from = at + part.length;
  }
  return true;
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

// True when the conversion names a part in guillemets or in double quotes, as a split does (Task 9n, sub-task C).
export function namesPart(conversion: string | undefined): boolean {
  return conversion !== undefined && NAMED_PART.test(conversion);
}

// True when the value is in the text as whole tokens, with white space folded and case ignored (Task 9n, sub-task C).
export function isTokenOf(value: string, text: string): boolean {
  const part = foldWhiteSpace(value).toUpperCase();
  return part !== "" && hasTokens(foldWhiteSpace(text).toUpperCase(), part);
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

// A number in a text, with an optional currency sign. tokensOf checks the text around it (reviews of Task 9k).
const NUMBER_TOKEN = /(?<![\p{L}\p{N}])[£$€]?\d+(?:,\d+)*(?:\.\d+)?/gu;
// The marker of a part, across any white space.
const OF_WHICH = /\bof\s+which\b/giu;
// The text between the whole and the marker: only white space and at most one comma (third review R3). A line break
// is a separator there (second review R1), so the white space excludes it.
const WHOLE_GAP = /^[^\S\n]*,?[^\S\n]*$/u;
// A unit or a percent right after a number: k, m, bn, mn, a spelled-out unit, %, "per cent", or a letter or digit.
const UNIT_AFTER = /^(?:\s*%|\s*per\s*cent\b|\s*(?:thousand|million|billion|mn)\b|\s?(?:k|m|bn)\b|[\p{L}\p{N}_])/iu;
// A bare number that looks like a year.
const YEAR = /^(?:19|20)\d{2}$/u;
// A currency code right before a number.
const CODE_BEFORE = /(?<![\p{L}])(GBP|USD|EUR)\s?$/iu;
const SIGN_CODE: Readonly<Record<string, string>> = { "£": "GBP", $: "USD", "€": "EUR" };
// The text between the marker and the part: words only, with no digit and no separator.
const WORDS_ONLY = /^[\p{L}\s'’-]*$/u;
// The most words between the marker and the part, and the words that refuse the proof there: a word that negates the
// part or names an excess (third review R1).
const MAX_PART_WORDS = 3;
// The limit words limit, maximum, max, and any also refuse it (fourth review O1).
// Review O3 of Task 9r adds excluded, uninsured, and not (not insured, not covered).
const REFUSED_WORDS = new Set(["none", "nil", "no", "zero", "excess", "deductible", "deductable", "limit", "maximum", "max", "any", "excluded", "uninsured", "not"]);
// A word after the part that says the part is not insured refuses the proof (review O3 of Task 9r).
const UNINSURED_AFTER = /\b(?:excluded|uninsured|not)\b/iu;
// A limit phrase right after the part refuses the proof (fourth review O1).
const LIMIT_AFTER = /^\s*(?:any\s+one|per\s+item|per\s+article)\b/iu;
// The separators that end the clause of the part. A comma does not end it (fourth review R1).
const CLAUSE_END = /[;.\n]/u;

// currency is the code of the currency sign or code of the number, or "" for none.
type Token = { text: string; start: number; end: number; number: number | null; currency: string; currencyStart: number };

// Each number of the text, with its value, or a null value when it is no amount: a number with a unit, a percent, or a
// letter right after it, a minus sign right before it, thousands commas in the wrong places, or a bare year.
function tokensOf(text: string): Token[] {
  return [...text.matchAll(NUMBER_TOKEN)].map((match) => {
    const start = match.index;
    const end = start + match[0].length;
    const code = CODE_BEFORE.exec(text.slice(0, start));
    const sign = SIGN_CODE[match[0][0]!];
    const currency = sign ?? code?.[1]?.toUpperCase() ?? "";
    // The start of the currency code, or of the number when it has none.
    const currencyStart = sign === undefined && code !== null ? start - code[0].length : start;
    const refused = text[currencyStart - 1] === "-" || text[start - 1] === "-" || UNIT_AFTER.test(text.slice(end)) || YEAR.test(match[0]);
    return { text: match[0], start, end, number: refused ? null : numberOf(match[0]), currency, currencyStart };
  });
}

// The subtraction of an "of which" part (Task 9k, rule 21 of the map-submission prompt). whole and part are the amounts
// as the fact writes them. value is the result of code, in plain digits.
// after is the text of the proof piece after the marker.
export type SubLimit = { whole: string; part: string; value: string; conversion: string; after: string };

// The subtraction that gives the value, from the amounts of one text: one quote piece of a fact, never the fact value
// that the model wrote (reviews of Task 9k). For each "of which" marker, the whole is the nearest number before the
// marker, and the part is the first number after it. Only white space and at most one comma stand between the whole and
// the marker. At most 3 words stand between the marker and the part, and none of them is a word of REFUSED_WORDS. Both
// are amounts. The part has the currency of the whole, or no currency when the whole has one. The part is more than 0
// and less than the whole. The clause of the part, from the part to the end of the text or to a separator other than a
// comma, holds no other number: code subtracts one part only (fourth review R1). No limit phrase follows the part. One
// of the part values
// must be the part: the whole takes the amount less the part only when another disposition takes the part (Nic,
// 2026-11-29). Null when no marker gives the value. The value comes from the amounts of the text, never from the
// model's value.
export function subLimitOf(text: string, value: string, partValues: readonly string[]): SubLimit | null {
  const wanted = numberOf(value);
  if (wanted === null) return null;
  const given = partValues.map(numberOf);
  const tokens = tokensOf(text);
  for (const marker of text.matchAll(OF_WHICH)) {
    const markerEnd = marker.index + marker[0].length;
    const whole = tokens.filter((token) => token.end <= marker.index).at(-1);
    const part = tokens.find((token) => token.start >= markerEnd);
    if (whole === undefined || part === undefined || whole.number === null || part.number === null) continue;
    if (part.currency !== whole.currency && !(part.currency === "" && whole.currency !== "")) continue;
    if (!WHOLE_GAP.test(text.slice(whole.end, marker.index))) continue;
    const between = text.slice(markerEnd, part.currencyStart);
    if (!WORDS_ONLY.test(between)) continue;
    const words = between.split(/\s+/u).filter((word) => word !== "");
    if (words.length > MAX_PART_WORDS || words.some((word) => REFUSED_WORDS.has(word.toLowerCase()))) continue;
    if (part.number <= 0 || part.number >= whole.number) continue;
    const rest = text.slice(part.end);
    const clauseEnd = rest.search(CLAUSE_END);
    const clause = clauseEnd === -1 ? rest : rest.slice(0, clauseEnd);
    if (/\d/u.test(clause) || LIMIT_AFTER.test(rest) || UNINSURED_AFTER.test(clause)) continue;
    const result = Math.round((whole.number - part.number) * 100) / 100;
    if (Math.abs(result - wanted) >= 0.005) continue;
    if (!given.some((number) => number !== null && number === part.number)) continue;
    const plain = String(result);
    return { whole: whole.text, part: part.text, value: plain, conversion: `Code took the part ${part.text} from the amount ${whole.text}: ${plain}.`, after: text.slice(markerEnd) };
  }
  return null;
}

// A currency label in brackets right before an amount, such as "(£)" in "Sum insured (£) 27,000", with an optional
// table cell border after it (Task 9r).
const BRACKET_CURRENCY = /\(\s*([£$€]|GBP|USD|EUR)\s*\)[^\S\n]*(?:\|[^\S\n]*)?$/iu;
// A table cell border and white space on one line, at the end of a text.
const CELL_END = /[^\S\n]*(?:\|[^\S\n]*)*$/u;
// The start of a line that adds to the part or names a second part: "of which", "and", "plus", a bullet, a sign, or a
// bracket (Task 9r, review R2).
const MORE_PART = /^(?:(?:of\s+which|and|plus)\b|[-+&*•·▪●◦–—(])/iu;

// The currency of a bracket label right before the end of the text, or "".
function bracketCurrency(text: string): string {
  const match = BRACKET_CURRENCY.exec(text);
  if (match === null) return "";
  const sign = SIGN_CODE[match[1]!];
  return sign ?? match[1]!.toUpperCase();
}

// Where a quote piece is in the submission: the offsets of the piece in the text.
export type TextSpan = { start: number; end: number };

// The subtraction of an "of which" part in a second fact (Task 9r, sub-task 1, Nic, 2026-11-30). The submission gives the
// whole in one fact and, right after it, "of which" the part in another fact, for example a line "Contents (£) 27,000"
// and the next line "Of which electronic equipment (£) 2,000". whole is the span of the last quote piece of the fact of
// the whole. part is the span of the first quote piece of the fact of the part. Code reads the amounts from the
// submission at these spans, never from the model's text. Code keeps the limits of Task 9k and adds the limits of the
// two facts. Null when any of these is false:
// - the piece of the whole holds no "of which" and exactly one number. The number is an amount, with only white space
//   after it in the piece. The line of the whole holds no digit before the piece;
// - between the two pieces stand only white space, table cell borders, at most one comma, and at most one line break;
// - the piece of the part starts with "of which" and holds it once. It holds exactly one number, an amount. At most 3
//   words stand between the marker and the amount, none of them a word of REFUSED_WORDS, and then only a currency label
//   in brackets and a table cell border;
// - the rest of the line of the part holds only white space and table cell borders, and the next line with text does
//   not start a second part ("of which", "and", "plus", or "&");
// - the amounts have the same currency, or one has none and takes the currency of the other. At least one has a
//   currency: a sign, a code, or a label in brackets;
// - the part is more than 0 and less than the whole.
// The value is the whole less the part, in plain digits.
export function subLimitAcross(text: string, whole: TextSpan, part: TextSpan): SubLimit | null {
  if (part.start < whole.end) return null;
  const wholeText = text.slice(whole.start, whole.end);
  const partText = text.slice(part.start, part.end);
  if (new RegExp(OF_WHICH.source, "iu").test(wholeText)) return null;
  const wholeTokens = tokensOf(wholeText);
  if (wholeTokens.length !== 1) return null;
  const amount = wholeTokens[0]!;
  if (amount.number === null || !/^\s*$/u.test(wholeText.slice(amount.end))) return null;
  const lineStart = text.lastIndexOf("\n", whole.start - 1) + 1;
  if (/\d/u.test(text.slice(lineStart, whole.start))) return null;
  const gap = text.slice(whole.end, part.start).replace(/[^\S\n]|\|/gu, "");
  if (!/^,?\n?$/u.test(gap)) return null;
  const marker = /^\s*of\s+which\b/iu.exec(partText);
  if (marker === null || [...partText.matchAll(OF_WHICH)].length !== 1) return null;
  const partTokens = tokensOf(partText);
  if (partTokens.length !== 1) return null;
  const share = partTokens[0]!;
  if (share.number === null) return null;
  let between = partText.slice(marker[0].length, share.currencyStart);
  const label = bracketCurrency(between);
  between = between.replace(CELL_END, "");
  between = between.replace(/\(\s*([£$€]|GBP|USD|EUR)\s*\)$/iu, "").replace(CELL_END, "");
  if (!WORDS_ONLY.test(between)) return null;
  const words = between.split(/\s+/u).filter((word) => word !== "");
  if (words.length > MAX_PART_WORDS || words.some((word) => REFUSED_WORDS.has(word.toLowerCase()))) return null;
  const lineEnd = text.indexOf("\n", part.end);
  const rest = text.slice(part.start + share.end, lineEnd === -1 ? text.length : lineEnd);
  if (!/^[\s|]*$/u.test(rest)) return null;
  // Review R2: the next line with text must not add to the part. It must not start with a bullet, a sign, a bracket,
  // "and", "plus", or "of which", stand further right than the part, say "including", or hold an amount.
  const partColumn = part.start - (text.lastIndexOf("\n", part.start - 1) + 1);
  const nextLine = text.slice(lineEnd === -1 ? text.length : lineEnd + 1).split("\n").find((line) => line.replace(/[\s|]/gu, "") !== "");
  if (nextLine !== undefined) {
    const column = nextLine.search(/[^\s|]/u);
    const plain = nextLine.slice(column).trim();
    if (MORE_PART.test(plain) || column > partColumn || /\bincluding\b/iu.test(plain) || hasAmount(plain)) return null;
  }
  const wholeCurrency = amount.currency || bracketCurrency(wholeText.slice(0, amount.currencyStart));
  const partCurrency = share.currency || label;
  if (wholeCurrency !== "" && partCurrency !== "" && wholeCurrency !== partCurrency) return null;
  if (wholeCurrency === "" && partCurrency === "") return null;
  if (share.number <= 0 || share.number >= amount.number) return null;
  const value = String(Math.round((amount.number - share.number) * 100) / 100);
  return { whole: amount.text, part: share.text, value, conversion: `Code took the part ${share.text} from the amount ${amount.text}: ${value}.`, after: partText.slice(marker[0].length) };
}

// True when "of which" follows a place of the piece in the submission: right after it on its line, after white space,
// table cell borders, and a comma, or at the start of the next line with text (Task 9r, review R1). Code checks each
// place of the piece as a whole token, with white space folded and case ignored. fallback is the span of the quote,
// for a piece that only a fold of the quote check finds.
export function ofWhichFollows(text: string, piece: string, fallback: TextSpan | null): boolean {
  const words = piece.trim().split(/\s+/u).filter((word) => word !== "");
  if (words.length === 0) return false;
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")).join("\\s+")}(?![\\p{L}\\p{N}])`, "giu");
  const ends = [...text.matchAll(pattern)].map((match) => match.index + match[0].length);
  if (ends.length === 0 && fallback !== null) ends.push(fallback.end);
  const marker = /^[\s|,]*of\s+which\b/iu;
  return ends.some((end) => {
    const lineEnd = text.indexOf("\n", end);
    if (marker.test(text.slice(end, lineEnd === -1 ? text.length : lineEnd))) return true;
    if (lineEnd === -1) return false;
    const next = text.slice(lineEnd + 1).split("\n").find((line) => line.replace(/[\s|]/gu, "") !== "");
    return next !== undefined && /^[\s|,*•·▪●◦–—-]*of\s+which\b/iu.test(next);
  });
}

// True when the text holds an amount: a number that tokensOf does not refuse (Task 9m, the gate Yes of a sum insured).
// A function declaration, so subLimitAcross can call it before this line.
export function hasAmount(text: string): boolean {
  return tokensOf(text).some((token) => token.number !== null);
}

// A currency code right after a number, and the label words of a money amount (review O9 of Task 9n).
const CODE_AFTER = /^\s?(?:GBP|USD|EUR)\b/iu;
const MONEY_LABEL = /\b(?:sums?\s+insured|limits?|indemnity|premiums?)\b/iu;

// True when the text holds a money amount (review O9 of Task 9n): an amount with a currency sign or code next to it, or
// an amount in a text whose label names a sum insured, a limit, an indemnity, or a premium. A count, a distance, a
// number of storeys, or a year is no money amount.
export function hasMoneyAmount(text: string): boolean {
  const amounts = tokensOf(text).filter((token) => token.number !== null);
  if (amounts.some((token) => token.currency !== "" || CODE_AFTER.test(text.slice(token.end)))) return true;
  return amounts.length > 0 && MONEY_LABEL.test(text);
}

// True when the value is a number that is an amount of one of the texts (review R1 of Task 9m).
export function isAmountOf(value: string, texts: readonly string[]): boolean {
  const wanted = numberOf(value);
  return wanted !== null && texts.some((text) => tokensOf(text).some((token) => token.number === wanted));
}

// True when a text of the fact holds "of which", and the value is a number that is no number of the texts. Such a
// value must pass subLimitOf (review R3 of Task 9k).
export function needsSubLimit(texts: readonly string[], value: string): boolean {
  const wanted = numberOf(value);
  if (wanted === null || !texts.some((text) => new RegExp(OF_WHICH.source, "iu").test(text))) return false;
  return !texts.some((text) => [...text.matchAll(NUMBER_TOKEN)].some((match) => numberOf(match[0]) === wanted));
}

// The amount of the whole that a blocked "of which" answer shows (Task 9w, Nic, 2026-11-30): the one amount of the
// last quote piece of the fact of the whole, as the submission writes it, with its currency. Null when the piece holds
// no amount or more than one number.
export function wholeAmountAt(text: string, whole: TextSpan): { text: string; number: number; currency: string } | null {
  const piece = text.slice(whole.start, whole.end);
  const tokens = tokensOf(piece);
  if (tokens.length !== 1 || tokens[0]!.number === null) return null;
  const amount = tokens[0]!;
  return { text: amount.text, number: amount.number!, currency: amount.currency || bracketCurrency(piece.slice(0, amount.currencyStart)) };
}

// The whole less an "of which" part that code offers for a blocked answer (Task 9w). Code does not prove the layout, so
// the person must accept the value. whole is the span of the last quote piece of the fact of the whole, and part is the
// span of the first quote piece of the next fact. Code reads both amounts from the submission at these spans. Null
// unless all of these are true:
// - the piece of the whole holds exactly one number, an amount;
// - the piece of the part starts with "of which" and holds exactly one number, an amount;
// - the part has the currency of the whole, or no currency;
// - the part is more than 0 and less than the whole.
export function ofWhichRemainder(text: string, whole: TextSpan, part: TextSpan): { whole: string; part: string; value: string } | null {
  const amount = wholeAmountAt(text, whole);
  if (amount === null || part.start < whole.end) return null;
  const partText = text.slice(part.start, part.end);
  if (!/^\s*of\s+which\b/iu.test(partText)) return null;
  const tokens = tokensOf(partText);
  if (tokens.length !== 1 || tokens[0]!.number === null) return null;
  const share = tokens[0]!;
  const currency = share.currency || bracketCurrency(partText.slice(0, share.currencyStart));
  if (currency !== "" && currency !== amount.currency) return null;
  if (share.number! <= 0 || share.number! >= amount.number) return null;
  return { whole: amount.text, part: share.text, value: String(Math.round((amount.number - share.number!) * 100) / 100) };
}

// The kinds of question whose value code can prove from the fact (Task 9l, Nic, 2026-12-02). percent is a number of a
// Percentage question, which may also lose one trailing % (review O4).
export type ProofKind = "number" | "percent" | "date" | "text";

// A plain number: digits and an optional decimal part.
const PLAIN_VALUE = /^\d+(?:\.\d+)?$/u;
// An amount in a text: an optional currency, digits with thousands commas, a decimal part, and a k or m. The text right
// around it must not make it part of a date, a time, a negative amount, another unit, or a number with space groups.
// percent allows one % after it.
function amountPattern(percent: boolean): RegExp {
  const after = percent ? "(?:\\s?%)?" : "";
  return new RegExp(
    `(?<![\\p{L}\\p{N}.,/:£$€-]|\\d\\s)(?:(?:GBP|USD|EUR)\\s?|[£$€]\\s?)?(\\d{1,3}(?:,\\d{3})+|\\d+)(\\.\\d+)?(?:\\s?([km]))?${after}(?![\\p{L}\\p{N}%/:]|[.,]\\d|-\\d|\\s\\d{3}(?!\\d))`,
    "giu",
  );
}
const AMOUNT_IN_TEXT = amountPattern(false);
const PERCENT_IN_TEXT = amountPattern(true);
// A text that is only an amount, with spaces as thousands separators, such as "£ 40 000".
const WHOLE_AMOUNT = /^(?:(?:GBP|USD|EUR)\s?|[£$€]\s?)?(\d{1,3}(?:[ ,]\d{3})+|\d+)(\.\d+)?(?:\s?([km]))?(?:\s?(?:GBP|USD|EUR))?$/iu;
const MULTIPLIER: Readonly<Record<string, number>> = { k: 1_000, m: 1_000_000 };

// The number of an amount match, in units of one hundredth, so that a decimal compares with no rounding error.
function hundredths(digits: string, fraction: string | undefined, unit: string | undefined): number {
  const whole = Number(digits.replace(/[ ,]/gu, "") + (fraction ?? ""));
  return Math.round(whole * (MULTIPLIER[unit?.toLowerCase() ?? ""] ?? 1) * 100);
}

function provenNumber(texts: readonly string[], value: string, percent: boolean): string | null {
  if (!PLAIN_VALUE.test(value)) return null;
  const wanted = Math.round(Number(value) * 100);
  for (const text of texts) {
    const folded = foldWhiteSpace(text);
    const whole = WHOLE_AMOUNT.exec(percent ? folded.replace(/\s?%$/u, "") : folded);
    if (whole !== null && hundredths(whole[1]!, whole[2], whole[3]) === wanted) return `Code read the amount ${folded} as ${value}.`;
    for (const match of text.matchAll(percent ? PERCENT_IN_TEXT : AMOUNT_IN_TEXT)) {
      if (hundredths(match[1]!, match[2], match[3]) === wanted) return `Code read the amount ${match[0]} as ${value}.`;
    }
  }
  return null;
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH_NAME = "(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)";
// The date forms that code reads (Nic, 2026-12-02). A form with digits reads day first, as the platform and the brokers
// are UK (derived.ts, parseDate).
const NUMERIC_DATE = /(?<![\p{N}/.-])(\d{1,2})([/.-])(\d{1,2})\2(\d{4})(?![\p{N}/-]|\.\d)/gu;
const ISO_IN_TEXT = /(?<![\p{N}/.-])(\d{4})-(\d{2})-(\d{2})(?![\p{N}/-]|\.\d)/gu;
// The day of d Month yyyy can have an ordinal suffix, such as 23rd, in any case (Task 9ak).
const NAMED_DATE = new RegExp(`(?<![\\p{L}\\p{N}])(\\d{1,2})(st|nd|rd|th)?\\s+${MONTH_NAME}\\.?\\s+(\\d{4})(?![\\p{L}\\p{N}])`, "giu");
// Any text that looks like a date. A text with more of these than dates that code reads holds a date that code cannot
// read, such as a two-digit year, a month before the day, or a year first with slashes. Then code gives no proof.
const DATE_LIKE = [
  /(?<![\p{N}])\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}(?![\p{N}])/gu,
  new RegExp(`(?<![\\p{L}\\p{N}])(?:\\d{1,2}(?:st|nd|rd|th)?\\s+)?${MONTH_NAME}\\.?,?\\s+(?:\\d{1,2}(?:st|nd|rd|th)?,?\\s+)?\\d{2,4}(?![\\p{L}\\p{N}])`, "giu"),
];

function isoDay(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1000 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

// True when the ordinal suffix agrees with its day, or when the day has no suffix. 11, 12, and 13 take th. Other days
// that end in 1, 2, or 3 take st, nd, or rd. All other days take th.
function suffixAgrees(day: number, suffix: string | undefined): boolean {
  if (suffix === undefined) return true;
  const last = day % 10;
  const expected = day % 100 >= 11 && day % 100 <= 13 ? "th" : last === 1 ? "st" : last === 2 ? "nd" : last === 3 ? "rd" : "th";
  return suffix.toLowerCase() === expected;
}

function monthOf(name: string): number {
  const lower = name.toLowerCase();
  return MONTHS.findIndex((month) => month.startsWith(lower.slice(0, 3))) + 1;
}

// The dates of the text that code reads, each with the text as written, in the order of the text. Empty when the text
// holds no date, or when code cannot read each date of the text with certainty (Task 9ak).
function datesOf(text: string): { text: string; iso: string; at: number }[] {
  const found: { text: string; iso: string | null; at: number }[] = [];
  for (const match of text.matchAll(NUMERIC_DATE)) found.push({ text: match[0], iso: isoDay(Number(match[4]), Number(match[3]), Number(match[1])), at: match.index });
  for (const match of text.matchAll(ISO_IN_TEXT)) found.push({ text: match[0], iso: isoDay(Number(match[1]), Number(match[2]), Number(match[3])), at: match.index });
  for (const match of text.matchAll(NAMED_DATE)) {
    const day = Number(match[1]);
    // A suffix that does not agree with its day makes the date one that code cannot read, so the text gives no proof.
    const iso = suffixAgrees(day, match[2]) ? isoDay(Number(match[4]), monthOf(match[3]!), day) : null;
    found.push({ text: match[0], iso, at: match.index });
  }
  const like = DATE_LIKE.reduce((count, pattern) => count + [...text.matchAll(pattern)].length, 0);
  if (found.length !== like || found.some((date) => date.iso === null)) return [];
  return (found as { text: string; iso: string; at: number }[]).sort((a, b) => a.at - b.at);
}

function provenDate(texts: readonly string[], value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (match === null || isoDay(Number(match[1]), Number(match[2]), Number(match[3])) === null) return null;
  for (const text of texts) {
    const date = datesOf(text).find((date) => date.iso === value);
    if (date !== undefined) return `Code read the date ${foldWhiteSpace(date.text)} as ${value}.`;
  }
  return null;
}

// The text with white space folded, case ignored, and the punctuation at each end removed.
function plainText(text: string): string {
  return foldWhiteSpace(text).toUpperCase().replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, "");
}

function provenText(texts: readonly string[], value: string): string | null {
  const plain = plainText(value);
  if (plain === "") return null;
  if (texts.some((text) => plainText(text) === plain)) return "Code folded the case, the white space, and the punctuation at each end.";
  if (texts.some((text) => isTokenOf(value, text))) return "Code found the value as whole words of the fact.";
  return null;
}

// The conversion text of a value that code proves from the texts of the fact: the fact value and each quote piece
// (Task 9l, Nic, 2026-12-02). Null when code cannot prove it. The closed set:
// - number: the value is a plain number that equals an amount of a text, after code removes a currency sign or code,
//   thousands separators, spaces, and a zero decimal part. A k or m after the amount multiplies it. On a Percentage
//   question, code also removes one trailing % (review O4);
// - date: the value is yyyy-MM-dd, and a text holds a date that code reads as the same day: d/M/yyyy, d-M-yyyy,
//   d.M.yyyy (day first), d Month yyyy with a full or short month name and an optional ordinal suffix on the day, or
//   yyyy-MM-dd. A text can hold several dates when code reads each of them. A two-digit year or another order in the
//   text gives no proof. Known limit (Task 9ak): the choice between the dates, such as the start or the end of a
//   period, stays the model's, as L1 of Task 9l is for two amounts;
// - text: the value is a text after a fold of case, white space, and the punctuation at each end, or the value is a
//   run of whole tokens of a text.
export function provenConversion(kind: ProofKind, texts: readonly string[], value: string): string | null {
  switch (kind) {
    case "number":
      return provenNumber(texts, value, false);
    case "percent":
      return provenNumber(texts, value, true);
    case "date":
      return provenDate(texts, value);
    case "text":
      return provenText(texts, value);
  }
}

// Every number of a text, read loosely: an optional currency, digits with thousands commas, spaces, or points, a decimal
// part, and a unit after it. A comma after four digits, as in "03/02/2024,410.50", separates two values. A unit such as
// "yrs" or a percent sign does not hide the number.
const LOOSE_NUMBER =
  /([£$€]\s?|\b(?:GBP|USD|EUR)\s?)?(?<![\d.])(?<!(?<!\d)\d{1,3}(?:,\d{3})*,)(\d{1,3}(?:(?:,\d{3})+|(?: \d{3})+|(?:\.\d{3}){2,})(?!\d)|\d+)(\.\d+)?(?:\s?(k|thousand|m|mn|mil|mill|million|bn|billion)(?!\p{L}))?/giu;
const LOOSE_UNIT: Readonly<Record<string, number>> = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, mil: 1e6, mill: 1e6, million: 1e6, bn: 1e9, billion: 1e9 };
// From this value up, a number that the quote does not state goes to the person. A smaller one can come from words, as 2
// from "a pair of flats", so it goes to the person only when it looks like a slip of a number of the quote.
const LARGE = 1_000;
const TIMES = /\d\s?[x×@]\s?[£$€]?\d|\b(?:each|per)\b/iu;
const YEARLY = /\b(?:12\s+months?|twelve\s+months?|annual\w*|(?:one|1)\s+year)\b/iu;
const ENDS = /\b(?:expir\w*|end(?:s|ing)?|until)\b/iu;

function looseNumbers(text: string): number[] {
  return [...text.matchAll(LOOSE_NUMBER)].flatMap((match) => {
    const unit = match[4]?.toLowerCase();
    const digits = match[2]!;
    const plain = Math.round(Number(digits.replace(/[ ,]|\.(?=\d{3})/gu, "") + (match[3] ?? "")) * 100);
    if (unit !== undefined) return unit === "m" && match[1] === undefined ? [plain, plain * 1e6] : [plain * LOOSE_UNIT[unit]!];
    // "Unit 5 100 000" can hold two numbers, so the rest counts too.
    return digits.includes(" ") ? [plain, Math.round(Number(digits.slice(digits.indexOf(" ")).replace(/ /gu, "") + (match[3] ?? "")) * 100)] : [plain];
  });
}

// True when one text is the other with one character lost, added, changed, or two neighbours swapped.
function oneSlip(a: string, b: string): boolean {
  if (a === b) return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (long.length - short.length > 1) return false;
  let at = 0;
  while (at < short.length && short[at] === long[at]) at += 1;
  if (short.length < long.length) return short.slice(at) === long.slice(at + 1);
  return short.slice(at + 1) === long.slice(at + 1) || (short[at] === long[at + 1] && short[at + 1] === long[at] && short.slice(at + 2) === long.slice(at + 2));
}

// True when a model that copied the one number can have written the other: one slip in the digits, or other zeros at the
// end or another decimal point. Numbers of one or two digits are too short to tell.
function isNumberSlip(a: number, b: number): boolean {
  const [x, y] = [String(a / 100).replace(".", ""), String(b / 100).replace(".", "")];
  if (a === 0 || b === 0 || Math.max(x.length, y.length) < 3) return false;
  return oneSlip(x, y) || x.replace(/0+$/u, "") === y.replace(/0+$/u, "");
}

function isDateSlip(a: string, b: string): boolean {
  return oneSlip(a, b) || (a.slice(0, 4) === b.slice(0, 4) && a.slice(5, 7) === b.slice(8) && a.slice(8) === b.slice(5, 7));
}

// Null when the quote can hold the value, or when code cannot tell. Else the quote states other numbers or dates only, so
// the model can have read the value wrong, for example 120000 for "1200000". stated is the one value of the quote that
// the model can have copied wrong, for the person's accept. It is null when no value, or more than one, looks like that.
// isStart is true for the start of the cover, which is never one year after the date of the quote.
export function misreadValue(kind: ProofKind, quotes: readonly string[], value: string, isStart = false): { stated: string | null } | null {
  if (kind === "text") return null;
  if (kind === "date") {
    const dates = [...new Set(quotes.flatMap((quote) => datesOf(quote).map((date) => date.iso)))];
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(value) || dates.length === 0 || dates.includes(value)) return null;
    // Cover starts on the day after the old cover ends.
    const before = new Date(Date.parse(value) - 86_400_000);
    if (quotes.some((quote) => ENDS.test(quote)) && !Number.isNaN(before.getTime()) && dates.includes(before.toISOString().slice(0, 10))) return null;
    // A period of one year from a date of the quote: the same day, or the day before, in the next year.
    const lastYear = (day: Date) => `${day.getUTCFullYear() - 1}${day.toISOString().slice(4, 10)}`;
    const after = new Date(Date.parse(value) + 86_400_000);
    if (!isStart && quotes.some((quote) => YEARLY.test(quote)) && !Number.isNaN(after.getTime()) && [new Date(value), after].some((day) => dates.includes(lastYear(day)))) return null;
    const near = dates.filter((date) => isDateSlip(date, value));
    return { stated: near.length === 1 ? near[0]! : null };
  }
  if (!PLAIN_VALUE.test(value)) return null;
  const wanted = Math.round(Number(value) * 100);
  const numbers = [...new Set(quotes.flatMap(looseNumbers))];
  if (numbers.length === 0 || numbers.includes(wanted)) return null;
  // A product of two numbers of the quote, as "3 x £5,000", and months as years are no slips.
  if (quotes.some((quote) => TIMES.test(quote)) && numbers.some((a) => numbers.some((b) => a * b === wanted * 100))) return null;
  if (quotes.some((quote) => /\bmonths?\b/iu.test(quote)) && numbers.includes(wanted * 12)) return null;
  const near = numbers.filter((number) => isNumberSlip(number, wanted));
  if (near.length === 0 && wanted < LARGE * 100) return null;
  return { stated: near.length === 1 ? String(near[0]! / 100) : null };
}
