import { IMAGE_MARK } from "../ingest/convert-marks";
import { isCommonWord } from "./common-words";
import { findDocumentForms, type FormKind } from "./document-forms";
import { fold, OTHER } from "./fold";

// The personal data of a document (slice 13 Task 42). Spec: docs/specs/doing/slice-13-chat-and-generation.md, "Removal of
// personal data", points 1 and 2.
// Code finds the values with a fixed shape. The model lists names, companies, addresses, and other text that identifies
// someone, and it quotes each one. Code finds each place of a quote, and refuses a quote that is not in the text.
// A document can go to the model in parts. A value in the list is no proof that the list has each value.

export const MODEL_KINDS = ["Person", "Company", "Address", "Other"] as const;
export type ModelKind = (typeof MODEL_KINDS)[number];
export type ModelItem = { kind: ModelKind; quote: string };
export type PersonalKind = FormKind | ModelKind;

// text is the first place as the document writes it. A place of a person can have a title that another place does not have. Places of two values can overlap, such as an address and its postcode.
// So a step that replaces values must take the longest place first.
export type Place = { start: number; end: number };
export type PersonalValue = { kind: PersonalKind; by: "code" | "model"; text: string; places: Place[] };

// One part of the document for one call. The lines count from 1.
export type DocumentPart = { number: number; start: number; end: number; fromLine: number; toLine: number };

// The most characters of one part. Measured on 2026-12-25 (docs/model-results.md, pnpm eval:personal --part-chars): parts of
// 8,000 and the whole document in one part both missed no name, and with parts a person waits half as long, because the parts
// run at the same time. A failed part also does not lose the other parts. The size must be more than 4 times OVERLAP_CHARS.
export const PART_CHARS = 8000;
// Two parts share this many characters or more, so that a name or an address at the edge is whole in one of them.
export const OVERLAP_CHARS = 400;

const isLowHalf = (text: string, at: number) => at > 0 && at < text.length && /[\udc00-\udfff]/.test(text[at]!) && /[\ud800-\udbff]/.test(text[at - 1]!);

// The end of a part: after an empty line, else after a line, else after a space, in the second half of the part.
function endOf(text: string, start: number, size: number): number {
  const last = start + size;
  if (last >= text.length) return text.length;
  const half = text.slice(start + size / 2, last);
  for (const mark of [/\n[ \t\r]*\n(?![\s\S]*\n[ \t\r]*\n)/, /\n(?![\s\S]*\n)/, /\s(?!.*\s)/s]) {
    const match = mark.exec(half);
    if (match) return start + size / 2 + match.index + match[0].length;
  }
  return isLowHalf(text, last) ? last - 1 : last;
}

// The start of the next part: the start of the line of the overlap, when that line is short.
function startAfter(text: string, end: number): number {
  const at = end - OVERLAP_CHARS;
  const line = text.lastIndexOf("\n", at - 1) + 1;
  if (at - line <= OVERLAP_CHARS) return line;
  return isLowHalf(text, at) ? at - 1 : at;
}

export function documentParts(text: string, size = PART_CHARS): DocumentPart[] {
  const parts: DocumentPart[] = [];
  let line = 1;
  let counted = 0;
  const lineAt = (at: number) => {
    // The next part starts before the end of this one, so the count can go back.
    const [from, to, step] = at >= counted ? [counted, at, 1] : [at, counted, -1];
    for (let index = text.indexOf("\n", from); index !== -1 && index < to; index = text.indexOf("\n", index + 1)) line += step;
    counted = at;
    return line;
  };
  for (let start = 0; ; start = startAfter(text, parts.at(-1)!.end)) {
    const end = endOf(text, start, size);
    parts.push({ number: parts.length + 1, start, end, fromLine: lineAt(start), toLine: lineAt(Math.max(start, end - 1)) });
    if (end === text.length) return parts;
  }
}

// True when the parts hold each character of the text.
export function partsCover(parts: readonly Pick<DocumentPart, "start" | "end">[], text: string): boolean {
  let covered = 0;
  for (const { start, end } of parts) {
    if (start > covered) return false;
    covered = Math.max(covered, end);
  }
  return parts.length > 0 && covered === text.length;
}

