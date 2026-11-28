import { isDerivation, type Derivation } from "./derived";

// The evidence contract of a submission mapping: facts, dispositions, and destinations.
// Spec: docs/specs/doing/slice-5-ingestion-and-quotes.md, "The evidence contract". The design comes from the
// experiment (ss-intent-assistant/src/case/mapping.ts). The code is new.

// One fact of the submission. The quote is the text that the fact comes from. A fact can quote its value in pieces
// (Task 9j): quoteParts then holds the pieces, and quote holds the pieces joined with QUOTE_PIECE_SEPARATOR, for the
// display and for the map-submission prompt. Code checks and marks the pieces, never the joined quote.
export type Fact = {
  id: string;
  topic: string;
  label: string;
  value: string;
  source: "submission";
  quote: string;
  quoteParts?: string[];
};

// The Client.* control types that Core reads to build the client (QA/BLL/CaseRecordCreationService.cs:1137-1194),
// without the "Client." prefix.
export const CLIENT_TYPES = [
  "CompanyName",
  "BusinessDescription",
  "Address",
  "AddressNoPostCode",
  "ContactName",
  "Phone",
  "MobilePhone",
  "Email",
  "EmailAndPassword",
  "DOB",
] as const;
export type ClientType = (typeof CLIENT_TYPES)[number];

// The cover dates of the request: InceptionDate and ExpiryDate (QA/Models/CaseRecordCreation/NewQuoteRequest.cs:10-20).
export const COVER_FIELDS = ["inceptionDate", "expiryDate"] as const;
export type CoverField = (typeof COVER_FIELDS)[number];

// Where a mapped value goes.
// - question: a question by its FormName.
// - part: one part of a composite question, such as "Surname" of a contact name (CRCS:539).
// - cell: a column of a table or multi-page, in one row from 0, with an optional composite part (CRCS:1259-1310).
// - client: the question of a Client.* type, with an optional part.
// - cover: a cover date.
export type Destination =
  | { kind: "question"; name: string }
  | { kind: "part"; name: string; part: string }
  | { kind: "cell"; table: string; column: string; row: number; part?: string }
  | { kind: "client"; type: ClientType; part?: string }
  | { kind: "cover"; field: CoverField };

// A mapped value is one text, or the parts of a composite question by suffix.
export type MappedValue = string | Readonly<Record<string, string>>;

export const STATES = ["mapped", "not mapped", "needs clarification", "not relevant", "replaced"] as const;
export type DispositionState = (typeof STATES)[number];

// The outcome of one fact.
export type Disposition =
  | { factId: string; state: "mapped"; destination: Destination; value: MappedValue; conversion?: string }
  | { factId: string; state: "not mapped"; reason: string }
  // destination is the question that the value belongs to, when the model knows it (Nic, 2026-11-27). conversion
  // names a calculation that code makes from the fact value, from a closed set (T9f, derived.ts).
  | { factId: string; state: "needs clarification"; question: string; destination?: Destination; conversion?: Derivation }
  | { factId: string; state: "not relevant"; reason: string }
  | { factId: string; state: "replaced"; reason: string; replacedBy: string };

export type Mapping = { facts: Fact[]; dispositions: Disposition[] };

export type ParseMappingResult = { ok: true; mapping: Mapping } | { ok: false; errors: string[] };

// Fold each run of white space to one space, and trim both ends. Case and punctuation stay.
export function foldWhiteSpace(text: string): string {
  return text.replace(/\s+/gu, " ").trim();
}

// The folds of the quote check (the evidence contract). Each fold folds white space as foldWhiteSpace does.
// - "old": white space only. Its text is the text of foldWhiteSpace.
// - "new": it also folds the marker of a markdown definition list to ": ", or to " " after a term that ends with "?".
// - "colon": as "new", but the marker after "?" also folds to ": ".
export type QuoteFold = "old" | "new" | "colon";

// The quote folds in the order that quoteMatcher and findQuote try them.
export const QUOTE_FOLDS: readonly QuoteFold[] = ["new", "colon", "old"];

