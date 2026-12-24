import type { SectionBlock, Statement } from "./presentation";
import { saidValues, type Said } from "./said-values";
import { SHORT_FORMS } from "./short-forms";
import type { ItemKind, SubmissionItem } from "./submission-items";

// The proof of a made-up presentation (slice 13 Task 38). Code reads each statement and proves the answers that it names.
// The answers are the truth, and the names that the model gives are only a place to look.
//
// A statement holds an answer when all of these are true:
// 1. It has the value as a whole, in a form that a broker writes. The words of the question do not count as the value.
// 2. It has a word of the question, and no other question of the same kind fits its words as well.
// 3. It has no second value of the same kind, no other option of the question, and no "not".
// 4. For a row of a table, the reader can tell which row it is.
// Each other value in the text is an extra: no answer gives it. When code is not sure, the answer is not proven.
// Limits: code does not understand a sentence. After the right value, it finds a second free text when that text is an option of
// the question, the value of another answer, or a name. It does not find a value that is also a word of a question, such as
// "Flat", because such a word is normal in a sentence.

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
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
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

const EDGE = "(?<![\\p{L}\\p{N}]|\\d[.,])";
const END = "(?![\\p{L}\\p{N}]|[.,]\\d)";
const IS_NUMBER_CODE = /^\+?[\d ()-]{6,}$/;
const IS_POSTCODE = /^[a-z]{1,2}\d[a-z\d]? ?\d[a-z]{2}$/i;

function valuePattern(value: string): RegExp {
  const text = normal(value);
  const compact = [...text.replace(/[\s()-]/g, "")].map(escaped);
  const body = IS_NUMBER_CODE.test(text) ? compact.join("[ ()-]*") : IS_POSTCODE.test(text) ? compact.join(" ?") : escaped(text).replace(/ /g, "\\s+");
  return new RegExp(`${EDGE}${body}${END}`, "giu");
}

// What the proof needs of an answer, made one time for each answer.
// weights: 1 for a word of one question only, and less for each other question that has it.
type Known = { item: SubmissionItem; words: string[]; weights: ReadonlyMap<string, number>; label: RegExp | null; values: RegExp[]; table: string[]; valueKey: string };
function known(item: SubmissionItem): Known {
  const label = normal(item.label).replace(/[\s?:.]+$/, "");
  return {
    item,
    words: [...new Set(wordsOf(item.label))],
    weights: new Map(),
    label: label === "" ? null : new RegExp(`${EDGE}${escaped(label).replace(/ /g, "\\s+")}(?![\\p{L}\\p{N}])\\??`, "iu"),
    values: item.kind === "text" ? item.values.map(valuePattern) : [],
    table: item.row === null ? [] : wordsOf(item.row.table),
    valueKey: `${item.kind}|${item.values.join("|").toLowerCase()}`,
  };
}

// One proof runs for each section with the same answers, so the page keeps the last ones.
const cache = new WeakMap<object, Known[]>();
function knownAll(items: readonly SubmissionItem[]): Known[] {
  const old = cache.get(items);
  if (old) return old;
  const all = items.map(known);
  // The rows of one table have the same words. They count one time.
  const labels = [...new Map(all.map((one) => [one.words.join(" "), one.words])).values()];
  const weightOf = new Map<string, number>();
  for (const word of new Set(labels.flat())) weightOf.set(word, 1 / labels.filter((words) => words.some((other) => sameWord(word, other))).length);
  const made = all.map((one) => ({ ...one, weights: weightOf }));
  cache.set(items, made);
  return made;
}

type Span = { from: number; to: number };
type Claim = Span & ({ is: "label" } | { is: "value"; id: string; part: number } | { is: "other"; id: string });

const overlaps = (a: Span, b: Span) => a.from < b.to && b.from < a.to;

function otherOptions(item: SubmissionItem, text: string): Span[] {
  const lower = text.toLowerCase();
  const own = normal(item.values[0] ?? "").toLowerCase();
  return item.options.flatMap((option) => {
    const folded = normal(option).toLowerCase();
    if (folded.length < 2 || folded === own || PLAIN_OPTIONS.has(folded) || !lower.includes(folded)) return [];
    return [...text.matchAll(valuePattern(option))].map((match) => ({ from: match.index, to: match.index + match[0].length }));
  });
}