export function personalSchema(): Record<string, unknown> {
  const item = { type: "object", additionalProperties: false, required: ["kind", "quote"], properties: { kind: { type: "string", enum: [...MODEL_KINDS] }, quote: { type: "string" } } };
  return { type: "object", additionalProperties: false, required: ["items"], properties: { items: { type: "array", items: item } } };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

// The items of a reply of the model, or null when the reply has another form. An empty list is an answer.
export function parsePersonalItems(value: unknown): ModelItem[] | null {
  if (!isObject(value) || !hasOnly(value, ["items"]) || !Array.isArray(value.items)) return null;
  const items: ModelItem[] = [];
  for (const item of value.items as unknown[]) {
    if (!isObject(item) || !hasOnly(item, ["kind", "quote"])) return null;
    const kind = MODEL_KINDS.find((one) => one === item.kind);
    if (kind === undefined || typeof item.quote !== "string" || item.quote.trim() === "") return null;
    items.push({ kind, quote: item.quote });
  }
  return items;
}

// The text for the search of a quote: the simple form of fold.ts, with one space between words and with no mark of Markdown.
type Flat = { text: string; classes: number[]; upper: number[]; from: number[]; to: number[] };

function flatten(source: string): Flat {
  const folded = fold(source);
  const flat: Flat = { text: "", classes: [], upper: [], from: [], to: [] };
  const chars: string[] = [];
  for (let at = 0; at < folded.text.length; at += 1) {
    const char = folded.text[at]!;
    if (char === "*" || char === "`" || char === "\\" || (char === " " && chars.at(-1) === " ")) continue;
    chars.push(char);
    flat.classes.push(folded.classes[at]!);
    flat.upper.push(folded.upper[at]!);
    flat.from.push(folded.from[at]!);
    flat.to.push(folded.to[at]!);
  }
  flat.text = chars.join("");
  return flat;
}

// The text for a second search. A line can break a word with a hyphen, and a table puts "|" between the parts of a name. So
// this form has no hyphen in a word, no line end after such a hyphen, and a space for each "|".
function loosen(flat: Flat, source: string): Flat {
  const loose: Flat = { text: "", classes: [], upper: [], from: [], to: [] };
  const chars: string[] = [];
  for (let at = 0; at < flat.text.length; at += 1) {
    if (flat.text[at] === "-" && at > 0 && flat.classes[at - 1] !== OTHER) {
      // flatten() gives one space for a row of spaces and line ends, so read the row in the original text.
      if (flat.text[at + 1] === " " && /^\s*[\r\n]/.test(source.slice(flat.to[at]!, flat.to[at]! + 20))) at += 1;
      continue;
    }
    const char = flat.text[at] === "|" ? " " : flat.text[at]!;
    if (char === " " && chars.at(-1) === " ") continue;
    chars.push(char);
    loose.classes.push(flat.classes[at]!);
    loose.upper.push(flat.upper[at]!);
    loose.from.push(flat.from[at]!);
    loose.to.push(flat.to[at]!);
  }
  loose.text = chars.join("");
  return loose;
}

// The quote with no mark at its start and its end. Empty for a quote with fewer than two letters or digits.
function quoteText(quote: string): string {
  const { text } = flatten(quote);
  const bare = text.replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, "");
  return bare.replace(/[^\p{L}\d]/gu, "").length > 1 ? bare : "";
}

// A title directly before a name, also "Mr and Mrs". A title can show the sex of a person, so it goes with the name.
const TITLES = /(?<![\p{L}\d])(?:(?:mr|mrs|miss|ms|mx|dr|sir|dame|lord|lady|prof|professor|rev|reverend|captain|capt)\.? (?:(?:and|&) )?)+$/u;
// Before a name, these are also normal words, such as in "they miss Jane". So they need a capital letter.
const WORD_TITLES = /^(?:miss|lord|lady|sir|dame)/;

// The start of the title before the place, or the place itself.
function withTitle({ text, upper }: Flat, at: number): number {
  const title = TITLES.exec(text.slice(Math.max(0, at - 60), at))?.[0] ?? "";
  const start = at - title.length;
  return WORD_TITLES.test(title) && upper[start] === 0 ? at : start;
}

