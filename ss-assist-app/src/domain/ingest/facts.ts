import { isDerivation, type Derivation } from "./derived";
import { fileSections } from "./file-bundle";

// The evidence contract of a submission mapping: facts, dispositions, and destinations.
// Spec: docs/specs/doing/slice-5-ingestion-and-quotes.md, "The evidence contract". The design comes from the
// experiment (ss-intent-assistant/src/case/mapping.ts). The code is new.

// One fact of the submission. The quote is the text that the fact comes from. A fact can quote its value in pieces
// (Task 9j): quoteParts then holds the pieces, and quote holds the pieces joined with QUOTE_PIECE_SEPARATOR, for the
// display and for the map-submission prompt. Code checks and marks the pieces, never the joined quote.
// place is where the quote is in the submission, when code knows it already: a mapping of a clean copy (slice 13 Task 44). No
// model gives it.
export type Fact = {
  id: string;
  topic: string;
  label: string;
  value: string;
  source: "submission";
  quote: string;
  quoteParts?: string[];
  place?: QuoteLocation;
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

// The name of each cover date as the review shows it, when no question of the set takes the date (Task 9ad). The names
// follow the fields of the request.
export const COVER_FIELD_LABELS: Readonly<Record<CoverField, string>> = { inceptionDate: "Inception date", expiryDate: "Expiry date" };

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
  // notRestored: code could not put the real value back in an answer that came from a clean copy (slice 13 Task 44). value is
  // then "", and the person gives the answer. notOffered: the quote does not hold the answer, so it can come from a
  // made-up value. When code cannot prove it, the decision has no value. "number": the answer has a number that is not in the quote,
  // so an option opens too. "text": an option in words stays. No model gives these fields.
  | { factId: string; state: "mapped"; destination: Destination; value: MappedValue; conversion?: string; notRestored?: true; notOffered?: "number" | "text" }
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

// Where a quote piece is in the text: the offsets in the text and the line of its start, from 1. In the transcript of a
// bundle (Task 18f), file is the name of the file that holds the piece. The line stays global to the transcript.
export type PieceSpan = { start: number; end: number; line: number; file?: string };

// The finder of quotes in the text. It gives the span of each piece of a quote, or null when the quote is not in the
// text. A quote is in the text when it matches under one of the folds: the quote and the text get the same fold, and
// all pieces use one fold. The old fold accepts "Term : definition" and "Term? : definition" (review R1). The new
// fold accepts "Term: definition" and "Term? definition". The colon fold accepts "Term?: definition" (E3 run 6, Nic,
// 2026-11-28). An empty quote or an empty piece never matches.
// One piece matches at any place in the text, as before Task 9j. Two or more pieces match only in the order of the
// list, and all within QUOTE_WINDOW_LINES. Each next piece starts after the end of the piece before it, and either:
// - on a later line than the line where the piece before it ends (Task 9j: a label between the lines of a value), or
// - on the same line, with only white space between the two pieces (Task 9k: a tick box after its label). No white
//   space also counts: nothing is skipped. Or
// - on the same line, when a column gap separates the skipped text from both pieces (Task 9k: a table row that wraps).
//   A column gap is a tab, or 2 or more white-space characters of any mix, such as no-break spaces, in the original
//   text, right after the piece before and right before the next piece. A single space is no column gap, so
//   "Any convictions? No. Any claims? Yes" never gives the two questions one answer (review O1).
// A quote or a piece that is not in the text can still match by the wrapped-label fold (Task 9x, wrappedLabels): a value
// on the first line of a label that wraps, quoted after the whole label. Its span is from the start of the label to the
// end of the value. A next piece starts after the rest of the label.
// Consecutive pieces can also be one place of the wrapped-label fold: "A" and "B V" (Task 9ac), "A B" and "V", or "A",
// "B", and "V" (Task 9ah). Code proves the place as for one piece. Pieces before and after the place keep the rules above.
export function quoteFinder(text: string): (quote: string | readonly string[]) => PieceSpan[] | null {
  const locate = quoteLocator(text, false);
  return (quote) => locate(quote)?.spans ?? null;
}

// Where a quote is in the text: the spans of quoteFinder, and the count of places where the whole quote fits (Task 9m,
// sub-task 4). A quote of one piece counts each place of the piece. A quote in pieces counts the places of its first
// piece where the whole quote fits, but only when every piece occurs at more than one place. Else the count is 1. The
// spans are always those of the first place.
// A place counts only as a whole token: no letter or digit stands right before or after it (review O2). So "No" in
// "None" and "1" in "£100,000" do not count. The count never changes which quotes pass.
export type QuoteLocation = { spans: PieceSpan[]; places: number };

const WORD_CHARACTER = /[\p{L}\p{N}]/u;

// True for a letter or a digit. An ASCII character takes the fast path, because the finder checks each place.
function wordCharacter(char: string | undefined): boolean {
  if (char === undefined) return false;
  const code = char.charCodeAt(0);
  if (code < 128) return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
  return WORD_CHARACTER.test(char);
}

function wholeToken(folded: string, at: number, length: number): boolean {
  return !wordCharacter(folded[at - 1]) && !wordCharacter(folded[at + length]);
}

// A place of the wrapped-label fold (Task 9x): the start of the first line of the label, the end of the value, the end
// of the rest of the label, and the lines of the first line and of the last line of the rest.
// restStart is the start of the rest of the label, and valueStart is the start of the value, for the spans of the
// later pieces of a fold in pieces (Tasks 9ac and 9ah).
type WrappedPlace = { start: number; valueStart: number; valueEnd: number; restStart: number; restEnd: number; line: number; restLine: number };

// What the pieces after the first piece of a fold in pieces hold: the rest of the label ("A … B V", Task 9ac), the
// value ("A B … V", Task 9ah), or the rest of the label and the value as two pieces ("A … B … V", Task 9ah).
type PieceForm = "rest" | "value" | "rest, value";

// A place of the wrapped-label fold in pieces, with the form of its pieces.
type WrappedPieces = { place: WrappedPlace; form: PieceForm };

// The places of the wrapped-label fold (Task 9x) for a folded quote or quote piece, and the places of the fold in pieces
// (Tasks 9ac and 9ah) for a run of folded pieces. Each list is in the order of the text.
type WrappedFold = { whole: (folded: string) => readonly WrappedPlace[]; pieces: (run: readonly string[]) => readonly WrappedPieces[] };

// One label of the wrapped-label fold: the start of the label A and the value V of the first line, with their offsets,
// and the lines of the rest of the label B, each with the folded text of its one part (Task 9aj).
type WrappedLabel = {
  a: string;
  v: string;
  start: number;
  valueStart: number;
  valueEnd: number;
  line: number;
  rest: { text: string; start: number; end: number; line: number }[];
};

// The most lines with text in the rest of a wrapped label (Task 9aj, Nic, 2026-12-02).
const WRAPPED_REST_LINES = 8;

// A page marker line: "Page N" of the layout transcript (pdf-layout.ts), or "Page N (read by the vision model ..." of a
// page that the vision model read (page-vision.ts, visionHeader). It ends the rest of a wrapped label.
const PAGE_MARKER = /^Page \d+(?:$| \()/u;

// A unit of the search of a quote in pieces: one piece, or a run of 2 or 3 consecutive pieces that is one place of the
// wrapped-label fold in pieces (Tasks 9ac and 9ah). Each list holds one item for each place, in the order of the text.
// - end is where the next piece can start after: for a place of the fold, the end of the rest of the label.
// - spanEnd is the end of the span of the first piece: for a place of the fold, the end of the value. Without spanEnd,
//   the span ends at end.
// - run is the place of the fold and the form of its pieces, for a run. size is the count of pieces of the unit.
type Unit = { size: number; start: number[]; end: number[]; spanEnd?: number[]; startLine: number[]; endLine: number[]; whole: boolean[]; run?: WrappedPieces[] };

// A part of a line that holds only tick marks, each mark separated by a single space, such as "[ ]" or "[ ] [x]" (Task
// 9ac). The marks are those of isTickMarks in tick-column.ts.
const MARK = String.raw`(?:\[\s*[xX✓✔☐☑☒]?\s*\]|\(\s*[xX✓✔☐☑☒]?\s*\)|[✓✔☐☑☒])`;
const MARK_PART = new RegExp(String.raw`^${MARK}(?: ${MARK})*$`, "u");

// True for a white-space character. An ASCII character takes the fast path, because code reads each line once.
function space(char: string): boolean {
  const code = char.charCodeAt(0);
  if (code < 128) return code === 32 || (code >= 9 && code <= 13);
  return /\s/u.test(char);
}

// The parts of the text of one line, split at each column gap (a tab, or 2 or more white-space characters), with the
// offset of the start and the end of each part. White space at either end is left out.
function columnParts(text: string, from: number, to: number): { start: number; end: number }[] {
  const parts: { start: number; end: number }[] = [];
  let index = from;
  while (index < to) {
    while (index < to && space(text[index]!)) index += 1;
    if (index >= to) break;
    const start = index;
    let end = index;
    while (index < to) {
      if (!space(text[index]!)) {
        index += 1;
        end = index;
        continue;
      }
      // A run of white space: a single space (or one other white-space character that is not a tab) stays in the part.
      let runEnd = index;
      while (runEnd < to && space(text[runEnd]!)) runEnd += 1;
      if (runEnd - index >= 2 || text[index] === "\t" || runEnd >= to) break;
      index = runEnd;
    }
    parts.push({ start, end });
    index = end;
  }
  return parts;
}

// The text of a part of a line, with the white space of the white-space fold: each white-space character is a space.
// A part holds no run of white space, so no other fold is needed.
function partText(text: string, part: { start: number; end: number }): string {
  const value = text.slice(part.start, part.end);
  return /[^\S ]/u.test(value) ? value.replace(/\s/gu, " ") : value;
}

// The wrapped-label fold (Task 9x, Nic, 2026-11-30). In a PDF transcript in layout mode, a label can wrap to the next
// line with its value on the first line: "Year business established   2019", then "(yyyy):". The model quotes the
// whole label, then the value: "Year business established (yyyy): 2019". Code proves this one reorder:
// - the first line has exactly two parts after a column gap: the start of the label A, and the value V. Or the first
//   line has A, then two or more parts that hold only tick marks: V is these marks, with a single space between parts
//   (Task 9ac: "[ ]   [x]" gives "[ ] [x]"). A word between the marks is a part that is not marks, so it refuses;
// - the rest of the label B is 1 to 8 lines with text right after the first line, each with one part only (Task 9aj).
//   A line with a column gap, a run of more than one blank line, or a page marker ends B. B can stop at any of its
//   lines, so a quote can leave out the last lines of a label;
// - the quote, or one quote piece, is exactly "A B V" after the white-space fold, or "A B: V" when B does not end with
//   a colon. No word of the lines is left out or moved, and nothing else is in the piece.
// The span of the place is from the start of A to the end of V.
// The same proof holds for consecutive pieces of a quote: "A" and "B V" (Task 9ac), "A B" and "V", or "A", "B", and
// "V" (Task 9ah). B can take the added colon in each form. The first piece then spans A to V. A later piece spans B or V.
// Code lists the labels by A once. A lookup then compares the quote with the lines of each label that has that A, so
// the cost does not grow with the count of forms of B (Task 9aj).
function wrappedLabels(text: string, lineStarts: readonly number[]): WrappedFold {
  const byStart = new Map<string, WrappedLabel[]>();
  let longestStart = 0;
  const lineEnd = (index: number): number => (index + 1 < lineStarts.length ? lineStarts[index + 1]! - 1 : text.length);
  // Only a line with a column gap can have two parts. One search of the whole text finds those lines.
  const gapLines: number[] = [];
  for (const gap of text.matchAll(/\t|[^\S\n]{2}/gu)) {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (lineStarts[middle]! <= gap.index) low = middle;
      else high = middle - 1;
    }
    if (gapLines[gapLines.length - 1] !== low) gapLines.push(low);
  }
  for (const index of gapLines) {
    const parts = columnParts(text, lineStarts[index]!, lineEnd(index));
    if (parts.length < 2) continue;
    const label = parts[0]!;
    const values = parts.slice(1);
    // Two or more value parts are one value only when each part holds only tick marks (Task 9ac).
    if (values.length > 1 && !values.every((part) => MARK_PART.test(partText(text, part)))) continue;
    const rest: WrappedLabel["rest"] = [];
    let blanks = 0;
    for (let next = index + 1; next < lineStarts.length && rest.length < WRAPPED_REST_LINES; next += 1) {
      const lineParts = columnParts(text, lineStarts[next]!, lineEnd(next));
      if (lineParts.length === 0) {
        blanks += 1;
        if (blanks > 1) break;
        continue;
      }
      if (lineParts.length !== 1) break;
      const part = lineParts[0]!;
      const b = partText(text, part);
      if (PAGE_MARKER.test(b)) break;
      blanks = 0;
      rest.push({ text: b, start: part.start, end: part.end, line: next + 1 });
    }
    if (rest.length === 0) continue;
    // Each part has no white space at either end and no run of white space, so this text is already folded.
    const a = partText(text, label);
    const item: WrappedLabel = {
      a,
      v: values.map((part) => partText(text, part)).join(" "),
      start: label.start,
      valueStart: values[0]!.start,
      valueEnd: values[values.length - 1]!.end,
      line: index + 1,
      rest,
    };
    const list = byStart.get(a);
    if (list === undefined) byStart.set(a, [item]);
    else list.push(item);
    longestStart = Math.max(longestStart, a.length);
  }
  const placeOf = (label: WrappedLabel, lines: number): WrappedPlace => {
    const last = label.rest[lines - 1]!;
    return { start: label.start, valueStart: label.valueStart, valueEnd: label.valueEnd, restStart: label.rest[0]!.start, restEnd: last.end, line: label.line, restLine: last.line };
  };
  // The labels whose A is the text before a space of the piece, with the offset after that space. Labels with a longer
  // A start later in the piece.
  const startsOf = function* (piece: string): Generator<{ labels: readonly WrappedLabel[]; from: number }> {
    for (let at = piece.indexOf(" "); at !== -1 && at <= longestStart; at = piece.indexOf(" ", at + 1)) {
      const labels = byStart.get(piece.slice(0, at));
      if (labels !== undefined) yield { labels, from: at + 1 };
    }
  };
  // Put the places in the order of the text. Each list of labels is in that order already.
  const ordered = <T extends { place: WrappedPlace }>(found: T[]): T[] => found.sort((left, right) => left.place.start - right.place.start);
  const whole = new Map<string, WrappedPlace[]>();
  const pieces = new Map<string, WrappedPieces[]>();
  return {
    whole: (folded) => {
      const known = whole.get(folded);
      if (known !== undefined) return known;
      const found: { place: WrappedPlace }[] = [];
      for (const { labels, from } of startsOf(folded)) {
        for (const label of labels) {
          const lines = restLines(label, folded, from, label.v);
          if (lines > 0) found.push({ place: placeOf(label, lines) });
        }
      }
      const places = ordered(found).map((hit) => hit.place);
      whole.set(folded, places);
      return places;
    },
    pieces: (run) => {
      const key = run.join("\n");
      const known = pieces.get(key);
      if (known !== undefined) return known;
      const found: WrappedPieces[] = [];
      if (run.length === 3) {
        // "A", "B", "V".
        for (const label of byStart.get(run[0]!) ?? []) {
          if (label.v !== run[2]) continue;
          const lines = restLines(label, run[1]!, 0, null);
          if (lines > 0) found.push({ place: placeOf(label, lines), form: "rest, value" });
        }
      } else if (run.length === 2) {
        // "A" and "B V".
        for (const label of byStart.get(run[0]!) ?? []) {
          const lines = restLines(label, run[1]!, 0, label.v);
          if (lines > 0) found.push({ place: placeOf(label, lines), form: "rest" });
        }
        // "A B" and "V".
        for (const { labels: starts, from } of startsOf(run[0]!)) {
          for (const label of starts) {
            if (label.v !== run[1]) continue;
            const lines = restLines(label, run[0]!, from, null);
            if (lines > 0) found.push({ place: placeOf(label, lines), form: "value" });
          }
        }
      }
      const places = ordered(found);
      pieces.set(key, places);
      return places;
    },
  };
}

// The count of lines of the rest of the label B that the piece holds from the offset on, or 0 when it holds none in a
// form of the fold. B is the first 1 to n lines of the rest, joined with a space. With a value, the piece holds
// "B V", or "B: V" when B does not end with a colon. With no value (null), the piece holds B, or "B:" when B does not
// end with a colon. At most one count fits, because each longer B is longer by two or more characters.
function restLines(label: WrappedLabel, piece: string, from: number, value: string | null): number {
  let at = from;
  for (let lines = 1; lines <= label.rest.length; lines += 1) {
    const line = label.rest[lines - 1]!.text;
    if (lines > 1) {
      if (piece[at] !== " ") return 0;
      at += 1;
    }
    if (!piece.startsWith(line, at)) return 0;
    at += line.length;
    const colon = !line.endsWith(":");
    if (value === null) {
      if (at === piece.length || (colon && at === piece.length - 1 && piece[at] === ":")) return lines;
      continue;
    }
    const left = piece.length - at - value.length;
    if (left < 1 || !piece.endsWith(value)) continue;
    if ((left === 1 && piece[at] === " ") || (colon && left === 2 && piece[at] === ":" && piece[at + 1] === " ")) return lines;
  }
  return 0;
}

// count is false on the paths that decide which quotes pass (quoteFinder, quoteMatcher). They then skip the whole-token
// test of each place, and places is 1 (review R6). count is true on the review path (submissionLocator).
// In the transcript of a bundle (Task 18f, file-bundle.ts), code finds the quote in the body of each file alone, in the
// order of the files. So a quote, or the pieces of one quote, never cross a file header, and never hold the text of a
// header, which code wrote. The first file with a fit gives the spans, with the global offsets and lines and the name
// of the file. The count of places adds the places of each file with a fit. A text that is not a bundle is one body.
export function quoteLocator(text: string, count = true): (quote: string | readonly string[]) => QuoteLocation | null {
  const sections = fileSections(text);
  if (sections === null) return bodyLocator(text, count);
  const bodies = sections.map((section) => ({ section, locate: bodyLocator(text.slice(section.start, section.end), count) }));
  return (quote) => {
    let spans: PieceSpan[] | null = null;
    let places = 0;
    for (const { section, locate } of bodies) {
      const found = locate(quote);
      if (found === null) continue;
      places += found.places;
      spans ??= found.spans.map((span) => ({ start: span.start + section.start, end: span.end + section.start, line: span.line + section.firstLine - 1, file: section.name }));
      if (!count) break;
    }
    return spans === null ? null : { spans, places };
  };
}

function bodyLocator(text: string, count: boolean): (quote: string | readonly string[]) => QuoteLocation | null {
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
  // The first index of the sorted list whose value is at or after the value given.
  const firstAtOrAfter = (list: readonly number[], value: number): number => {
    let low = 0;
    let high = list.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (list[middle]! < value) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  // True for white space on one line: a space, a tab, a no-break space, and the like, but not a line break.
  const blank = (offset: number): boolean => offset >= 0 && offset < text.length && text[offset] !== "\n" && /\s/u.test(text[offset]!);
  // True when a column gap starts at the offset: a tab, or 2 white-space characters of any mix (review O1).
  const gapAt = (offset: number): boolean => text[offset] === "\t" || (blank(offset) && blank(offset + 1));
  // True when a column gap ends right before the offset.
  const gapBefore = (offset: number): boolean => text[offset - 1] === "\t" || (blank(offset - 1) && blank(offset - 2));
  // The offset of the first character at or after the offset that is not white space, when it is on the same line.
  // Else -1.
  const nextOnLine = (offset: number): number => {
    let index = offset;
    while (index < text.length && text[index] !== "\n" && /\s/u.test(text[index]!)) index += 1;
    return index < text.length && text[index] !== "\n" ? index : -1;
  };
  // The places of the wrapped-label fold, by their folded text. Code reads the labels once, at the first need.
  let wrapped: WrappedFold | null = null;
  const wrappedOf = (folded: string): readonly WrappedPlace[] => {
    wrapped ??= wrappedLabels(text, lineStarts);
    return wrapped.whole(folded);
  };
  // The places of the fold in pieces, for consecutive pieces of a quote (Tasks 9ac and 9ah).
  const piecesOf = (run: readonly string[]): readonly WrappedPieces[] => {
    wrapped ??= wrappedLabels(text, lineStarts);
    return wrapped.pieces(run);
  };
  return (quote) => {
    const pieces = typeof quote === "string" ? [quote] : quote;
    if (pieces.length === 0 || pieces.some((piece) => foldWhiteSpace(piece) === "")) return null;
    for (const { fold, folded, offsets } of folds) {
      const wanted = pieces.map((piece) => foldQuote(piece, fold));
      if (wanted.length === 1) {
        const length = wanted[0]!.length;
        let at = folded.indexOf(wanted[0]!);
        if (at === -1) {
          const hits = wrappedOf(wanted[0]!);
          if (hits.length === 0) continue;
          const hit = hits[0]!;
          return { spans: [{ start: hit.start, end: hit.valueEnd, line: hit.line }], places: count ? hits.length : 1 };
        }
        let places = 1;
        if (count) {
          // The review opens the first whole-token place when one exists (review O5), and counts the whole-token places.
          places = 0;
          let firstWhole = -1;
          for (let next = at; next !== -1; next = folded.indexOf(wanted[0]!, next + 1)) {
            if (!wholeToken(folded, next, length)) continue;
            places += 1;
            if (firstWhole === -1) firstWhole = next;
          }
          if (firstWhole !== -1) at = firstWhole;
        }
        const start = offsets[at]!;
        return { spans: [{ start, end: offsets[at + length - 1]! + 1, line: lineOf(start) }], places };
      }
      // The places of one piece alone. A piece can also match by the wrapped-label fold (Task 9x).
      const piecePlaces = (piece: string): Unit | null => {
        let place: Unit = { size: 1, start: [], end: [], startLine: [], endLine: [], whole: [] };
        for (let at = folded.indexOf(piece); at !== -1; at = folded.indexOf(piece, at + 1)) {
          const start = offsets[at]!;
          const end = offsets[at + piece.length - 1]! + 1;
          place.start.push(start);
          place.end.push(end);
          place.startLine.push(lineOf(start));
          place.endLine.push(lineOf(end - 1));
          if (count) place.whole.push(wholeToken(folded, at, piece.length));
        }
        const hits = wrappedOf(piece);
        if (hits.length > 0) {
          // Merge the places of the fold in the order of the text. The search needs each list in the order of start. The
          // places of the fold alone are in that order already.
          const direct = place;
          const all = direct.start.map((start, at) => ({ start, end: direct.end[at]!, spanEnd: direct.end[at]!, startLine: direct.startLine[at]!, endLine: direct.endLine[at]!, whole: direct.whole[at] ?? false }));
          for (const hit of hits) all.push({ start: hit.start, end: hit.restEnd, spanEnd: hit.valueEnd, startLine: hit.line, endLine: hit.restLine, whole: true });
          if (direct.start.length > 0) all.sort((left, right) => left.start - right.start);
          place = { size: 1, start: [], end: [], spanEnd: [], startLine: [], endLine: [], whole: [] };
          for (const item of all) {
            place.start.push(item.start);
            place.end.push(item.end);
            place.spanEnd!.push(item.spanEnd);
            place.startLine.push(item.startLine);
            place.endLine.push(item.endLine);
            if (count) place.whole.push(item.whole);
          }
        }
        return place.start.length === 0 ? null : place;
      };
      // The units of the search that start at each piece (Task 9ah): each run of 3 or 2 pieces that is one place of the
      // fold in pieces, then the piece alone. A run is a place that code proved, so the search tries a run before the
      // piece alone, and the longer run first (review). The places of a run are in the order of the text, because
      // wrappedLabels gives them in that order.
      const units: Unit[][] = wanted.map(() => []);
      for (let from = 0; from < wanted.length; from += 1) {
        for (let size = Math.min(3, wanted.length - from); size >= 2; size -= 1) {
          const hits = piecesOf(wanted.slice(from, from + size));
          if (hits.length === 0) continue;
          units[from]!.push({
            size,
            start: hits.map((hit) => hit.place.start),
            end: hits.map((hit) => hit.place.restEnd),
            spanEnd: hits.map((hit) => hit.place.valueEnd),
            startLine: hits.map((hit) => hit.place.line),
            endLine: hits.map((hit) => hit.place.restLine),
            whole: hits.map(() => true),
            run: [...hits],
          });
        }
        const alone = piecePlaces(wanted[from]!);
        if (alone !== null) units[from]!.push(alone);
      }
      const fit = unitFit(units);
      if (fit === null) continue;
      const spans: PieceSpan[] = [];
      for (const { unit, at } of fit.path) {
        spans.push({ start: unit.start[at]!, end: (unit.spanEnd ?? unit.end)[at]!, line: unit.startLine[at]! });
        const hit = unit.run?.[at];
        if (hit === undefined) continue;
        const rest: PieceSpan = { start: hit.place.restStart, end: hit.place.restEnd, line: lineOf(hit.place.restStart) };
        const value: PieceSpan = { start: hit.place.valueStart, end: hit.place.valueEnd, line: hit.place.line };
        if (hit.form === "rest") spans.push(rest);
        else if (hit.form === "value") spans.push(value);
        else spans.push(rest, value);
      }
      return { spans, places: fit.places };
    }
    return null;
  };
  // The fit of a quote in pieces: the units on the path of the fit, with the place that each unit takes, and the count of
  // places. units holds the units that start at each piece, in the order to try. Null when no path fits.
  // The search is complete and near linear (review O2). From the last piece back to the first, reach gives for each
  // place of a unit the smallest line where the last piece can end, over all fits from that place on, or Infinity when
  // no fit is possible. The next unit of a place is any unit that starts at the piece after the unit (Task 9ah). A place
  // of a first unit fits when its reach is in its window.
  function unitFit(units: readonly (readonly Unit[])[]): { path: { unit: Unit; at: number }[]; places: number } | null {
    const total = units.length;
    const reach = new Map<Unit, number[]>();
    for (let index = total - 1; index >= 0; index -= 1) {
      for (const unit of units[index]!) {
        const after = index + unit.size;
        if (after === total) {
          reach.set(unit, [...unit.endLine]);
          continue;
        }
        const best: number[] = new Array<number>(unit.start.length).fill(Infinity);
        for (const next of units[after]!) {
          const nextReach = reach.get(next)!;
          const count = next.start.length;
          // The smallest reach of the places of the next unit from each place to the end.
          const fromHere: number[] = new Array<number>(count + 1).fill(Infinity);
          for (let at = count - 1; at >= 0; at -= 1) fromHere[at] = Math.min(nextReach[at]!, fromHere[at + 1]!);
          // The smallest reach of the places after a column gap from each place to the end of its line.
          const gapOnLine: number[] = new Array<number>(count).fill(Infinity);
          for (let at = count - 1; at >= 0; at -= 1) {
            const own = gapBefore(next.start[at]!) ? nextReach[at]! : Infinity;
            const later = at + 1 < count && next.startLine[at + 1] === next.startLine[at] ? gapOnLine[at + 1]! : Infinity;
            gapOnLine[at] = Math.min(own, later);
          }
          for (let at = 0; at < unit.end.length; at += 1) {
            const end = unit.end[at]!;
            const line = unit.endLine[at]!;
            // A place on a later line.
            let value = line < lineStarts.length ? fromHere[firstAtOrAfter(next.start, lineStarts[line]!)]! : Infinity;
            // The place after only white space on the same line.
            const after = nextOnLine(end);
            if (after !== -1) {
              const found = firstAtOrAfter(next.start, after);
              if (next.start[found] === after) value = Math.min(value, nextReach[found]!);
            }
            // A place after a column gap on the same line.
            if (gapAt(end)) {
              const found = firstAtOrAfter(next.start, end);
              if (found < count && next.startLine[found] === line) value = Math.min(value, gapOnLine[found]!);
            }
            if (value < best[at]!) best[at] = value;
          }
        }
        reach.set(unit, best);
      }
    }
    // The first place of a first unit that fits, in the order of the units. Each next unit then takes, in the order of
    // the units, its first place that still fits the window: the place after white space, then a place after a column
    // gap, then a place on a later line.
    let first: Unit | null = null;
    let chosen = -1;
    const fitsWindow = (unit: Unit, at: number): boolean => reach.get(unit)![at]! <= unit.startLine[at]! + QUOTE_WINDOW_LINES - 1;
    for (const unit of units[0] ?? []) {
      chosen = unit.start.findIndex((_start, at) => fitsWindow(unit, at));
      if (chosen !== -1) {
        first = unit;
        break;
      }
    }
    if (first === null) return null;
    const lastLine = first.startLine[chosen]! + QUOTE_WINDOW_LINES - 1;
    const path = [{ unit: first, at: chosen }];
    for (let index = first.size; index < total; ) {
      const before = path[path.length - 1]!;
      const end = before.unit.end[before.at]!;
      const line = before.unit.endLine[before.at]!;
      let pick: { unit: Unit; at: number } | null = null;
      for (const place of units[index]!) {
        const placeReach = reach.get(place)!;
        const fits = (at: number): boolean => placeReach[at]! <= lastLine;
        let at = -1;
        const after = nextOnLine(end);
        if (after !== -1) {
          const found = firstAtOrAfter(place.start, after);
          if (place.start[found] === after && fits(found)) at = found;
        }
        if (at === -1 && gapAt(end)) {
          for (let next = firstAtOrAfter(place.start, end); next < place.start.length && place.startLine[next] === line; next += 1) {
            if (gapBefore(place.start[next]!) && fits(next)) {
              at = next;
              break;
            }
          }
        }
        if (at === -1) {
          for (let next = firstAtOrAfter(place.start, line < lineStarts.length ? lineStarts[line]! : text.length + 1); next < place.start.length; next += 1) {
            if (fits(next)) {
              at = next;
              break;
            }
          }
        }
        if (at !== -1) {
          pick = { unit: place, at };
          break;
        }
      }
      // The reach of the place before proves that a fit exists, so pick is never null here.
      path.push(pick!);
      index += pick!.unit.size;
    }
    // The count of places: 1 when a unit of the path occurs as a whole token at one place at most, else each place of the
    // first unit that fits and is a whole token (review O2).
    const firstUnit = first;
    const placeCount = !count || path.some(({ unit }) => unit.whole.filter(Boolean).length <= 1)
      ? 1
      : firstUnit.start.filter((_start, at) => fitsWindow(firstUnit, at) && firstUnit.whole[at]!).length;
    return { path, places: placeCount };
  }
}

// The finder of the last submission text, for the review and the marks (review O3). Each call with the same text gives
// the same finder, so the text is folded once, not once for each fact.
let lastLocator: {
  text: string;
  locate: (quote: string | readonly string[]) => QuoteLocation | null;
  find: (quote: string | readonly string[]) => PieceSpan[] | null;
} | null = null;

function lastOf(text: string): NonNullable<typeof lastLocator> {
  if (lastLocator === null || lastLocator.text !== text) {
    const locate = quoteLocator(text);
    lastLocator = { text, locate, find: (quote) => locate(quote)?.spans ?? null };
  }
  return lastLocator;
}

// The locator of the last submission text: the spans and the count of places of a quote (Task 9m).
export function submissionLocator(text: string): (quote: string | readonly string[]) => QuoteLocation | null {
  return lastOf(text).locate;
}

export function submissionFinder(text: string): (quote: string | readonly string[]) => PieceSpan[] | null {
  return lastOf(text).find;
}

// The facts with each copy of a fact removed (Task 9ad). The model can give one fact twice in one extract reply. A copy
// has the same value, with white space folded, and its quote fits at the same place of the text: the same span of each
// piece. The first fact stays, with its label and its id. A quote that fits at more than one place gives no proof of
// one place, so such facts stay. A quote that is not in the text stays too.
export function mergeSameFacts(facts: readonly Fact[], text: string): Fact[] {
  const locate = submissionLocator(text);
  const seen = new Set<string>();
  return facts.filter((fact) => {
    const location = locate(quotePieces(fact));
    if (location === null || location.places !== 1) return true;
    const key = `${location.spans.map((span) => `${span.start}-${span.end}`).join(",")} ${foldWhiteSpace(fact.value)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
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
