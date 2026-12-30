import { QUOTE_FOLDS, foldQuoteText } from "../ingest/facts";

// The place in the specification of a quote that a model gave (slice 11 Task 34). A model copies the words of a rule, but it
// can write other signs. So the compare gives no weight to:
// - the kind of a quotation mark, an apostrophe, or a dash, and capital letters
// - the Markdown signs ** and \, and an HTML entity in the place of its sign
// - the white space, and the "|" between two cells
// - the commas in a number, so "£50000" is "£50,000"
// - quotation marks and one full stop at the ends of the quote.
// Each word, each number, their order, and each other sign must be the same, with nothing left out. The caller shows the
// text of the specification at the place, and never the quote.
//
// This compare is for a specification only. Data ingestion has its own compare (quoteFinder in facts.ts).

// The compared text, with the place in the source of each of its characters.
type Folded = { text: string; starts: number[]; ends: number[] };
type Place = { start: number; end: number };

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", pound: "£", euro: "€", ndash: "-", mdash: "-", minus: "-", lsquo: "'", rsquo: "'", ldquo: '"', rdquo: '"', hellip: "…", bull: "•", ge: "≥", le: "≤", times: "×" };
const ENTITY = /&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,6}));/iy;
// A backslash before a sign is Markdown.
const ESCAPE = /\\(?=[!-/:-@[-`{-~])/y;

function entityAt(text: string, at: number): { sign: string; length: number } | null {
  ENTITY.lastIndex = at;
  const found = ENTITY.exec(text);
  if (found === null) return null;
  const [all, decimal, hex, name] = found;
  if (name !== undefined) return Object.hasOwn(ENTITIES, name) ? { sign: ENTITIES[name]!, length: all.length } : null;
  const code = decimal === undefined ? Number.parseInt(hex!, 16) : Number(decimal);
  return code > 0 && code <= 0x10ffff ? { sign: String.fromCodePoint(code), length: all.length } : null;
}

const TAG = /<\/?(?:b|i|u|em|strong|sup|sub|span|p|mark|code)(?:\s[^<>]*)?>/gi;
// Signs that a backslash protects, as characters that no text has.
const HELD = 0xe000;
const EMPHASIS = /(?<![\p{L}\p{N}*_])(\*{1,3}|_{1,3})(?=[^\s*_])(.*?[^\s*_]|[^\s*_])\1(?![\p{L}\p{N}*_])/gu;

// The text of a cell or a sentence in one line, as a person reads it: with no Markdown sign and no HTML. "Grade II*" keeps its sign, because
// only two signs with words between them are Markdown.
export function withoutMarkup(text: string): string {
  return text
    .replace(/\\([!-/:-@[-`{-~])/g, (_, sign: string) => String.fromCharCode(HELD + sign.charCodeAt(0)))
    .replace(/<br\s*\/?>|\n/gi, " ")
    .replace(TAG, "")
    .replace(/!?\[([^\]]*)\]\([^()\s]*\)/g, "$1")
    .replace(/&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z]{2,6});/gi, (all) => entityAt(all, 0)?.sign ?? all)
    .replace(EMPHASIS, "$2")
    .replace(EMPHASIS, "$2")
    .replace(/(?<=[?.:])\*+$/, "")
    // A quote can start or end inside bold words.
    .replace(/(?<!\p{N})\*{2,}|\*{2,}(?!\p{N})/gu, "")
    .replace(/~~|`/g, "")
    .replace(/[\ue000-\ue07f]/g, (sign) => String.fromCharCode(sign.charCodeAt(0) - HELD))
    .replace(/\s+/g, " ")
    .trim();
}

const plainSign = (sign: string) => sign.replace(/[‘’‚‛]/, "'").replace(/[“”„‟]/, '"').replace(/[‐-―−]/, "-").replace(/[\s|]/, " ").toLowerCase();

function foldSigns(text: string): Folded {
  // A list, because a read of a growing text on each step makes a long specification very slow.
  const signs: string[] = [];
  const [starts, ends]: [number[], number[]] = [[], []];
  let at = 0;
  while (at < text.length) {
    ESCAPE.lastIndex = at;
    // "2**3" keeps its signs, because it must not become another number.
    const isBold = text.startsWith("**", at) && !/^\d\*\*\d/.test(text.slice(Math.max(at - 1, 0), at + 3));
    if (isBold || ESCAPE.test(text)) {
      at += isBold ? 2 : 1;
      continue;
    }
    const entity = entityAt(text, at);
    const source = entity?.sign ?? String.fromCodePoint(text.codePointAt(at)!);
    const end = at + (entity?.length ?? source.length);
    const sign = plainSign(source);
    if (sign !== " " || (signs.length > 0 && signs.at(-1) !== " ")) {
      signs.push(sign);
      for (let unit = 0; unit < sign.length; unit += 1) {
        starts.push(at);
        ends.push(end);
      }
    }
    at = end;
  }
  return { text: signs.join(""), starts, ends };
}

const THOUSANDS = /(?<![\d.,])\d{1,3}(?:,\d{3})+(?![\d]|,\d)/g;

function withoutCommas({ text, starts, ends }: Folded): Folded {
  const commas = new Set([...text.matchAll(THOUSANDS)].flatMap(({ 0: number, index }) => [...number].flatMap((sign, n) => (sign === "," ? [index + n] : []))));
  const isKept = (_: unknown, index: number) => !commas.has(index);
  return { text: text.split("").filter(isKept).join(""), starts: starts.filter(isKept), ends: ends.filter(isKept) };
}

const foldAll = (text: string) => withoutCommas(foldSigns(text));

// A whole word or a whole number: with its minus sign, its decimals, and its percent sign.
const WHOLE = /(?:(?<![\p{L}\p{N}])(?:-£?|\.)(?=\p{N}))?[\p{L}\p{N}]+(?:(?:(?<=\p{N})[.,](?=\p{N})|(?<=\p{L})'(?=\p{L}))[\p{L}\p{N}]+)*(?:(?<=\p{N}) ?%)?/gu;

// The places that are inside a whole word or number. A quote cannot start or end there.
function insideOf(text: string): Uint8Array {
  const inside = new Uint8Array(text.length + 1);
  for (const { 0: whole, index } of text.matchAll(WHOLE)) inside.fill(1, index + 1, index + whole.length);
  return inside;
}

const END_SIGNS = "\"' ";

// The quote without quotation marks at its ends and without one full stop. It reads each sign one time. A regular expression
// for the end is very slow for a quote with many of these signs.
function withoutEnds(quote: string): string {
  let start = 0;
  let end = quote.length;
  const trimEnd = () => {
    while (end > 0 && END_SIGNS.includes(quote[end - 1]!)) end -= 1;
  };
  while (start < end && END_SIGNS.includes(quote[start]!)) start += 1;
  trimEnd();
  if (quote[end - 1] === ".") end -= 1;
  trimEnd();
  return quote.slice(start, end);
}

// The compare of facts.ts for the white space and for the marker of a definition list, and then the compare of the signs.
function finderFor(text: string, fold: (typeof QUOTE_FOLDS)[number]): (quote: string) => Generator<Place> {
  const first = foldQuoteText(text, fold);
  const all = foldAll(first.folded);
  const inside = insideOf(all.text);
  return function* (quote) {
    const folded = foldAll(foldQuoteText(quote, fold).folded).text;
    const words = withoutEnds(folded);
    if (!/[\p{L}\p{N}]/u.test(words)) return;
    for (let at = all.text.indexOf(words); at !== -1; at = all.text.indexOf(words, at + 1)) {
      const end = at + words.length;
      if (inside[at] === 0 && inside[end] === 0) yield { start: first.offsets[all.starts[at]!]!, end: first.offsets[all.ends[end - 1]! - 1]! + 1 };
    }
  };
}

export const PAGE_LINES = /^[ \t]*Page[ \t]+\d+[ \t]*\r?$/gm;

// A sentence of a PDF can go on after the line "Page N". The second text has spaces in the place of each such line, so each other
// character keeps its place.
function findersOf(text: string) {
  const blank = text.replace(PAGE_LINES, (line) => " ".repeat(line.length));
  return (blank === text ? [text] : [text, blank]).flatMap((one) => QUOTE_FOLDS.map((fold) => finderFor(one, fold)));
}

// The first place of a quote, or null.
export function specQuoteFinder(text: string): (quote: string) => Place | null {
  const finders = findersOf(text);
  return (quote) => {
    for (const find of finders) for (const place of find(quote)) return place;
    return null;
  };
}

// Each place of a quote, in text order, by the first compare that finds one. The list is empty when there are more than most places, because
// such a quote names no place.
export function specQuotePlaces(text: string, most = Number.POSITIVE_INFINITY): (quote: string) => Place[] {
  const finders = findersOf(text);
  return (quote) => {
    for (const find of finders) {
      const places: Place[] = [];
      for (const place of find(quote)) {
        if (places.length === most) return [];
        places.push(place);
      }
      if (places.length > 0) return places;
    }
    return [];
  };
}
