import { foldWhiteSpace, quoteLocator, quotePieces, type Fact, type PieceSpan, type QuoteLocation } from "./facts";

// True when the value holds only tick marks and white space, with at least one mark (Task 9t, sub-task 2, review O2
// and N1). A mark is a bracket pair "[...]" or "(...)" with white space and at most one of x, X, ✓, ✔, ☐, ☑, ☒
// inside, or one of ✓, ✔, ☐, ☑, ☒ alone. The transcript of a PDF writes each tick box as "[x]" or "[ ]". Marks are not a
// value: code cannot tell which option a marked box stands for. White space alone is not marks: an empty value keeps
// its own checks. A value of marks and words, such as "[x] Yes", is not marks only.
const TICK_MARK = String.raw`(?:\[\s*[xX✓✔☐☑☒]?\s*\]|\(\s*[xX✓✔☐☑☒]?\s*\)|[✓✔☐☑☒])`;
const TICK_MARKS = new RegExp(String.raw`^\s*${TICK_MARK}(?:\s*${TICK_MARK})*\s*$`, "u");

export function isTickMarks(value: string): boolean {
  return TICK_MARKS.test(value);
}

// The proof of the column of a tick box (Task 9v, Nic, 2026-11-30, review R3 of Task 9t). The transcript of a PDF
// writes each tick box as "[x]" or "[ ]" where it stands, and keeps the columns of the page (pdf-layout.ts). A fact of a
// tick box often takes its value from a column header above the boxes, such as Yes or No. Code proves that reading
// from the columns. When code cannot prove it, the person accepts the value (check-mapping.ts, resolve.ts).

// A tick box of the transcript.
const BOX = /\[[ xX]\]/gu;
// The words of a header of tick box columns. A header line holds at least two of them.
const OPTION_WORDS: ReadonlySet<string> = new Set(["yes", "no", "y", "n", "n/a"]);
// The most lines with text that code goes up from the line of the boxes to the header. A blank line does not count.
// A real transcript in layout mode puts a blank line between rows. A block of 6 boxes with 2-line labels needs 12 lines
// with text above its last box, and at least 15 is the measure of the coordinator (2026-11-30). So 18.
export const MAX_LINES_UP = 18;
// The marker line of a page of the transcript (pdf-layout.ts).
const PAGE_MARKER = /^Page \d+$/u;

function wordCharacter(char: string | undefined): boolean {
  return char !== undefined && /[\p{L}\p{N}]/u.test(char);
}

// True when the text holds the value as whole tokens, with case ignored.
function holdsToken(text: string, value: string): boolean {
  const haystack = foldWhiteSpace(text).toLowerCase();
  const needle = foldWhiteSpace(value).toLowerCase();
  if (needle === "") return false;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) {
    if (!wordCharacter(haystack[at - 1]) && !wordCharacter(haystack[at + needle.length])) return true;
  }
  return false;
}

// True when a quote piece of the fact holds a tick box, the fact value is not tick marks only, and no quote piece holds
// the fact value as whole tokens. Such a value comes from outside the quote, such as a column header, so code must
// prove it.
export function needsTickProof(fact: Pick<Fact, "value" | "quote" | "quoteParts">): boolean {
  const pieces = quotePieces(fact);
  if (!pieces.some((piece) => /\[[ xX]\]/u.test(piece))) return false;
  if (isTickMarks(fact.value)) return false;
  return !pieces.some((piece) => holdsToken(piece, fact.value));
}

export type TickRefusal = "quote-place" | "box-count" | "no-header" | "not-under-word" | "other-block";

export type TickReading = { ok: true; word: string } | { ok: false; reason: TickRefusal };

type Span = { start: number; end: number };
type Word = Span & { text: string; option: boolean };
type Box = Span & { marked: boolean };

function boxesOf(line: string): Box[] {
  return [...line.matchAll(BOX)].map((match) => ({ start: match.index!, end: match.index! + match[0].length, marked: match[0] !== "[ ]" }));
}

function wordsOf(line: string): Word[] {
  return [...line.matchAll(/\S+/gu)].map((match) => ({ start: match.index!, end: match.index! + match[0].length, text: match[0], option: OPTION_WORDS.has(match[0].toLowerCase()) }));
}

function centre(span: Span): number {
  return (span.start + span.end - 1) / 2;
}

