import { provenConversion } from "../ingest/conversions";
import { fileSections, sectionAt } from "../ingest/file-bundle";
import { foldQuoteText, foldWhiteSpace, QUOTE_FOLDS, quoteLocator, quoteMatcher, quoteOfPieces, quotePieces, type Disposition, type Fact, type MappedValue, type Mapping, type PieceSpan } from "../ingest/facts";
import { tickAnswer } from "../ingest/tick-box";
import { fold, OTHER } from "./fold";
import { phoneDigits } from "./forms";
import { dateOf, writeDate } from "./made-up-values";
import { plainOf, type CleanCopy, type Edit } from "./replace";

// The real values of a mapping of a clean copy (slice 13 Task 44). The model gets the clean text only. Code then puts the
// real value back in each answer, from the edits of the copy. The model never does it.
// - The place of the quote decides. Line n of the copy is line n of the original, so the edits give the original text of a quote.
// - An answer is sure only when each word of it is one of these: a whole new value with one original in the quote, or text of the
//   quote that no edit covers. Or code proves it from that text (conversions.ts). Each other answer opens, because the model can
//   have taken it from a made-up value: "Mr" from a first name, an age from a moved date, or a region from a postcode. That
//   value can also be on another line than the quote.
// - One other answer stays: the quote has no made-up value, it holds the value of the fact, and the model changed that value, such
//   as "thatch" to "Yes". It opens too when the reason has a made-up value, or a number of one, that is not in the quote, or
//   names a kind of replaced data that the quote does not name, such as "postcode". It opens when it has a word of a new value too. An
//   answer that stays gets notOffered: if the check opens it because code cannot prove it, the decision has no value.
// - A Yes or a No beside a tick box of the quote is a reading of that box. The check proves its column (tick-column.ts).
// - An open answer gets notRestored and no value. No made-up value goes into it.

const NO_REASON = "The reason of the model has a made-up value, so Assist does not show it.";
const NO_CONVERSION = "The model changed the value. Its reason has a made-up value, so Assist does not show it.";
const FROM_ORIGINAL = "Assist took the value from the original text.";
const NOT_SHOWN = "[This text has a made-up value, so Assist does not show it.]";

type Token = { key: string; start: number; end: number };

function tokensOf(text: string): Token[] {
  const { text: folded, classes, from, to } = fold(text);
  const tokens: Token[] = [];
  for (let at = 0; at < folded.length; at += 1) {
    if (classes[at] === OTHER) continue;
    let end = at + 1;
    while (end < folded.length && classes[end] !== OTHER) end += 1;
    tokens.push({ key: folded.slice(at, end), start: from[at]!, end: to[end - 1]! });
    at = end;
  }
  return tokens;
}

// The token after the last one that gives plain, when the tokens from at give it whole. Else -1.
function matchAt(tokens: readonly Token[], at: number, plain: string): number {
  let joined = "";
  for (let next = at; next < tokens.length; next += 1) {
    joined += tokens[next]!.key;
    if (joined === plain) return next + 1;
    if (!plain.startsWith(joined)) return -1;
  }
  return -1;
}
const holds = (tokens: readonly Token[], plain: string) => tokens.some((_, at) => matchAt(tokens, at, plain) !== -1);

const WHOLE_DATE =
  /^\s*(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}(?:T00:00:00)?|\d{1,2}[-/. ]\d{1,2}[-/. ]\d{2,4}|\d{1,2}(?:st|nd|rd|th)?(?: of)?[- ][a-z]{3,9}\.?,?[- ]\d{2,4}|[a-z]{3,9}\.? \d{1,2}(?:st|nd|rd|th)?,? \d{4}|\d{6}|\d{8})\s*$/i;