// Fold the text, and give the offset in the text of each folded character. In a markdown definition list the term is
// on its own line, and the next line starts with ": " and the definition. The real E3 runs showed that the model
// quotes the pair as a reader sees it: "Term: definition" (2026-11-27), and after a question mark "Term? definition"
// (2026-11-27) or "Term?: definition" (run 6, 2026-11-28). So in the "new" and "colon" folds, a run of white space
// with a line break, then a colon and white space, folds to ": ", or to " " after a question mark in the "new" fold.
// A colon with no line break before it does not change, and a marker at the start of the text does not change.
export function foldQuoteText(text: string, fold: QuoteFold = "new"): { folded: string; offsets: number[] } {
  let folded = "";
  // The offset in the text of each folded character.
  const offsets: number[] = [];
  // The offset of the space to add before the next character that is not white space, or null for no space.
  let space: number | null = null;
  let index = 0;
  while (index < text.length) {
    if (!/\s/u.test(text[index]!)) {
      if (space !== null) {
        folded += " ";
        offsets.push(space);
        space = null;
      }
      folded += text[index];
      offsets.push(index);
      index += 1;
      continue;
    }
    let end = index;
    let lineBreak = false;
    while (end < text.length && /\s/u.test(text[end]!)) {
      if (text[end] === "\n") lineBreak = true;
      end += 1;
    }
    if (fold !== "old" && folded !== "" && lineBreak && text[end] === ":" && end + 1 < text.length && /\s/u.test(text[end + 1]!)) {
      if (fold === "colon" || !folded.endsWith("?")) {
        folded += ":";
        offsets.push(end);
      }
      // The white space after the colon adds the space.
      index = end + 1;
      space = null;
      continue;
    }
    space = folded === "" ? null : end - 1;
    index = end;
  }
  return { folded, offsets };
}

export function foldQuote(text: string, fold: QuoteFold = "new"): string {
  return foldQuoteText(text, fold).folded;
}

// The text between the pieces of a quote when code joins them.
export const QUOTE_PIECE_SEPARATOR = " … ";

// The most lines that the pieces of one quote can take, from the line of the start of the first piece to the line of
// the end of the last piece (Task 9j, Nic, 2026-11-28). In a PDF transcript in layout mode, a label can stand between
// the lines of its value, such as an address of five lines with its label after the second line. The window holds such
// a value with some room. A wider window lets the model join text from two places of the submission into one fact.
export const QUOTE_WINDOW_LINES = 8;

// The pieces of the quote of a fact: quoteParts, or the quote as one piece.
export function quotePieces(fact: { quote: string; quoteParts?: readonly string[] }): readonly string[] {
  return fact.quoteParts !== undefined && fact.quoteParts.length > 0 ? fact.quoteParts : [fact.quote];
}

// The quote and the quote pieces of a fact from a list of pieces. One piece gives no quoteParts.
export function quoteOfPieces(pieces: readonly string[]): { quote: string; quoteParts?: string[] } {
  return pieces.length > 1 ? { quote: pieces.join(QUOTE_PIECE_SEPARATOR), quoteParts: [...pieces] } : { quote: pieces[0] ?? "" };
}

// Where a quote piece is in the text: the offsets in the text and the line of its start, from 1.
export type PieceSpan = { start: number; end: number; line: number };