// The labels, the text values, and the other options in a text. The longest one wins a place, so an option of a label is not
// an answer, and "Flat" is not in "Flat felt".
function claimsOf(text: string, declared: readonly Known[], all: readonly Known[]): Claim[] {
  const found: Claim[] = [];
  const addLabel = ({ label }: Known) => {
    const match = label?.exec(text);
    if (match) found.push({ is: "label", from: match.index, to: match.index + match[0].length });
  };
  for (const one of declared) {
    addLabel(one);
    one.values.forEach((pattern, part) => {
      for (const match of text.matchAll(pattern)) found.push({ is: "value", id: one.item.id, part, from: match.index, to: match.index + match[0].length });
    });
    if (one.item.kind === "text") for (const span of otherOptions(one.item, text)) found.push({ is: "other", id: one.item.id, ...span });
  }
  // The label of another question matters only when it has a number or a "no" of its own.
  for (const one of all) if (!declared.includes(one) && saidValues(normal(one.item.label)).length > 0) addLabel(one);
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

// How well a text fits a question. A word that many questions have, such as "premises", says less than a rare one.
type Score = readonly [weight: number, share: number];
const scoreOf = ({ words, weights }: Known, text: readonly string[]): Score => {
  const found = words.filter((word) => text.some((other) => sameWord(word, other)));
  return [found.reduce((sum, word) => sum + (weights.get(word) ?? 1), 0), words.length === 0 ? 0 : found.length / words.length];
};
const compare = (a: Score, b: Score) => (Math.abs(a[0] - b[0]) > 1e-9 ? a[0] - b[0] : a[1] - b[1]);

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

const isVocabulary = (word: string, all: readonly Known[]) =>
  PLAIN_WORDS.some((other) => sameWord(word, other)) ||
  STOP_WORDS.has(word) ||
  Object.values(SHORT_FORMS).some((form) => form.split(" ").includes(word)) ||
  all.some(({ words, table, item }) => words.some((other) => sameWord(word, other)) || table.some((other) => sameWord(word, other)) || item.values.some((value) => value.toLowerCase().includes(word)));

// True for two words with a capital letter that Assist does not know, such as the name of a person, and for an email.
function hasUnknownName(rest: string, all: readonly Known[]): boolean {
  if (/[^\s\u0001]+@[^\s\u0001]+/u.test(rest)) return true;
  const pairs = rest.matchAll(/(?<![\p{L}\p{N}])(?=(\p{Lu}[\p{Ll}']+)\s+(\p{Lu}[\p{Ll}']+))/gu);
  return [...pairs].some((match) => !isVocabulary(match[1]!.toLowerCase(), all) && !isVocabulary(match[2]!.toLowerCase(), all));
}

type Read = { states: Map<string, ProofState>; extras: Extra[]; rowMarks: Set<number> };

// Read one statement. context is the head and the question cells beside a cell of a table. title is the title of the block. It
// helps only when the statement has no word of the question, because it is often the name of a table. rows are the numbers that can name a
// row at this place.
function readStatement({ text: raw, ids }: Statement, context: string, all: readonly Known[], rows: ReadonlySet<number> = new Set(), title = ""): Read {
  const text = normal(raw);
  const declared = all.filter(({ item }) => ids.includes(item.id));
  const claims = claimsOf(text, declared, all);
  const rest = blank(text, claims);
  const said = saidValues(rest);
  const rowMarks = new Set<number>();

  // The numbers of a question that the text gives in other words, such as "claims in 5 years". Each one counts one time.
  const labelNumbers = declared.flatMap(({ item }) => saidValues(normal(item.label)).flatMap((value) => (value.kind === "number" ? value.numbers : [])));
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

  const states = new Map<string, ProofState>();
  for (const one of declared) {
    const { item } = one;
    const own = places.get(one)!;
    const hasOther = claims.some((claim) => claim.is === "other" && claim.id === item.id) || foreign.some(({ kind }) => kind === item.kind);
    // A "not" that no answer explains turns the statement around.
    const isNegated = foreign.some((value) => value.kind === "yes-no" && !value.yes);
    if (own.length === 0) {
      states.set(item.id, hasOther ? "wrong" : "missing");
      continue;
    }
    // Two different values of one kind: the question of each one stands before its value, and after the value before it.
    const sameKind = declared.filter((other) => other.item.kind === item.kind).flatMap((other) => places.get(other)!);
    const isMixed = declared.some((other) => other.item.kind === item.kind && other.valueKey !== one.valueKey && places.get(other)!.length > 0);
    const from = Math.min(...own.map((span) => span.from));
    const parts = !isMixed
      ? [cueText]
      : item.kind === "text"
        ? [cueText.slice(Math.max(0, ...sameKind.filter((span) => span.to <= from).map((span) => span.to)), Math.max(...own.map((span) => span.to)))]
        : own.map((place) => cueText.slice(Math.max(0, ...sameKind.filter((span) => span.to <= place.from).map((span) => span.to)), place.to));
    const isClear = (part: string) => {
      const near = `${context} ${part}`;
      const nearWords = wordsOf(near);
      const cues = scoreOf(one, nearWords)[0] > 0 ? nearWords : wordsOf(`${title} ${near}`);
      const score = scoreOf(one, cues);
      const hasLabel = one.words.length === 0 && one.label !== null && one.label.test(normal(`${title} ${context} ${cueText}`));
      if (score[0] === 0 && !hasLabel) return false;
      return !all.some((other) => {
        if (other === one || other.item.kind !== item.kind || other.valueKey === one.valueKey) return false;
        if (other.item.row !== null && other.item.row.table === item.row?.table && other.item.row.number !== item.row.number) return false;
        const difference = compare(scoreOf(other, cues), score);
        // A free text, such as a name, says enough about itself when two questions fit it as well.
        return difference > 0 || (difference === 0 && score[0] > 0 && (item.kind !== "text" || item.options.length > 0));
      });
    };
    states.set(item.id, !parts.some(isClear) ? "unclear" : hasOther || isNegated ? "against" : "held");
  }

  // The values that no named answer explains, and the question that each one speaks about.
  const words = wordsOf(`${title} ${context} ${text}`);
  const about = (kind: ItemKind): string | null => {
    const scored = all.filter(({ item }) => item.kind === kind && !ids.includes(item.id)).map((one) => ({ one, score: scoreOf(one, words) }));
    const best = scored.sort((a, b) => compare(b.score, a.score))[0];
    return best && best.score[0] > 0 ? best.one.item.id : null;
  };
  const extras: Extra[] = [];
  const kinds = new Set(foreign.map(({ kind }) => kind).filter((kind) => !declared.some(({ item }) => item.kind === kind)));
  for (const kind of kinds) extras.push({ text: raw, id: about(kind) });
  for (const one of all) {
    if (one.item.options.length === 0 || ids.includes(one.item.id) || scoreOf(one, words)[1] < 0.5) continue;
    if (otherOptions(one.item, rest).length > 0 && !one.values.some((pattern) => rest.search(pattern) >= 0)) extras.push({ text: raw, id: one.item.id });
  }
  // The text of another answer, which this statement does not name. A value of question words only, such as "Shop", does not count.
  const isStrange = ({ item }: Known) => {
    const value = normal(item.values.join(" "));
    if (item.kind !== "text" || ids.includes(item.id) || value.length < 4 || PLAIN_OPTIONS.has(value.toLowerCase())) return false;
    if (wordsOf(value).every((word) => all.some((other) => other.words.some((one) => sameWord(word, one)) || other.table.some((one) => sameWord(word, one))))) return false;
    return new RegExp(valuePattern(value).source, "u").test(rest);
  };
  if (extras.length === 0 && (hasUnknownName(rest, all) || all.some(isStrange))) extras.push({ text: raw, id: null });
  return { states, extras: extras.filter((extra, index) => extras.findIndex(({ id }) => id === extra.id) === index), rowMarks };
}

// Prove the blocks of one section. own are the answers of the section, and all are those of the whole document.
export function proveSection(blocks: readonly SectionBlock[], own: readonly SubmissionItem[], all: readonly SubmissionItem[]): SectionProof {
  const items = knownAll(all);
  const byId = new Map(items.map((one) => [one.item.id, one]));
  const found = new Map<string, ProofState[]>();
  const extras: Extra[] = [];
  const add = (id: string, state: ProofState) => found.set(id, [...(found.get(id) ?? []), state]);
  const rowKey = ({ row }: SubmissionItem) => (row === null ? null : `${row.table}|${row.number}`);
  const rowSize = (key: string) => items.filter(({ item }) => rowKey(item) === key).length;
  const isOnlyRow = (table: string) => items.every(({ item }) => item.row === null || item.row.table !== table || item.row.number === 1);

  // The answers of a row need a place that names the row, or a place that has the whole row.
  const checkRow = (ids: readonly string[], marks: ReadonlySet<number>) => {
    const inRows = [...new Set(ids)].map((id) => byId.get(id)!.item).filter(({ row }) => row !== null);
    const keys = new Set(inRows.map(rowKey));
    for (const { id, row } of inRows) {
      const isWhole = keys.size === 1 && inRows.length === rowSize(rowKey(inRows[0]!)!);
      const isNamed = keys.size === 1 && marks.has(row!.number) && marks.size === 1;
      if (keys.size > 1 || !(isWhole || isNamed || isOnlyRow(row!.table))) add(id, "row");
    }
  };

  for (const block of blocks) {
    const statements = block.kind === "table" ? block.rows.flat() : block.statements;
    const rows = new Set(statements.flatMap(({ ids }) => ids.flatMap((id) => byId.get(id)?.item.row?.number ?? [])));
    // A title or a head can name a row or a question, but it states no answer.
    const label = (text: string, numbers: ReadonlySet<number>) => {
      const read = readStatement({ text, ids: [] }, "", items, numbers);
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
        const read = readStatement(statement, "", items, rows, block.title ?? "");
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
        const read = readStatement({ text, ids: [] }, "", items, numbers);
        extras.push(...read.extras);
        read.rowMarks.forEach((mark) => marks.add(mark));
        const words = wordsOf(text);
        const isName = read.rowMarks.size > 0 || ids.some((id) => scoreOf(byId.get(id)!, words)[0] > 0 || byId.get(id)!.table.some((one) => words.some((word) => sameWord(word, one))));
        if (!isName && read.extras.length === 0) extras.push({ text, id: null });
      }
      row.forEach((cell, index) => {
        if (cell.ids.length > 0) take(readStatement(cell, [block.head[index] ?? "", ...names.map(({ text }) => text)].join(" "), items, numbers, block.title ?? ""));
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