// Each place of the quote as whole words. The place of a person has the title too.
function placesOf(flat: Flat, quote: string, isPerson: boolean): { start: number; end: number }[] {
  const places: { start: number; end: number; isName: boolean }[] = [];
  for (let at = flat.text.indexOf(quote); at !== -1; at = flat.text.indexOf(quote, at + 1)) {
    const end = at + quote.length;
    const isWhole = (at === 0 || flat.classes[at - 1] === OTHER) && (end === flat.text.length || flat.classes[end] === OTHER);
    if (isWhole) places.push({ start: flat.from[isPerson ? withTitle(flat, at) : at]!, end: flat.to[end - 1]!, isName: flat.upper[at] === 1 });
  }
  // "May" is a name, and "may" is not. When the text has no capital letter, each place counts.
  const names = !quote.includes(" ") && isCommonWord(quote) ? places.filter(({ isName }) => isName) : [];
  return (names.length > 0 ? names : places).map(({ start, end }) => ({ start, end }));
}

// One letter, such as the "J" of a person in the notes of a call. A small letter, or a letter that a "-" or an apostrophe
// joins to a word, is no initial. "A" and "I" are also words, so they need a point after them.
const INITIAL = /^[^\p{L}\d]*(\p{L})[^\p{L}\d]*$/u;

function initialPlaces(flat: Flat, letter: string): { start: number; end: number }[] {
  const isApart = (at: number) => at < 0 || at >= flat.text.length || (flat.classes[at] === OTHER && !"-'".includes(flat.text[at]!));
  const places: { start: number; end: number }[] = [];
  for (let at = flat.text.indexOf(letter); at !== -1; at = flat.text.indexOf(letter, at + 1)) {
    if (flat.upper[at] === 0 || !isApart(at - 1) || !isApart(at + 1)) continue;
    if ("ai".includes(letter) && flat.text[at + 1] !== ".") continue;
    places.push({ start: flat.from[withTitle(flat, at)]!, end: flat.to[at]! });
  }
  return places;
}

// The values of code and of the model, in the order of the document. refused has each quote that is not in the text. The
// person must see it, because the model can have seen a value and copied it with a mistake.
export function findPersonal(text: string, items: readonly ModelItem[]): { values: PersonalValue[]; refused: ModelItem[]; listed: Place[][] } {
  const byId = new Map<string, PersonalValue>();
  const byCode = new Uint8Array(text.length);
  for (const { kind, start, end, id } of findDocumentForms(text)) {
    byCode.fill(1, start, end);
    const value = byId.get(id);
    if (value === undefined) byId.set(id, { kind, by: "code", text: text.slice(start, end), places: [{ start, end }] });
    else {
      value.places.push({ start, end });
      if (kind === "Date of birth") value.kind = kind;
    }
  }
  const flat = flatten(text);
  let loose: Flat | undefined;
  const search = ({ kind, quote: raw }: ModelItem, quote: string) => {
    const isPerson = kind === "Person";
    if (quote === "") {
      const letter = isPerson ? INITIAL.exec(flatten(raw).text)?.[1] : undefined;
      return letter === undefined ? [] : initialPlaces(flat, letter);
    }
    // The text can hold the whole name and the broken name. So both searches run, and a place counts one time.
    const places = placesOf(flat, quote, isPerson);
    const looseQuote = loosen(flatten(quote), quote).text.trim();
    const more = looseQuote === "" ? [] : placesOf((loose ??= loosen(flat, text)), looseQuote, isPerson);
    const isNew = (one: { start: number; end: number }) => !places.some(({ start, end }) => one.start < end && start < one.end);
    return [...places, ...more.filter(isNew)].sort((a, b) => a.start - b.start);
  };
  const refused = new Map<string, ModelItem>();
  const listed = new Map<string, Place[]>();
  const seen = new Set<string>();
  for (const item of items) {
    const quote = quoteText(item.quote);
    const id = `text:${quote || item.quote.trim()}`;
    if (byId.has(id)) continue;
    const places = search(item, quote);
    if (places.length > 0) listed.set(JSON.stringify(places), places);
    if (places.length === 0) refused.set(item.quote, item);
    // Another quote gave the same places, such as a name with its title.
    else if (seen.has(JSON.stringify(places))) continue;
    // Code already has the whole value, such as an email.
    else if (!places.every(({ start, end }) => !byCode.subarray(start, end).includes(0))) {
      byId.set(id, { kind: item.kind, by: "model", text: text.slice(places[0]!.start, places[0]!.end), places });
      seen.add(JSON.stringify(places));
    }
  }
  const values = [...byId.values()].sort((a, b) => a.places[0]!.start - b.places[0]!.start || b.places[0]!.end - a.places[0]!.end);
  return { values, refused: [...refused.values()], listed: [...listed.values()] };
}