// The finder of quotes in the text. It gives the span of each piece of a quote, or null when the quote is not in the
// text. A quote is in the text when it matches under one of the folds: the quote and the text get the same fold, and
// all pieces use one fold. The old fold accepts "Term : definition" and "Term? : definition" (review R1). The new
// fold accepts "Term: definition" and "Term? definition". The colon fold accepts "Term?: definition" (E3 run 6, Nic,
// 2026-11-28). An empty quote or an empty piece never matches.
// One piece matches at any place in the text, as before Task 9j. Two or more pieces match only in the order of the
// list, and all within QUOTE_WINDOW_LINES. Each next piece starts on a later line than the line where the piece before
// it ends (review O1): pieces are for a label that stands between the lines of a value.
export function quoteFinder(text: string): (quote: string | readonly string[]) => PieceSpan[] | null {
  const folds = QUOTE_FOLDS.map((fold) => ({ fold, ...foldQuoteText(text, fold) }));
  // The offset of the start of each line, from line 1.
  const lineStarts = [0];
  for (let index = 0; index < text.length; index += 1) if (text[index] === "\n") lineStarts.push(index + 1);
  const lineOf = (offset: number): number => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (lineStarts[middle]! <= offset) low = middle;
      else high = middle - 1;
    }
    return low + 1;
  };
  // The first index of the folded text whose character is at or after the offset in the text.
  const foldedAt = (offsets: readonly number[], offset: number): number => {
    let low = 0;
    let high = offsets.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (offsets[middle]! < offset) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  return (quote) => {
    const pieces = typeof quote === "string" ? [quote] : quote;
    if (pieces.length === 0 || pieces.some((piece) => foldWhiteSpace(piece) === "")) return null;
    for (const { fold, folded, offsets } of folds) {
      const wanted = pieces.map((piece) => foldQuote(piece, fold));
      const span = (at: number, piece: string): PieceSpan => {
        const start = offsets[at]!;
        return { start, end: offsets[at + piece.length - 1]! + 1, line: lineOf(start) };
      };
      // The first place of each next piece at or after the last search start, from the last search (review O2). The
      // search start of a piece never goes back when the first piece moves on, so a place that is at or after the new
      // start is still the first place. Then the text is searched again only after that place, and each part of the
      // text is searched about once for each piece.
      const known = wanted.map(() => ({ from: -1, at: -1 }));
      const firstAt = (index: number, from: number): number => {
        const entry = known[index]!;
        if (entry.from === -1 || from < entry.from || (entry.at !== -1 && entry.at < from)) entry.at = folded.indexOf(wanted[index]!, from);
        entry.from = from;
        return entry.at;
      };
      // Each place of the first piece. For each place, each next piece takes its first place on a line after the piece
      // before it. That gives the smallest end for that start, so no other choice can fit the window when this one
      // does not.
      search: for (let at = folded.indexOf(wanted[0]!); at !== -1; at = folded.indexOf(wanted[0]!, at + 1)) {
        const spans = [span(at, wanted[0]!)];
        if (wanted.length === 1) return spans;
        // The last line that the window of this start holds.
        const lastLine = spans[0]!.line + QUOTE_WINDOW_LINES - 1;
        let end = at + wanted[0]!.length;
        for (let index = 1; index < wanted.length; index += 1) {
          // The next piece starts on the line after the end of the piece before it, or later.
          const endLine = lineOf(spans[index - 1]!.end - 1);
          const from = endLine < lineStarts.length ? Math.max(end, foldedAt(offsets, lineStarts[endLine]!)) : folded.length;
          const next = firstAt(index, from);
          // A missing piece after this place is also missing after each later place.
          if (next === -1) break search;
          const found = span(next, wanted[index]!);
          // A piece past the window of this start: try the next place of the first piece.
          if (lineOf(found.end - 1) > lastLine) continue search;
          spans.push(found);
          end = next + wanted[index]!.length;
        }
        return spans;
      }
    }
    return null;
  };
}

// The finder of the last submission text, for the review and the marks (review O3). Each call with the same text gives
// the same finder, so the text is folded once, not once for each fact.
let lastFinder: { text: string; find: (quote: string | readonly string[]) => PieceSpan[] | null } | null = null;

export function submissionFinder(text: string): (quote: string | readonly string[]) => PieceSpan[] | null {
  if (lastFinder === null || lastFinder.text !== text) lastFinder = { text, find: quoteFinder(text) };
  return lastFinder.find;
}

// The quote check of the extract step, checkMapping, and the E3 scorer: true when quoteFinder finds the quote, or each
// of its pieces, in the submission.
export function quoteMatcher(submission: string): (quote: string | readonly string[]) => boolean {
  const find = quoteFinder(submission);
  return (quote) => find(quote) !== null;
}

type Fields = Record<string, unknown>;

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/;

function isIdentifier(value: unknown): value is string {
  return typeof value === "string" && IDENTIFIER.test(value);
}

function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (list as readonly string[]).includes(value);
}

// The keys of the object, with each optional key that holds null or undefined left out.
// strict mode of response_format gives each optional field as null.
function presentKeys(value: Fields, optional: readonly string[]): string[] {
  return Object.keys(value).filter((key) => !(optional.includes(key) && (value[key] === null || value[key] === undefined)));
}

