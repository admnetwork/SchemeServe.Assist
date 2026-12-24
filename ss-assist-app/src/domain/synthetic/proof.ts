import type { SectionBlock, Statement } from "./presentation";
import { saidValues, type Said } from "./said-values";
import { SHORT_FORMS } from "./short-forms";
import type { ItemKind, SubmissionItem } from "./submission-items";

// The proof of a made-up presentation (slice 13 Task 38). Code reads each statement and proves the answers that it names.
// The answers are the truth, and the names that the model gives are only a place to look.
//
// A statement holds an answer when all of these are true:
// 1. It has the value as a whole, in a form that a broker writes. The words of the question do not count as the value.
// 2. It has a word of the question, and no other question of the same kind fits its words as well. When the other question has
//    the same answer, the text must have a word of this question that the other one does not have.
// 3. It has no second value of the same kind, no other option of the question, and no "not". No word beside the value changes it, such as
//    "over" or "except" (CHANGES_BEFORE and CHANGES_AFTER).
// 4. For a row of a table, the reader can tell which row it is.
// Each other value in the text is an extra: no answer gives it. When code is not sure, the answer is not proven.
// Limits: code does not understand a sentence.
// - After the right value, it finds a second free text when that text is an option of the question, the value of another answer,
//   or a name. It does not find a value that is also a word of a question, such as "Flat", because such a word is normal.
// - It finds a word that changes the value only from the two lists, and only directly beside the value. So it does not find
//   "Slate, which corrugated iron replaced last year", or "Slate and asbestos".
// - When two answers with the same value share it, the question of each one must stand in the same part of the text as the
//   value. A comma does not end that part. So "No intruder alarm, sprinklers fitted throughout" can prove two answers of No.
// - It accepts a date with the month first when only one reading is possible, such as "February 1, 2026".
// - It refuses some correct texts: a yes with no Yes ("The property has flooded"), "No intruder alarm" when a second question
//   is about an alarm, a dash directly before an amount ("excess -£500"), and a number with another unit ("200 miles").
// - It does not know the questions that have no answer in the set. With a start date only, "Cover end date: 1 February 2026"
//   can prove the start date, because the two have the words "cover" and "date".

// held: proven. missing: no statement has the value. wrong: a statement has another value. against: one statement has the
// value, and another value goes against it. unclear: the text does not say which question the value belongs to. row: the text
// does not say which row it belongs to.
export const PROOF_STATES = ["held", "missing", "wrong", "against", "unclear", "row"] as const;
export type ProofState = (typeof PROOF_STATES)[number];
export type AnswerProof = { id: string; state: ProofState };
// text is a statement with a value or a claim that no answer gives. id is the answer that it goes against, when code can tell.
export type Extra = { text: string; id: string | null };
export type SectionProof = { answers: AnswerProof[]; extras: Extra[] };

const STOP_WORDS: ReadonlySet<string> = new Set(
  ("a an and any are as at be been being by can did do does for from give had has have how i if in into is it its many much of on or our please that the their them there these they this to us was we were what when where which who will with would you your yes no not none nil never number").split(" "),
);
// The words with a capital letter that are no name.
const PLAIN_WORDS = "risk details cover policy item detail answer question broker presentation summary note notes section date january february march april june july august september october november december monday tuesday wednesday thursday friday saturday sunday".split(" ");
// An option that is also a normal word of a sentence.
const PLAIN_OPTIONS: ReadonlySet<string> = new Set(["other", "none", "yes", "no", "n/a", "any", "all"]);

const normal = (text: string) => text.normalize("NFKC").replace(/[\u2018\u2019]/g, "'").replace(/[\u2010-\u2015\u2212]/g, "-").replace(/\s+/gu, " ").trim();
const wordsOf = (text: string): string[] =>
  (text.toLowerCase().match(/[\p{L}]+(?:\/\p{L}+)?/gu) ?? []).flatMap((word) => (Object.hasOwn(SHORT_FORMS, word) ? SHORT_FORMS[word]!.split(" ") : word.split("/"))).filter((word) => word.length > 1 && !STOP_WORDS.has(word));