// The index of the header word that the box stands under, or null. The word is the nearest word of the header line by
// column centre, no other word is as near, it is an option word, and the box overlaps it by column, with one column of
// slack on each side.
function wordOver(box: Box, words: readonly Word[]): number | null {
  const distances = words.map((word, index) => ({ index, distance: Math.abs(centre(word) - centre(box)) })).sort((a, b) => a.distance - b.distance);
  const [first, second] = distances;
  if (first === undefined || (second !== undefined && second.distance === first.distance)) return null;
  const word = words[first.index]!;
  if (!word.option || box.start >= word.end + 1 || box.end <= word.start - 1) return null;
  return first.index;
}

// True when each box stands under its own option word of the header.
function underOwnWords(boxes: readonly Box[], words: readonly Word[]): boolean {
  const used = new Set<number>();
  for (const box of boxes) {
    const index = wordOver(box, words);
    if (index === null || used.has(index)) return false;
    used.add(index);
  }
  return true;
}

// The order proof (Task 9v follow-up, Nic, 2026-11-30). A real header can be one text item "Yes No" whose words the PDF
// spreads over the box columns. The transcript writes it with one space, so a word can stand left of its box. When the
// header holds exactly N option words, and each box line from the header down to the fact's line, that line included,
// has exactly N boxes, box i stands for option word i, from left to right. The fact's line has exactly one mark.
function readByOrder(lineBoxes: readonly Box[], between: readonly Box[][], header: readonly Word[]): string | null {
  const options = header.filter((word) => word.option);
  const count = options.length;
  if (lineBoxes.length !== count || !between.every((boxes) => boxes.length === count)) return null;
  const marked = lineBoxes.filter((box) => box.marked);
  if (marked.length !== 1) return null;
  return options[lineBoxes.indexOf(marked[0]!)]!.text;
}

// The repeated page lines of the text: the key of each line whose text is on at least REPEATED_PAGES pages, such as a
// page footer "Page 4 of 8" or a page header (Task 9v follow-up 2). The key folds white space and puts "#" for each run
// of digits, so the page number does not change it. A page marker is not a repeated page line.
const REPEATED_PAGES = 3;
let lastRepeated: { text: string; keys: ReadonlySet<string> } | null = null;

function pageLineKey(line: string): string {
  return foldWhiteSpace(line).replace(/\d+/gu, "#");
}

function repeatedPageLines(text: string): ReadonlySet<string> {
  if (lastRepeated?.text === text) return lastRepeated.keys;
  const pages = new Map<string, Set<number>>();
  let page = 0;
  for (const line of text.split("\n")) {
    if (PAGE_MARKER.test(line.trim())) {
      page += 1;
      continue;
    }
    if (line.trim() === "") continue;
    const key = pageLineKey(line);
    const set = pages.get(key) ?? new Set<number>();
    set.add(page);
    pages.set(key, set);
  }
  const keys = new Set([...pages].filter(([, set]) => set.size >= REPEATED_PAGES).map(([key]) => key));
  lastRepeated = { text, keys };
  return keys;
}