// True when the object has each required key, no other key, and only optional keys beside them.
export function hasExactKeys(value: Fields, required: readonly string[], optional: readonly string[] = []): boolean {
  const keys = presentKeys(value, optional);
  return required.every((key) => key in value && value[key] !== undefined) && keys.every((key) => required.includes(key) || optional.includes(key));
}

function optionalText(value: unknown): value is string | null | undefined {
  return value === null || value === undefined || isText(value);
}

function readDestination(value: unknown): Destination | null {
  if (!isObject(value)) return null;
  switch (value.kind) {
    case "question":
      return hasExactKeys(value, ["kind", "name"]) && isText(value.name) ? { kind: "question", name: value.name } : null;
    case "part":
      return hasExactKeys(value, ["kind", "name", "part"]) && isText(value.name) && isText(value.part) ? { kind: "part", name: value.name, part: value.part } : null;
    case "cell": {
      const { table, column, row, part } = value;
      if (!hasExactKeys(value, ["kind", "table", "column", "row"], ["part"]) || !isText(table) || !isText(column) || !optionalText(part)) return null;
      if (typeof row !== "number" || !Number.isSafeInteger(row) || row < 0) return null;
      return isText(part) ? { kind: "cell", table, column, row, part } : { kind: "cell", table, column, row };
    }
    case "client": {
      const { type, part } = value;
      if (!hasExactKeys(value, ["kind", "type"], ["part"]) || !isOneOf(CLIENT_TYPES, type) || !optionalText(part)) return null;
      return isText(part) ? { kind: "client", type, part } : { kind: "client", type };
    }
    case "cover":
      return hasExactKeys(value, ["kind", "field"]) && isOneOf(COVER_FIELDS, value.field) ? { kind: "cover", field: value.field } : null;
    default:
      return null;
  }
}

// True when the value is a destination of the contract, with no extra field.
export function isDestination(value: unknown): value is Destination {
  return readDestination(value) !== null;
}

// One part of a composite value in the list form of the strict schema (mapping-schema.ts): { part, value }, both
// required. The list form has no optional field, so strict mode cannot fill an unused part with null.
function readParts(list: readonly unknown[]): Record<string, string> | null {
  if (list.length === 0) return null;
  const parts: Record<string, string> = {};
  const seen = new Set<string>();
  for (const item of list) {
    if (!isObject(item) || !hasExactKeys(item, ["part", "value"]) || !isText(item.part) || typeof item.value !== "string") return null;
    // A repeated part, also in other case, would give one answer name two values.
    const key = item.part.toUpperCase();
    if (seen.has(key)) return null;
    seen.add(key);
    parts[item.part] = item.value;
  }
  return parts;
}

// A mapped value: one text, the list of parts that the model gives, or the object of parts that code builds (for
// example when it joins the units of a job). Each form gives the object of parts. A part of null is refused.
function readValue(value: unknown): MappedValue | null {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return readParts(value);
  if (!isObject(value)) return null;
  const entries = Object.entries(value);
  if (entries.length === 0 || !entries.every(([key, part]) => key !== "" && typeof part === "string")) return null;
  // The same check as the list form: a part repeated in other case would give one answer name two values.
  if (new Set(entries.map(([key]) => key.toUpperCase())).size !== entries.length) return null;
  return Object.fromEntries(entries) as Record<string, string>;
}

const FACT_KEYS = ["id", "topic", "label", "value", "source", "quote"] as const;

// A list of one or more texts, or null when the value is not such a list.
export function readQuoteParts(value: unknown): string[] | null {
  return Array.isArray(value) && value.length > 0 && value.every(isText) ? [...value] : null;
}

// The quote and the quote pieces of a fact as code reads them again. With no pieces, the quote alone. With pieces, two
// or more texts, and the quote must be the pieces joined with QUOTE_PIECE_SEPARATOR (review R1): code checks the
// pieces, but the quote goes to the review, to Clef, and to a calculation. Null for any other form.
export function readFactQuote(quote: unknown, quoteParts: unknown): { quote: string; quoteParts?: string[] } | null {
  if (!isText(quote)) return null;
  if (quoteParts === null || quoteParts === undefined) return { quote };
  const parts = readQuoteParts(quoteParts);
  if (parts === null || parts.length < 2 || quote !== parts.join(QUOTE_PIECE_SEPARATOR)) return null;
  return { quote, quoteParts: parts };
}