// True for two forms of one word, such as "claim" and "claims", or "flooded" and "flooding".
function sameWord(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  let shared = 0;
  while (shared < short.length && short[shared] === long[shared]) shared += 1;
  if (shared === short.length) return short.length === long.length || (short.length >= 3 && long.length - short.length <= 3);
  return shared >= 5 && short.length - shared <= 2 && long.length - shared <= 4;
}

type Span = { from: number; to: number };

// Small letters, with the same length as the text, so that a place in one is a place in the other.
const folded = (text: string) => {
  const lower = text.toLowerCase();
  return lower.length === text.length ? lower : [...text].map((sign) => (sign.toLowerCase().length === sign.length ? sign.toLowerCase() : sign)).join("");
};

const IS_WORD_SIGN = /[\p{L}\p{N}]/u;
// Each place of a text in another one, as whole words. A part of a number, such as "240" in "240,000" or "1.240", is no place. So is a part of a
// double name, such as "Testerby" in "Testerby-Smith".
// A pattern for each answer and each option takes too long to make, so this is a plain search.
function wholePlaces(text: string, needle: string, isLabel = false): Span[] {
  const found: Span[] = [];
  for (let from = needle === "" ? -1 : text.indexOf(needle); from >= 0; from = text.indexOf(needle, from + 1)) {
    const to = from + needle.length;
    const isPart = IS_WORD_SIGN.test(text.charAt(from - 1)) || /\d[.,]$/.test(text.slice(Math.max(0, from - 2), from)) || IS_WORD_SIGN.test(text.charAt(to)) || (!isLabel && /^(?:[.,]\d|-\p{L})/u.test(text.slice(to, to + 2)));
    if (!isPart) found.push({ from, to });
  }
  return found;
}

const IS_NUMBER_CODE = /^\+?[\d ()-]{6,}$/;
const IS_POSTCODE = /^[a-z]{1,2}\d[a-z\d]? ?\d[a-z]{2}$/i;