const wholeDate = (text: string): string | undefined => (WHOLE_DATE.test(text) ? dateOf(text) : undefined);
const wholePhone = (text: string): string | undefined => (/^[+()\d\s./-]+$/.test(text) ? phoneDigits(text) : undefined);
// A value with one of these is not the text that a person reads.
const HAS_MARK = /[*`<>\\|\r\n]|&(?:#\w+|\w+);|%[0-9a-f]{2}/i;

// A tick box of a transcript, or a cell of a table with an X only.
const TICK_BOX = /\[[ xX]?\]|[✓✔☐☑☒]|\|\s*[xX]\s*(?=\||$)/u;

// The kinds of data that a clean copy replaces, as a reason names them. "Name" is not here, because "the fact names flood" is no
// name. In the saved E3 replies of clean copies, this list opens no answer (slice 13 Task 44).
const KIND_WORDS: ReadonlySet<string> = new Set("postcode postcodes address addresses age aged born birth dob title surname forename gender phone telephone mobile email".split(" "));
const kindWords = (text: string) => tokensOf(text.replace(/\bpost[ -]code/gi, "postcode")).flatMap(({ key }) => (KIND_WORDS.has(key) ? [key] : []));

// original is null when the edit gives no one value: an image, or a value in more than one piece.
type Made = { out: string; plain: string; original: string | null };
// loose: the text of the quote that no edit covers, in runs.
type Window = { made: Made[]; loose: string[]; isUnsure: boolean };

export type Restorer = {
  // changed: the ids of the facts whose value, or an answer of them, is not as the model wrote it.
  restore: (mapping: Mapping) => { mapping: Mapping; changed: ReadonlySet<string> };
  // The text with the original values, or a fixed text.
  shown: (text: string) => string;
  // The first made-up value in an answer. Undefined for none.
  madeUpIn: (answer: string) => string | undefined;
};

export function restorer(original: string, copy: Pick<CleanCopy, "text" | "edits">): Restorer {
  const { edits } = copy;
  // The place of each edit in the copy.
  let moved = 0;
  const placed = edits.map((edit) => {
    const start = edit.start + moved;
    moved += edit.out.length - (edit.end - edit.start);
    return { ...edit, at: start, to: start + edit.out.length };
  });
  type Placed = (typeof placed)[number];
  const isJoined = (one: Edit | undefined, two: Edit | undefined) =>
    one !== undefined && two !== undefined && one.key !== null && one.key === two.key && (one.out === "" || two.out === "") && !/[\p{L}\d]/u.test(original.slice(one.end, two.start));
  const madeOf = placed.map((edit, index): Made => {
    const text = original.slice(edit.start, edit.end);
    const isWhole = edit.key !== null && !HAS_MARK.test(text) && !isJoined(placed[index - 1], edit) && !isJoined(edit, placed[index + 1]);
    return { out: edit.out, plain: plainOf(edit.out), original: isWhole ? foldWhiteSpace(text) : null };
  });

  const locate = quoteLocator(copy.text);
  const isInOriginal = quoteMatcher(original);
  const folds = new Map(QUOTE_FOLDS.map((name) => [name, foldQuoteText(copy.text, name)]));
  const sections = fileSections(original);
  const lineStarts = [0, ...[...original.matchAll(/\n/g)].map(({ index }) => index + 1)];
  const lineOf = (place: number) => {
    let low = 0;
    let high = lineStarts.length;
    while (low + 1 < high) {
      const middle = (low + high) >> 1;
      if (lineStarts[middle]! <= place) low = middle;
      else high = middle;
    }
    return low + 1;
  };

  // The edits of a part of the copy. An edit with no new text counts when it is inside, or when it is a piece of one that is.
  const editsIn = (start: number, end: number): number[] => {
    const inside = placed.flatMap(({ at, to }, index) => (at < end && to > start && at !== to ? [index] : at === to && at > start && at < end ? [index] : []));
    const all = new Set(inside);
    for (const index of inside) {
      for (let next = index + 1; isJoined(placed[next - 1], placed[next]); next += 1) all.add(next);
      for (let next = index - 1; isJoined(placed[next], placed[next + 1]); next -= 1) all.add(next);
    }
    return [...all].sort((a, b) => a - b);
  };
  // The place in the original of a place in the copy that no edit covers. isEnd: the end of a quote.
  const toOriginal = (place: number, isEnd: boolean): number => {
    let shift = 0;
    for (const edit of placed) {
      if (isEnd ? edit.at >= place : edit.at > place || (edit.at === place && edit.out !== "")) break;
      if (edit.to > place) break;
      shift += edit.end - edit.start - edit.out.length;
    }
    return place + shift;
  };
  const originalSpan = (start: number, end: number): { start: number; end: number; inside: number[] } => {
    const inside = editsIn(start, end);
    const first: Placed | undefined = placed[inside[0]!];
    const last: Placed | undefined = placed[inside.at(-1)!];
    const from = first !== undefined && first.at <= start ? first.start : toOriginal(start, false);
    const to = last !== undefined && last.to >= end ? last.end : toOriginal(end, true);
    return { start: from, end: Math.max(from, to), inside };
  };

  // True when the same quote stands at places with different originals.
  const isAmbiguous = (pieces: readonly string[]): boolean =>
    pieces.some((piece) => {
      for (const name of QUOTE_FOLDS) {
        const { folded, offsets } = folds.get(name)!;
        const wanted = foldQuoteText(piece, name).folded;
        if (wanted === "") continue;
        const found = new Set<string>();
        for (let at = folded.indexOf(wanted); at !== -1; at = folded.indexOf(wanted, at + 1)) {
          const end = at + wanted.length;
          if ((/[\p{L}\d]/u.test(folded[at - 1] ?? "") && /[\p{L}\d]/u.test(wanted[0]!)) || (/[\p{L}\d]/u.test(folded[end] ?? "") && /[\p{L}\d]/u.test(wanted.at(-1)!))) continue;
          const span = originalSpan(offsets[at]!, offsets[end - 1]! + 1);
          found.add(plainOf(original.slice(span.start, span.end)));
        }
        if (found.size > 0) return found.size > 1;
      }
      return false;
    });

  // Each new value of the document, for the search of an answer. A normal word of the original is no made-up value.
  const known = tokensOf(original);
  const knownWords = new Set(known.map(({ key }) => key));
  const isSmall = (plain: string) => plain.length < 3 || (/^\d+$/.test(plain) && plain.length < 6);
  const search = new Map<string, string>();
  const dates = new Map<string, string>();
  const phones = new Map<string, string>();
  for (const [index, { key, out }] of placed.entries()) {
    if (key === null || out === "") continue;
    const { plain } = madeOf[index]!;
    const date = wholeDate(out);
    if (date !== undefined) dates.set(date, out);
    const phone = wholePhone(out);
    if (phone !== undefined && phone.length > 8) phones.set(phone, out);
    // The first part of a made-up postcode or registration is a made-up value too.
    const words = tokensOf(out).map((token) => token.key);
    for (const one of [plain, ...(words.length > 1 ? words.filter((word) => /\d/.test(word) && /\p{L}/u.test(word)) : [])]) if (!isSmall(one) && !knownWords.has(one) && !search.has(one)) search.set(one, out);
  }
  for (const plain of [...search.keys()]) if (holds(known, plain)) search.delete(plain);
  const longest = Math.max(0, ...[...search.keys()].map((plain) => plain.length));
  const isOriginalDate = (date: string) => provenConversion("date", [original], date) !== null;
  const madeUpIn = (answer: string): string | undefined => {
    const date = wholeDate(answer);
    if (date !== undefined && dates.has(date) && !isOriginalDate(date)) return dates.get(date);
    const phone = wholePhone(answer);
    if (phone !== undefined && phones.has(phone)) return phones.get(phone);
    const tokens = tokensOf(answer);
    for (let at = 0; at < tokens.length; at += 1) {
      let joined = "";
      for (let next = at; next < tokens.length && joined.length <= longest; next += 1) {
        joined += tokens[next]!.key;
        const found = search.get(joined);
        if (found !== undefined) return found;
      }
    }
    return undefined;
  };

  // Put the originals of the window in a text. isProse: the text is not an answer, so other words can stay, and a short number is no
  // new value.
  function put(text: string, { made, loose, isUnsure }: Window, isProse: boolean): string | null {
    if (isProse && made.length === 0) return madeUpIn(text) === undefined ? text : null;
    if (isUnsure) return null;
    if (!isProse) {
      const date = wholeDate(text);
      if (date !== undefined) {
        const found = made.filter(({ out }) => wholeDate(out) === date);
        const isLoose = provenConversion("date", loose, date) !== null;
        if (found.length === 0 && isLoose) return text;
        // Six or eight digits can also be a plain number, so the search goes on.
        if (found.length > 0) {
          const [first] = found;
          const real = new Set(found.map((one) => (one.original === null ? undefined : wholeDate(one.original))));
          const [day] = real;
          if (isLoose || real.size !== 1 || day === undefined) return null;
          return first!.plain === plainOf(text) ? first!.original : writeDate(day, text);
        }
      }
      const phone = wholePhone(text);
      const found = phone === undefined ? [] : made.filter(({ out }) => wholePhone(out) === phone);
      if (found.length > 0 && phone!.length > 8) return new Set(found.map((one) => one.original)).size === 1 ? found[0]!.original : null;
    }
    const tokens = tokensOf(text);
    const looseTokens = loose.map(tokensOf);
    const isTaken = new Uint8Array(tokens.length);
    const changes: { start: number; end: number; out: string }[] = [];
    const plains = [...new Set(made.map(({ plain }) => plain))].filter((plain) => plain !== "" && !(isProse && isSmall(plain))).sort((a, b) => b.length - a.length);
    for (const plain of plains) {
      const same = made.filter((one) => one.plain === plain);
      for (let at = 0; at < tokens.length; at += 1) {
        const end = matchAt(tokens, at, plain);
        if (end === -1 || isTaken.subarray(at, end).includes(1)) continue;
        const written = text.slice(tokens[at]!.start, tokens[end - 1]!.end);
        const real = (same.find(({ out }) => out === written) ?? same[0]!).original;
        if (real === null || new Set(same.map((one) => plainOf(one.original ?? ""))).size > 1) return null;
        if (looseTokens.some((run) => holds(run, plain))) return null;
        isTaken.fill(1, at, end);
        changes.push({ start: tokens[at]!.start, end: tokens[end - 1]!.end, out: real });
        at = end - 1;
      }
    }
    if (!isProse && isTaken.includes(0) && !(changes.length === 0 && (["number", "percent", "text"] as const).some((kind) => provenConversion(kind, loose, text) !== null))) {
      const parts = new Set(made.flatMap(({ out }) => tokensOf(out)).map(({ key }) => key));
      for (let at = 0; at < tokens.length; at += 1) {
        if (isTaken[at] === 1) continue;
        let end = at + 1;
        while (end < tokens.length && isTaken[end] === 0) end += 1;
        const run = tokens.slice(at, end).map(({ key }) => key);
        // Digits must stand together in the quote, because two far numbers can give another number.
        const isThere = run.some((key) => /\d/.test(key)) ? looseTokens.some((all) => all.some((_, from) => run.every((key, index) => all[from + index]?.key === key))) : run.every((key) => looseTokens.some((all) => all.some((token) => token.key === key)));
        if (!isThere || run.some((key) => parts.has(key))) return null;
        at = end;
      }
    }
    changes.sort((a, b) => b.start - a.start);
    let result = text;
    for (const { start, end, out } of changes) result = result.slice(0, start) + out + result.slice(end);
    if (changes.length > 0) result = foldWhiteSpace(result);
    return madeUpIn(result) === undefined ? result : null;
  }

  // For a text with no quote: a new value counts only with one original in the whole document.
  const everywhere: Window = { made: madeOf.filter(({ out }) => out !== ""), loose: [], isUnsure: false };
  const prose = (text: string, window: Window): string | null => {
    return put(text, window, true) ?? put(text, everywhere, true);
  };
  function valueOf(value: MappedValue, window: Window): MappedValue | null {
    if (typeof value === "string") return put(value, window, false);
    const parts = Object.entries(value).map(([part, text]) => [part, text.trim() === "" ? text : put(text, window, false)] as const);
    return parts.some(([, text]) => text === null) ? null : (Object.fromEntries(parts) as Record<string, string>);
  }

  const madeNumbers = new Set(placed.flatMap(({ out }) => tokensOf(out)).flatMap(({ key }) => (/\d/.test(key) ? [key] : [])));
  // The words of the new values. madeUpIn leaves out a word of the original, and this search does not.
  const madeWords = new Set(placed.flatMap(({ out }) => tokensOf(out)).flatMap(({ key }) => (key.length > 2 && !/\d/.test(key) ? [key] : [])));
  // The answer of a quote with no made-up value, when the model changed the value of the fact. isNew: it has a number that is not
  // in the quote. Null when it, or its reason, has a made-up value.
  function changedValue(value: MappedValue, conversion: string | undefined, { loose }: Window): { value: MappedValue; isNew: boolean } | null {
    const text = typeof value === "string" ? value : Object.values(value).join(" ");
    const there = new Set(loose.flatMap(tokensOf).map(({ key }) => key));
    const isNew = tokensOf(text).some(({ key }) => /\d/.test(key) && !there.has(key));
    const isFromCopy = tokensOf(conversion ?? "").some(({ key }) => madeNumbers.has(key) && !there.has(key)) || tokensOf(text).some(({ key }) => madeWords.has(key) && !there.has(key));
    const kinds = new Set(loose.flatMap(kindWords));
    const isOfOtherData = kindWords(conversion ?? "").some((word) => !kinds.has(word));
    return isFromCopy || isOfOtherData || madeUpIn(text) !== undefined ? null : { value, isNew };
  }

  function restore(mapping: Mapping) {
    const changed = new Set<string>();
    const windows = new Map<string, { window: Window; isLost: boolean }>();
    const none: Window = { made: [], loose: [], isUnsure: false };
    const facts = mapping.facts.map((fact): Fact => {
      const pieces = quotePieces(fact);
      const location = locate(pieces);
      // The run checked each quote already, so this fact has no place in the review.
      if (location === null) {
        windows.set(fact.id, { window: none, isLost: true });
        changed.add(fact.id);
        return { ...fact, label: `Fact ${fact.id.replace(/\D/g, "")}`, value: "", quote: NOT_SHOWN, quoteParts: undefined };
      }
      const window: Window = { made: [], loose: [], isUnsure: false };
      const spans = location.spans.map((span): PieceSpan => {
        const { start, end, inside } = originalSpan(span.start, span.end);
        let at = span.start;
        for (const index of inside) {
          const edit = placed[index]!;
          if (edit.at > at) window.loose.push(copy.text.slice(at, edit.at));
          at = Math.max(at, edit.to);
          if (edit.out !== "") window.made.push(madeOf[index]!);
        }
        if (at < span.end) window.loose.push(copy.text.slice(at, span.end));
        const file = sections === null ? undefined : (sectionAt(sections, start)?.name ?? undefined);
        return { start, end, line: lineOf(start), ...(file === undefined ? {} : { file }) };
      });
      window.isUnsure = window.made.length > 0 && isAmbiguous(pieces);
      const real = spans.map(({ start, end }) => original.slice(start, end));
      const quote = quoteOfPieces(isInOriginal(real) ? real : [original.slice(spans[0]!.start, spans.at(-1)!.end)]);
      const isTick = window.made.length === 0 && tickAnswer(fact.value) !== null && window.loose.some((run) => TICK_BOX.test(run));
      const value = isTick ? fact.value : put(fact.value, window, false);
      windows.set(fact.id, { window, isLost: value === null });
      if (value !== fact.value) changed.add(fact.id);
      const label = prose(fact.label, window) ?? `Fact ${fact.id.replace(/\D/g, "")}`;
      return { id: fact.id, topic: fact.topic, source: fact.source, label, value: value ?? foldWhiteSpace(quote.quote), ...quote, place: { spans, places: location.places } };
    });
    const dispositions = mapping.dispositions.map((disposition): Disposition => {
      const own = windows.get(disposition.factId);
      if (own === undefined) return disposition;
      const { window, isLost } = own;
      switch (disposition.state) {
        case "mapped": {
          const { conversion, ...rest } = disposition;
          const isOutside = conversion !== undefined && madeUpIn(conversion) !== undefined && put(conversion, window, true) === null;
          const sure = isOutside ? null : valueOf(disposition.value, window);
          const other = isOutside || sure !== null || isLost || window.made.length > 0 ? null : changedValue(disposition.value, conversion, window);
          const value = sure ?? other?.value ?? null;
          const mark = other === null ? {} : { notOffered: other.isNew ? ("number" as const) : ("text" as const) };
          if (value === null || JSON.stringify(value) !== JSON.stringify(disposition.value)) changed.add(disposition.factId);
          if (value === null) return { ...rest, value: "", notRestored: true };
          const text = conversion === undefined ? undefined : (prose(conversion, window) ?? NO_CONVERSION);
          if (isLost) return { ...rest, value, conversion: text ?? FROM_ORIGINAL };
          return { ...rest, value, ...(text === undefined ? {} : { conversion: text }), ...mark };
        }
        case "needs clarification": {
          // The calculation of code would count from the quote, and not from a value.
          if (isLost && disposition.destination !== undefined) return { factId: disposition.factId, state: "mapped", destination: disposition.destination, value: "", notRestored: true };
          return { ...disposition, question: prose(disposition.question, window) ?? "The question of the model has a made-up value, so Assist does not show it." };
        }
        default:
          return { ...disposition, reason: prose(disposition.reason, window) ?? NO_REASON };
      }
    });
    return { mapping: { facts, dispositions }, changed };
  }

  return { restore, shown: (text) => (madeUpIn(text) !== undefined ? (put(text, everywhere, true) ?? NOT_SHOWN) : text), madeUpIn };
}