// The reading at one place of the quote, from the spans of its pieces in the text.
// A span that lies inside another span of the same quote adds nothing (Task 9ah): in the forms "A B … V" and "A … B … V"
// of a wrapped label, the span of the value V lies inside the span of the first piece, from A to V.
function readAtPlace(text: string, spans: readonly PieceSpan[]): TickReading {
  // A span inside another span, or the second of two equal spans, is left out.
  const inside = (span: PieceSpan, index: number): boolean =>
    spans.some((other, at) => at !== index && other.start <= span.start && span.end <= other.end && (other.start < span.start || span.end < other.end || at < index));
  const outer = spans.filter((span, index) => !inside(span, index));
  const withBoxes = outer.filter((span) => /\[[ xX]\]/u.test(text.slice(span.start, span.end)));
  if (withBoxes.length !== 1) return { ok: false, reason: "box-count" };
  const span = withBoxes[0]!;
  const lines = text.split("\n");
  // The line of the span that holds its boxes (follow-up 2). A piece can wrap over more lines than the line of the
  // boxes, such as a label of 4 lines with its boxes on the second line. Exactly one line of the span holds boxes.
  const firstLine = text.slice(0, span.start).split("\n").length - 1;
  const spanLines = text.slice(span.start, span.end).split("\n").length;
  let lineIndex = -1;
  for (let index = firstLine; index < firstLine + spanLines; index += 1) {
    if (!/\[[ xX]\]/u.test(lines[index]!)) continue;
    if (lineIndex !== -1) return { ok: false, reason: "box-count" };
    lineIndex = index;
  }
  const lineStart = lines.slice(0, lineIndex).reduce((offset, line) => offset + line.length + 1, 0);
  const lineBoxes = boxesOf(lines[lineIndex]!);
  const boxes = lineBoxes.filter((box) => box.start >= span.start - lineStart && box.end <= span.end - lineStart);
  if (boxes.filter((box) => box.marked).length !== 1) return { ok: false, reason: "box-count" };
  const repeated = repeatedPageLines(text);
  const between: Box[][] = [];
  let header: Word[] | null = null;
  let counted = 0;
  // Follow-up 2: the search crosses one page marker when each line with text from the last box line seen to the marker,
  // and from the marker to the header, is a repeated page line.
  let crossed = false;
  let onlyRepeated = true;
  for (let index = lineIndex - 1; index >= 0 && counted < MAX_LINES_UP; index -= 1) {
    const line = lines[index]!;
    if (line.trim() === "") continue;
    counted += 1;
    if (PAGE_MARKER.test(line.trim())) {
      if (crossed || !onlyRepeated) break;
      crossed = true;
      continue;
    }
    const lineBoxes = boxesOf(line);
    if (lineBoxes.length > 0) {
      if (crossed) break;
      between.push(lineBoxes);
      onlyRepeated = true;
      continue;
    }
    const words = wordsOf(line);
    if (words.filter((word) => word.option).length >= 2) {
      header = words;
      break;
    }
    if (!repeated.has(pageLineKey(line))) {
      onlyRepeated = false;
      if (crossed) break;
    }
  }
  if (header === null) return { ok: false, reason: "no-header" };
  const refusal: TickRefusal | null = !between.every((other) => underOwnWords(other, header))
    ? "other-block"
    : !underOwnWords(boxes, header)
      ? "not-under-word"
      : null;
  // Across a page break, the columns of two pages can differ, so only the order proof applies.
  if (refusal !== null || crossed) {
    const word = readByOrder(lineBoxes, between, header);
    return word === null ? { ok: false, reason: refusal ?? "not-under-word" } : { ok: true, word };
  }
  const marked = boxes.find((box) => box.marked)!;
  return { ok: true, word: header[wordOver(marked, header)!]!.text };
}

// The spans of each place of the quote, in the order that the finder gives them, or null. The finder gives the first
// place and the count of places. Code masks the first piece of each place found, with the same offsets, and finds the
// next place. Each step must find one place less than the step before.
function placesOf(text: string, pieces: readonly string[], first: QuoteLocation): PieceSpan[][] | null {
  const places: PieceSpan[][] = [first.spans];
  let masked = text;
  for (let left = first.places - 1; left > 0; left -= 1) {
    const span = places[places.length - 1]![0]!;
    masked = masked.slice(0, span.start) + masked.slice(span.start, span.end).replace(/\S/gu, "\u0000") + masked.slice(span.end);
    const next = quoteLocator(masked, true)(pieces);
    if (next === null || next.places !== left) return null;
    places.push(next.spans);
  }
  return places;
}

// The header word above the one marked box of the fact's quote. Code needs all of these:
// - the quote is at one place in the text, or at more places that each give the same proven reading (follow-up 2);
// - exactly one quote piece holds boxes, and exactly one line of that piece holds boxes;
// - exactly one box of that piece on that line is marked;
// - going up from that line, at most MAX_LINES_UP lines with text, the nearest line with no box that holds at least two
//   option words is the header. A blank line does not stop the search and does not count. A page marker stops it,
//   except one marker with only repeated page lines between the box lines and the header (follow-up 2);
// - each box of the piece, and each box of each box line between, stands under its own option word of the header (the
//   position proof), or the order proof above holds. Across a page marker, only the order proof applies.
export function proveTickReading(text: string, fact: Pick<Fact, "quote" | "quoteParts">): TickReading {
  const pieces = quotePieces(fact);
  const found = quoteLocator(text, true)(pieces);
  if (found === null || found.places < 1) return { ok: false, reason: "quote-place" };
  if (found.places === 1) return readAtPlace(text, found.spans);
  // A quote at more places, such as a disclosure block that repeats for the proposer and a director (follow-up 2).
  const places = placesOf(text, pieces, found);
  if (places === null) return { ok: false, reason: "quote-place" };
  const readings = places.map((spans) => readAtPlace(text, spans));
  const words = new Set(readings.map((reading) => (reading.ok ? reading.word.toLowerCase() : null)));
  const reading = readings[0]!;
  return reading.ok && words.size === 1 && !words.has(null) ? reading : { ok: false, reason: "quote-place" };
}