// Finds a value in a text and its small letters. A phone number and a postcode can have other spaces.
type Finder = (lower: string) => Span[];
function finderOf(value: string): Finder {
  const text = folded(normal(value));
  const isCode = IS_NUMBER_CODE.test(text);
  if (!isCode && !IS_POSTCODE.test(text)) return (lower) => wholePlaces(lower, text);
  const signs = [...text.replace(/[\s()-]/g, "")].map((sign) => (sign === "+" ? "\\+" : sign));
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}]|\\d[.,])${signs.join(isCode ? "[ ()-]*" : " ?")}(?![\\p{L}\\p{N}]|[.,]\\d)`, "gu");
  return (lower) => [...lower.matchAll(pattern)].map((match) => ({ from: match.index, to: match.index + match[0].length }));
}

// What the proof needs of an answer. Code makes it one time, because one document can have hundreds of answers.
type Known = {
  item: SubmissionItem;
  words: string[];
  // The label in small letters, with no sign at its end.
  label: string;
  // The label has a number or a "no" of its own.
  labelNumbers: number[];
  hasLoudLabel: boolean;
  values: Finder[];
  options: Finder[];
  // The whole value as one text, with its capital letters.
  whole: string | null;
  table: string[];
  valueKey: string;
};
function known(item: SubmissionItem): Known {
  const label = folded(normal(item.label)).replace(/[\s?:.]+$/, "");
  const inLabel = saidValues(normal(item.label));
  const own = normal(item.values[0] ?? "").toLowerCase();
  const whole = normal(item.values.join(" "));
  const isText = item.kind === "text";
  return {
    item,
    words: [...new Set(wordsOf(item.label))],
    label,
    labelNumbers: inLabel.flatMap((value) => (value.kind === "number" ? value.numbers : [])),
    hasLoudLabel: inLabel.length > 0,
    values: isText ? item.values.map(finderOf) : [],
    options: item.options.flatMap((option) => {
      const text = normal(option).toLowerCase();
      return text.length < 2 || text === own || PLAIN_OPTIONS.has(text) ? [] : [finderOf(option)];
    }),
    whole: isText && whole.length >= 4 && !PLAIN_OPTIONS.has(whole.toLowerCase()) ? whole : null,
    table: item.row === null ? [] : wordsOf(item.row.table),
    valueKey: `${item.kind}|${item.values.join("|").toLowerCase()}`,
  };
}

// How well a text fits a question. A word that many questions have, such as "premises", says less than a rare one.
type Score = readonly [weight: number, share: number];
const TINY = 1e-9;
const compare = (a: Score, b: Score) => (Math.abs(a[0] - b[0]) > TINY ? a[0] - b[0] : Math.abs(a[1] - b[1]) > TINY ? a[1] - b[1] : 0);

// The words of a text, as the words of the questions that they match, and the score of each question that has one of them.
type Fit = { found: ReadonlySet<string>; scores: ReadonlyMap<Known, Score> };

type Index = {
  items: Known[];
  byId: ReadonlyMap<string, Known>;
  loud: Known[];
  // The answers whose value has a word that no question has.
  named: Known[];
  withOptions: Known[];
  rowSizes: ReadonlyMap<string, number>;
  tablesWithRows: ReadonlySet<string>;
  // The words of the questions that a word matches.
  match: (word: string) => readonly string[];
  isTableWord: (word: string) => boolean;
  fit: (words: readonly string[]) => Fit;
};

// The place of the label of a question, with the "?" after it.
const labelPlace = ({ label }: Known, lower: string): Span | null => {
  const place = wholePlaces(lower, label, true)[0];
  return place === undefined ? null : { from: place.from, to: place.to + (lower.charAt(place.to) === "?" ? 1 : 0) };
};

const rowKey = ({ row }: SubmissionItem) => (row === null ? null : `${row.table}|${row.number}`);

function memo<T>(make: (word: string) => T): (word: string) => T {
  const kept = new Map<string, T>();
  return (word) => {
    if (!kept.has(word)) kept.set(word, make(word));
    return kept.get(word)!;
  };
}

function makeIndex(answers: readonly SubmissionItem[]): Index {
  const items = answers.map(known);
  const byWord = new Map<string, Known[]>();
  for (const one of items) {
    for (const word of one.words) {
      const list = byWord.get(word);
      if (list) list.push(one);
      else byWord.set(word, [one]);
    }
  }
  const vocabulary = [...byWord.keys()];
  const tableWords = [...new Set(items.flatMap(({ table }) => table))];
  const match = memo((word) => vocabulary.filter((other) => sameWord(word, other)));
  const isTableWord = memo((word) => tableWords.some((other) => sameWord(word, other)));
  // 1 for a word of one question only, and less for each other question that has it. The rows of one table have the same words,
  // so they count one time.
  const labels = [...new Map(items.map(({ words }) => [words.join(" "), words])).values()];
  const uses = new Map<string, number>();
  for (const words of labels) for (const word of new Set(words.flatMap(match))) uses.set(word, (uses.get(word) ?? 0) + 1);
  // The parts of one statement often have the same words, so the last result stays.
  let last: { key: string; fit: Fit } | null = null;
  const fit = (text: readonly string[]): Fit => {
    const key = text.join(" ");
    if (last?.key === key) return last.fit;
    last = { key, fit: makeFit(text) };
    return last.fit;
  };
  const makeFit = (text: readonly string[]): Fit => {
    const found = new Set(text.flatMap(match));
    const sums = new Map<Known, [number, number]>();
    for (const word of found) {
      const weight = 1 / uses.get(word)!;
      for (const one of byWord.get(word)!) {
        const share = 1 / one.words.length;
        const sum = sums.get(one);
        if (sum === undefined) sums.set(one, [weight, share]);
        else {
          sum[0] += weight;
          sum[1] += share;
        }
      }
    }
    return { found, scores: sums };
  };
  const rowSizes = new Map<string, number>();
  for (const { item } of items) if (item.row !== null) rowSizes.set(rowKey(item)!, (rowSizes.get(rowKey(item)!) ?? 0) + 1);
  return {
    items,
    byId: new Map(items.map((one) => [one.item.id, one])),
    loud: items.filter(({ hasLoudLabel }) => hasLoudLabel),
    named: items.filter(({ whole }) => whole !== null && wordsOf(whole).some((word) => match(word).length === 0 && !isTableWord(word))),
    withOptions: items.filter(({ options }) => options.length > 0),
    rowSizes,
    tablesWithRows: new Set(items.flatMap(({ item }) => (item.row !== null && item.row.number > 1 ? [item.row.table] : []))),
    match,
    isTableWord,
    fit,
  };
}

// One proof runs for each section with the same answers, so the page keeps what it made for them.
const indexes = new WeakMap<object, Index>();
function indexOf(answers: readonly SubmissionItem[]): Index {
  const old = indexes.get(answers);
  if (old) return old;
  const made = makeIndex(answers);
  indexes.set(answers, made);
  return made;
}

// The words that change the value directly after them or before them. A word of the question itself does not count.
const CHANGES_BEFORE = /(?<!\p{L})([~<>≤≥≈+]|from|roughly|before|after|until|over|under|above|below|about|around|approx(?:imately)?\.?|circa|nearly|almost|hardly(?: any)?|(?:more|less|fewer|other) than|up to|at least|at most|far from|instead of|formerly|previously)[\s:]*$/iu;
const CHANGES_AFTER = /^[\s,;(-]*(\+|idea|comment|answer|information|except|excluding|apart from|other than|but|(?:more|less|fewer) than|or (?:more|less|over|under|so)|and a (?:half|quarter)|removed|replaced|per (?:month|week|day|quarter)|an? (?:month|week|day|quarter)|monthly|weekly|daily|p\/?cm)(?!\p{L})/iu;
// A statement with one of these words does not give its answers as sure.
const IS_UNSURE = /(?<!\p{L})(?:unknown|unsure|not (?:known|sure|declared)|pending|tb[ca]|to be (?:confirmed|advised)|to follow|see (?:the|attached|below|above)|as per|refer to)(?!\p{L})/giu;
// "£500 was paid" is normal, so these words count after a text and after yes or no only.
const PAST_AFTER = /^\s*(was|were)(?!\p{L})/iu;

type Claim = Span & ({ is: "label" } | { is: "value"; id: string; part: number } | { is: "other"; id: string });

const overlaps = (a: Span, b: Span) => a.from < b.to && b.from < a.to;

const otherOptions = ({ options }: Known, lower: string): Span[] => options.flatMap((find) => find(lower));

// The labels, the text values, and the other options in a text. The longest one wins a place, so an option of a label is not
// an answer, and "Flat" is not in "Flat felt".
function claimsOf(text: string, declared: readonly Known[], loud: readonly Known[]): Claim[] {
  const lower = folded(text);
  const found: Claim[] = [];
  const addLabel = (one: Known) => {
    const place = labelPlace(one, lower);
    if (place !== null) found.push({ is: "label", ...place });
  };
  for (const one of declared) {
    addLabel(one);
    one.values.forEach((find, part) => {
      for (const place of find(lower)) found.push({ is: "value", id: one.item.id, part, ...place });
    });
    if (one.item.kind === "text") for (const span of otherOptions(one, lower)) found.push({ is: "other", id: one.item.id, ...span });
  }
  // The label of another question matters only when it has a number or a "no" of its own.
  for (const one of loud) if (!declared.includes(one)) addLabel(one);
  const rank = { label: 0, value: 1, other: 2 } as const;
  const sorted = found.sort((a, b) => b.to - b.from - (a.to - a.from) || rank[a.is] - rank[b.is]);
  const kept: Claim[] = [];
  for (const claim of sorted) {
    // Two answers with one value share its place.
    const isFree = kept.every((other) => !overlaps(claim, other) || (claim.is === "value" && other.is === "value" && claim.from === other.from && claim.to === other.to));
    if (isFree) kept.push(claim);
  }
  return kept;
}

const blank = (text: string, spans: readonly Span[]) => spans.reduce((rest, { from, to }) => rest.slice(0, from) + "\u0001".repeat(to - from) + rest.slice(to), text);

function isValue(said: Said, { kind, unit, values }: SubmissionItem): boolean {
  const value = values[0] ?? "";
  if (kind === "date") return said.kind === "date" && said.dates.includes(value);
  if (kind === "yes-no") return said.kind === "yes-no" && said.yes === (value === "Yes");
  if (kind !== "number") return false;
  const wanted = Number(value);
  if (said.kind === "yes-no") return wanted === 0 && !said.yes;
  if (said.kind !== "number" || !said.numbers.some((number) => Math.abs(number - wanted) < 1e-6)) return false;
  if (unit === "plain") return said.unit !== "percent";
  return said.unit === null || said.unit === unit;
}

const isVocabulary = (word: string, { match, isTableWord, items }: Index) =>
  match(word).length > 0 ||
  isTableWord(word) ||
  STOP_WORDS.has(word) ||
  PLAIN_WORDS.some((other) => sameWord(word, other)) ||
  Object.values(SHORT_FORMS).some((form) => form.split(" ").includes(word)) ||
  items.some(({ item }) => item.values.some((value) => value.toLowerCase().includes(word)));

// True for two words with a capital letter that Assist does not know, such as the name of a person, and for an email.
function hasUnknownName(rest: string, index: Index): boolean {
  if (/[^\s\u0001]+@[^\s\u0001]+/u.test(rest)) return true;
  const pairs = rest.matchAll(/(?<![\p{L}\p{N}])(?=(\p{Lu}[\p{Ll}']+)\s+(\p{Lu}[\p{Ll}']+))/gu);
  return [...pairs].some((match) => !isVocabulary(match[1]!.toLowerCase(), index) && !isVocabulary(match[2]!.toLowerCase(), index));
}

type Read = { states: Map<string, ProofState>; extras: Extra[]; rowMarks: Set<number> };

// Read one statement. context is the head and the question cells beside a cell of a table. title is the title of the block. It
// helps only when the statement has no word of the question, because it is often the name of a table. rows are the numbers that can name a
// row at this place.
function readStatement({ text: raw, ids }: Statement, context: string, index: Index, rows: ReadonlySet<number> = new Set(), title = ""): Read {
  const text = normal(raw);
  const declared = ids.flatMap((id) => index.byId.get(id) ?? []);
  const claims = claimsOf(text, declared, index.loud);
  const rest = blank(text, claims);
  const said = saidValues(rest);
  const rowMarks = new Set<number>();

  // The numbers of a question that the text gives in other words, such as "claims in 5 years". Each one counts one time.
  const labelNumbers = declared.flatMap((one) => one.labelNumbers);
  const isOwn = (value: Said) => declared.some(({ item }) => isValue(value, item));
  const foreign = said.filter((value) => {
    if (value.kind === "number") {
      const row = value.numbers.find((number) => rows.has(number));
      const before = wordsOf(text.slice(0, value.from)).at(-1);
      if (row !== undefined && (declared.length === 0 || (before !== undefined && declared.some(({ table }) => table.some((word) => sameWord(word, before)))))) {
        rowMarks.add(row);
        return false;
      }
    }
    if (isOwn(value)) return false;
    const at = value.kind === "number" ? labelNumbers.findIndex((number) => value.numbers.includes(number)) : -1;
    if (at >= 0) labelNumbers.splice(at, 1);
    return at < 0;
  });

  const placesOf = ({ item, values }: Known): Span[] => {
    if (item.kind !== "text") {
      // "One" is a number only for an answer of 1.
      const one = item.kind === "number" && Number(item.values[0]) === 1 ? [...rest.matchAll(/(?<![\p{L}\p{N}])one(?![\p{L}\p{N}])/giu)].map((match) => ({ from: match.index, to: match.index + 3 })) : [];
      return [...said.filter((value) => isValue(value, item)), ...one];
    }
    // Each part must be there, in order.
    let from = -1;
    const parts = values.map((_, part) => {
      const place = claims.filter((claim) => claim.is === "value" && claim.id === item.id && claim.part === part && claim.from > from).sort((a, b) => a.from - b.from)[0];
      if (place) from = place.from;
      return place;
    });
    return parts.every((place) => place !== undefined) ? parts : [];
  };
  const places = new Map(declared.map((one) => [one, placesOf(one)]));
  const valueSpans = [...places.values()].flat();
  const cueText = blank(text, valueSpans);

  // The place of each answer. A text with parts has one place, from its first part to its last one.
  const spansOf = (one: Known): Span[] => {
    const own = places.get(one)!;
    return one.item.kind === "text" && own.length > 0 ? [{ from: Math.min(...own.map((span) => span.from)), to: Math.max(...own.map((span) => span.to)) }] : own;
  };

  // True when the words of a part of the text name the question of this answer, and no other question as well.
  const isClear = (one: Known, part: string): boolean => {
    const { item } = one;
    let near = `${context} ${part}`;
    let fit = index.fit(wordsOf(near));
    if (!fit.scores.has(one)) {
      near = `${title} ${near}`;
      fit = index.fit(wordsOf(near));
    }
    const hasLabelOf = (other: Known) => labelPlace(other, folded(normal(near))) !== null;
    const score = fit.scores.get(one);
    if (score === undefined) return one.words.length === 0 && hasLabelOf(one);
    // A word of the text that this question has, and the other one does not have.
    const hasOwnWord = (other: Known) => one.words.some((word) => fit.found.has(word) && !index.match(word).some((same) => other.words.includes(same)));
    for (const [other, otherScore] of fit.scores) {
      if (otherScore[0] < score[0] - TINY || other.item.kind !== item.kind || other === one) continue;
      if (other.item.row !== null && other.item.row.table === item.row?.table && other.item.row.number !== item.row.number) continue;
      const difference = compare(otherScore, score);
      if (difference < 0) continue;
      // Two questions can differ in a number or a small word only. Then the whole label must be there.
      if (difference === 0 && hasLabelOf(one) && !hasLabelOf(other)) continue;
      if (other.valueKey === one.valueKey) {
        if (!hasOwnWord(other)) return false;
      } else if (difference > 0 || item.kind !== "text" || item.options.length > 0) return false;
      // A free text, such as a name, says enough about itself when two questions fit it as well.
    }
    return true;
  };

  // The answers of one kind that a statement gives with each value before its question, such as "£500 excess, £900 stock". It
  // counts only when no question stands before the first value, and when each value has its own question after it.
  const kindsBefore = new Set<ItemKind>();
  // The kinds whose first value has no question before it. The question before a later value can then belong to an earlier one.
  const kindsOpen = new Set<ItemKind>();
  for (const kind of new Set(declared.map(({ item }) => item.kind))) {
    const given = declared.filter((one) => one.item.kind === kind && places.get(one)!.length > 0);
    if (new Set(given.map(({ valueKey }) => valueKey)).size < 2) continue;
    const spans = given.flatMap((one) => spansOf(one).map((span) => ({ one, ...span })));
    const starts = [...new Set(spans.map(({ from }) => from))].sort((a, b) => a - b);
    const first = index.fit(wordsOf(`${context} ${cueText.slice(0, starts[0])}`));
    if (given.some((one) => first.scores.has(one))) continue;
    kindsOpen.add(kind);
    const clear = spans.filter(({ one, from, to }) => isClear(one, cueText.slice(to, Math.max(to, starts.find((start) => start > from) ?? cueText.length))));
    if (starts.every((start) => clear.some(({ from }) => from === start)) && given.every((one) => clear.some((span) => span.one === one))) kindsBefore.add(kind);
  }

  // A word directly beside the value that changes it.
  const isChanged = ({ words, item }: Known, { from, to }: Span): boolean => {
    const before = CHANGES_BEFORE.exec(text.slice(0, from))?.[1];
    // "Cover from 1 February 2026" and "trading from 1985" give a point in time.
    const isTime = item.kind === "date" || /^(?:1[89]|20)\d\d$/.test(text.slice(from, to));
    const found = [before?.toLowerCase() === "from" && isTime ? undefined : before, CHANGES_AFTER.exec(text.slice(to))?.[1], item.kind === "text" || item.kind === "yes-no" ? PAST_AFTER.exec(text.slice(to))?.[1] : undefined];
    return found.some((change) => change !== undefined && !wordsOf(change).some((word) => words.some((own) => sameWord(own, word))) && !isInLabel(from, change));
  };
  // The word belongs to a label that stands directly before the value.
  const isInLabel = (from: number, change: string) => claims.some((claim) => claim.is === "label" && claim.to <= from && from - claim.to <= 3 && text.slice(claim.from, claim.to).toLowerCase().includes(change.toLowerCase()));

  // An unsure word that is not a word of the question.
  const isUnsure = ({ words }: Known) => [...rest.matchAll(IS_UNSURE)].some((match) => !wordsOf(match[0]).some((word) => words.some((own) => sameWord(own, word))));

  // The part of the text that speaks about a value that two answers share: the words before it, or the words after it to the
  // end of the clause when no clear question stands before the first value.
  const sharedParts = (one: Known, own: readonly Span[], sharing: readonly Known[], spans: readonly Span[]): string[] => {
    const first = cueText.slice(0, Math.min(...spans.map((span) => span.from)));
    if ([one, ...sharing].some((other) => isClear(other, first))) return own.map((place) => cueText.slice(Math.max(0, ...spans.filter((span) => span.to <= place.from).map((span) => span.to)), place.to));
    return own.map((place) => cueText.slice(place.to, Math.min(cueText.length, ...spans.filter((span) => span.from >= place.to).map((span) => span.from))).split(/[.;](?=\s|$)/u)[0]!);
  };

  const states = new Map<string, ProofState>();
  for (const one of declared) {
    const { item } = one;
    const own = spansOf(one);
    const hasOther = claims.some((claim) => claim.is === "other" && claim.id === item.id) || foreign.some(({ kind }) => kind === item.kind);
    // A "not" that no answer explains turns the statement around.
    const isNegated = foreign.some((value) => value.kind === "yes-no" && !value.yes);
    if (own.length === 0) {
      states.set(item.id, hasOther ? "wrong" : "missing");
      continue;
    }
    // Two values of one kind: the question of each one stands before its value, and after the value before it.
    const sameKind = declared.filter((other) => other.item.kind === item.kind);
    const spans = sameKind.flatMap(spansOf);
    const isMixed = sameKind.some((other) => other.valueKey !== one.valueKey && places.get(other)!.length > 0);
    const segments = own.map((place) => cueText.slice(Math.max(0, ...spans.filter((span) => span.to <= place.from).map((span) => span.to)), place.to));
    const sharing = isMixed ? [] : sameKind.filter((other) => other !== one);
    const isNamed =
      kindsBefore.has(item.kind) ||
      (!isMixed && (sharing.length === 0 ? [cueText] : sharedParts(one, own, sharing, spans)).some((part) => isClear(one, part))) || ((!kindsOpen.has(item.kind) || (item.kind === "text" && item.options.length === 0)) && segments.some((part) => isClear(one, part)));
    if (hasOther || isNegated) states.set(item.id, isNamed ? "against" : "unclear");
    else states.set(item.id, isNamed && !isUnsure(one) && !own.some((place) => isChanged(one, place)) ? "held" : "unclear");
  }

  // The values that no named answer explains, and the question that each one speaks about.
  const isPlain = foreign.length === 0 && declared.length === 0 && rest.trim() === "";
  const fit = isPlain ? null : index.fit(wordsOf(`${title} ${context} ${text}`));
  const about = (kind: ItemKind): string | null => {
    let best: [Known, Score] | null = null;
    for (const [one, score] of fit?.scores ?? []) if (one.item.kind === kind && !ids.includes(one.item.id) && (best === null || compare(score, best[1]) > 0)) best = [one, score];
    return best?.[0].item.id ?? null;
  };
  const extras: Extra[] = [];
  const kinds = new Set(foreign.map(({ kind }) => kind).filter((kind) => !declared.some(({ item }) => item.kind === kind)));
  for (const kind of kinds) extras.push({ text: raw, id: about(kind) });
  const lowerRest = folded(rest);
  for (const one of index.withOptions) {
    if (ids.includes(one.item.id) || (fit?.scores.get(one)?.[1] ?? 0) < 0.5) continue;
    if (otherOptions(one, lowerRest).length > 0 && !one.values.some((find) => find(lowerRest).length > 0)) extras.push({ text: raw, id: one.item.id });
  }
  // The text of another answer, which this statement does not name.
  const isStrange = ({ item, whole }: Known) => !ids.includes(item.id) && wholePlaces(rest, whole!).length > 0;
  if (extras.length === 0 && (hasUnknownName(rest, index) || index.named.some(isStrange))) extras.push({ text: raw, id: null });
  return { states, extras: extras.filter((extra, index) => extras.findIndex(({ id }) => id === extra.id) === index), rowMarks };
}

// Prove the blocks of one section. own are the answers of the section, and all are those of the whole document.
export function proveSection(blocks: readonly SectionBlock[], own: readonly SubmissionItem[], all: readonly SubmissionItem[]): SectionProof {
  const index = indexOf(all);
  const { byId } = index;
  const found = new Map<string, ProofState[]>();
  const extras: Extra[] = [];
  const add = (id: string, state: ProofState) => found.set(id, [...(found.get(id) ?? []), state]);

  // The answers of a row need a place that names the row, or a place that has the whole row.
  const checkRow = (ids: readonly string[], marks: ReadonlySet<number>) => {
    const inRows = [...new Set(ids)].map((id) => byId.get(id)!.item).filter(({ row }) => row !== null);
    const keys = new Set(inRows.map(rowKey));
    for (const { id, row } of inRows) {
      const isWhole = keys.size === 1 && inRows.length === index.rowSizes.get(rowKey(inRows[0]!)!);
      const isNamed = keys.size === 1 && marks.has(row!.number) && marks.size === 1;
      if (keys.size > 1 || !(isWhole || isNamed || !index.tablesWithRows.has(row!.table))) add(id, "row");
    }
  };

  for (const block of blocks) {
    const statements = block.kind === "table" ? block.rows.flat() : block.statements;
    const rows = new Set(statements.flatMap(({ ids }) => ids.flatMap((id) => byId.get(id)?.item.row?.number ?? [])));
    // A title or a head can name a row or a question, but it states no answer.
    const label = (text: string, numbers: ReadonlySet<number>) => {
      const read = readStatement({ text, ids: [] }, "", index, numbers);
      extras.push(...read.extras);
      return read.rowMarks;
    };
    const titleMarks = block.title === null ? new Set<number>() : label(block.title, new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, ...rows].filter(() => rows.size > 0)));
    const take = (read: Read) => {
      read.states.forEach((state, id) => add(id, state));
      extras.push(...read.extras);
    };
    if (block.kind !== "table") {
      for (const statement of block.statements) {
        const read = readStatement(statement, "", index, rows, block.title ?? "");
        take(read);
        if (statement.ids.length === 0 && read.extras.length === 0) extras.push({ text: statement.text, id: null });
        checkRow(statement.ids, new Set([...titleMarks, ...read.rowMarks]));
      }
      continue;
    }
    for (const head of block.head) label(head, new Set());
    for (const row of block.rows) {
      const ids = row.flatMap((cell) => cell.ids);
      const numbers = new Set(ids.flatMap((id) => byId.get(id)?.item.row?.number ?? []));
      const names = row.filter((cell) => cell.ids.length === 0 && cell.text !== "");
      const marks = new Set(titleMarks);
      for (const { text } of names) {
        const read = readStatement({ text, ids: [] }, "", index, numbers);
        extras.push(...read.extras);
        read.rowMarks.forEach((mark) => marks.add(mark));
        const words = wordsOf(text);
        const isName = read.rowMarks.size > 0 || ids.some((id) => index.fit(words).scores.has(byId.get(id)!) || byId.get(id)!.table.some((one) => words.some((word) => sameWord(word, one))));
        if (!isName && read.extras.length === 0) extras.push({ text, id: null });
      }
      row.forEach((cell, at) => {
        if (cell.ids.length > 0) take(readStatement(cell, [block.head[at] ?? "", ...names.map(({ text }) => text)].join(" "), index, numbers, block.title ?? ""));
      });
      checkRow(ids, marks);
    }
  }

  const against = new Set(extras.map(({ id }) => id));
  const stateOf = (id: string): ProofState => {
    const states = found.get(id) ?? [];
    const has = (state: ProofState) => states.includes(state);
    if (has("against") || (has("held") && (has("wrong") || has("missing") || against.has(id)))) return "against";
    if (has("row")) return "row";
    if (has("held")) return "held";
    return has("wrong") ? "wrong" : has("unclear") ? "unclear" : "missing";
  };
  return { answers: own.map(({ id }) => ({ id, state: stateOf(id) })), extras };
}

export const isProven = ({ answers, extras }: SectionProof): boolean => extras.length === 0 && answers.every(({ state }) => state === "held");