// The number of image marks in the text, such as the "![]()" of a converted DOCX. Assist does not read what an image shows.
export function imageCount(text: string): number {
  return (text.match(IMAGE_MARK)?.length ?? 0) + (text.match(/<img\b/gi)?.length ?? 0);
}

// The size of a stretch. The warning about an empty or a short list looks at each stretch, so that a full list for the start
// of a document cannot hide that the model listed nothing in the rest.
export const STRETCH_CHARS = 8000;

export type Stretch = Pick<DocumentPart, "fromLine" | "toLine"> & { characters: number; listed: number };

// The stretches of these parts, with the number of different values of the model that have a place in each one. A value that
// only code found does not count, because it says nothing about the answer of the model.
// A limit: a listed value counts at each of its places. So the names in a header that each page repeats count in each stretch,
// and they can hide that the list stopped early.
export function stretchesOf(text: string, parts: readonly DocumentPart[], listed: readonly (readonly Place[])[]): Stretch[] {
  const all = parts.flatMap((part) =>
    documentParts(text.slice(part.start, part.end), STRETCH_CHARS).map((one) => ({ start: part.start + one.start, end: part.start + one.end, fromLine: part.fromLine + one.fromLine - 1, toLine: part.fromLine + one.toLine - 1 })),
  );
  return withWholeEnds(all).map(({ start: from, end: to, fromLine, toLine }) => {
    const isHere = ({ start, end }: Place) => start < to && from < end;
    return { fromLine, toLine, characters: to - from, listed: listed.filter((places) => places.some(isHere)).length };
  });
}

// A short end often has no value, so a warning about it alone says nothing. It joins the stretch before it, also when that
// stretch is in the part before. A gap, which is a part with no answer, keeps the two apart.
const MIN_LAST_CHARS = 1000;
type Range = Omit<DocumentPart, "number">;
function withWholeEnds(ranges: readonly Range[]): Range[] {
  const whole: Range[] = [];
  for (const range of ranges) {
    const before = whole.at(-1);
    if (before !== undefined && range.start <= before.end && range.end - before.end < MIN_LAST_CHARS) whole[whole.length - 1] = { ...before, end: range.end, toLine: range.toLine };
    else whole.push(range);
  }
  return whole;
}

type LineRange = Pick<DocumentPart, "fromLine" | "toLine">;

// The ranges in the order of the document, with the ranges that touch or overlap as one.
export function lineRanges(ranges: readonly LineRange[]): LineRange[] {
  const joined: LineRange[] = [];
  for (const { fromLine, toLine } of ranges) {
    const last = joined.at(-1);
    if (last !== undefined && fromLine <= last.toLine + 1) last.toLine = Math.max(last.toLine, toLine);
    else joined.push({ fromLine, toLine });
  }
  return joined;
}

// True for a stretch of some length where the model listed very few values: fewer than 3, or fewer than 1 for each 1,600
// characters. It can be correct, or the text can hold words that tell the model to list little. So the person reads the part.
export function isShortList(characters: number, listed: number): boolean {
  return characters >= 1000 && listed < Math.max(3, characters / 1600);
}

// True when each part has an answer, no quote was refused, each page was read, and the text has no image mark. It does not say that the list has each
// value, because code cannot prove that.
export function isListWhole({ answered, refused, unread, images }: { answered: readonly boolean[]; refused: number; unread: number; images: number }): boolean {
  return answered.length > 0 && answered.every(Boolean) && refused === 0 && unread === 0 && images === 0;
}