function readFact(value: unknown): Fact | null {
  if (!isObject(value) || !hasExactKeys(value, FACT_KEYS, ["quoteParts"])) return null;
  const { id, topic, label, source } = value;
  if (!isIdentifier(id) || !isText(topic) || !isText(label) || typeof value.value !== "string" || source !== "submission") return null;
  const quote = readFactQuote(value.quote, value.quoteParts);
  return quote === null ? null : { id, topic, label, value: value.value, source, ...quote };
}

export function readDisposition(value: unknown): Disposition | null {
  if (!isObject(value) || !isIdentifier(value.factId)) return null;
  const factId = value.factId;
  switch (value.state) {
    case "mapped": {
      if (!hasExactKeys(value, ["factId", "state", "destination", "value"], ["conversion"])) return null;
      const destination = readDestination(value.destination);
      const mapped = readValue(value.value);
      if (destination === null || mapped === null || !optionalText(value.conversion)) return null;
      return isText(value.conversion)
        ? { factId, state: "mapped", destination, value: mapped, conversion: value.conversion }
        : { factId, state: "mapped", destination, value: mapped };
    }
    case "not mapped":
    case "not relevant":
      return hasExactKeys(value, ["factId", "state", "reason"]) && isText(value.reason) ? { factId, state: value.state, reason: value.reason } : null;
    case "needs clarification": {
      if (!hasExactKeys(value, ["factId", "state", "question"], ["destination", "conversion"]) || !isText(value.question)) return null;
      // A calculation name outside the closed set refuses the disposition, as strict mode never gives one.
      if (value.conversion !== null && value.conversion !== undefined && !isDerivation(value.conversion)) return null;
      const conversion = isDerivation(value.conversion) ? { conversion: value.conversion } : {};
      if (value.destination === null || value.destination === undefined) return { factId, state: "needs clarification", question: value.question, ...conversion };
      const destination = readDestination(value.destination);
      return destination === null ? null : { factId, state: "needs clarification", question: value.question, destination, ...conversion };
    }
    case "replaced":
      return hasExactKeys(value, ["factId", "state", "reason", "replacedBy"]) && isText(value.reason) && isIdentifier(value.replacedBy)
        ? { factId, state: "replaced", reason: value.reason, replacedBy: value.replacedBy }
        : null;
    default:
      return null;
  }
}

// Read a mapping from the model's JSON. It is strict: an extra field, a missing field, an unknown state, or an
// unknown destination kind refuses the whole mapping, because a reply in strict mode never has one. It never throws.
// Each error names its place, such as "facts[1]".
export function parseMapping(json: unknown): ParseMappingResult {
  try {
    if (!isObject(json) || !hasExactKeys(json, ["facts", "dispositions"])) return { ok: false, errors: ["The mapping must have facts and dispositions, and no other field."] };
    if (!Array.isArray(json.facts) || !Array.isArray(json.dispositions)) return { ok: false, errors: ["facts and dispositions must be lists."] };
    const errors: string[] = [];
    const facts: Fact[] = [];
    const ids = new Set<string>();
    json.facts.forEach((item: unknown, index: number) => {
      const fact = readFact(item);
      if (fact === null) errors.push(`facts[${index}] is not a valid fact.`);
      else if (ids.has(fact.id)) errors.push(`facts[${index}] repeats the id of an earlier fact.`);
      else {
        ids.add(fact.id);
        facts.push(fact);
      }
    });
    const dispositions: Disposition[] = [];
    json.dispositions.forEach((item: unknown, index: number) => {
      const disposition = readDisposition(item);
      if (disposition === null) errors.push(`dispositions[${index}] is not a valid disposition.`);
      else dispositions.push(disposition);
    });
    return errors.length > 0 ? { ok: false, errors } : { ok: true, mapping: { facts, dispositions } };
  } catch {
    // A getter or a proxy in the input can throw. The parse still gives a result.
    return { ok: false, errors: ["The mapping could not be read."] };
  }
}
