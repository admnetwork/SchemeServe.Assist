import { foldWhiteSpace, quoteLocator, quotePieces, type Fact } from "./facts";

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

// The header word above the one marked box of the fact's quote. Code needs all of these:
// - the quote is at one place only in the text, and exactly one quote piece holds boxes, on one line;
// - exactly one box of that piece is marked;
// - going up from that line, at most MAX_LINES_UP lines with text, with no page marker, the nearest line with no box
//   that holds at least two option words is the header. A blank line does not stop the search and does not count;
// - each box of the piece, and each box of each box line between, stands under its own option word of the header (the
//   position proof), or the order proof above holds.
export function proveTickReading(text: string, fact: Pick<Fact, "quote" | "quoteParts">): TickReading {
  const found = quoteLocator(text, true)(quotePieces(fact));
  if (found === null || found.places !== 1) return { ok: false, reason: "quote-place" };
  const withBoxes = found.spans.filter((span) => /\[[ xX]\]/u.test(text.slice(span.start, span.end)));
  if (withBoxes.length !== 1) return { ok: false, reason: "box-count" };
  const span = withBoxes[0]!;
  if (text.slice(span.start, span.end).includes("\n")) return { ok: false, reason: "box-count" };
  const lineStart = text.lastIndexOf("\n", span.start - 1) + 1;
  const lines = text.split("\n");
  const lineIndex = text.slice(0, lineStart).split("\n").length - 1;
  const lineBoxes = boxesOf(lines[lineIndex]!);
  const boxes = lineBoxes.filter((box) => box.start >= span.start - lineStart && box.end <= span.end - lineStart);
  if (boxes.filter((box) => box.marked).length !== 1) return { ok: false, reason: "box-count" };
  const between: Box[][] = [];
  let header: Word[] | null = null;
  let counted = 0;
  for (let index = lineIndex - 1; index >= 0 && counted < MAX_LINES_UP; index -= 1) {
    const line = lines[index]!;
    if (line.trim() === "") continue;
    counted += 1;
    if (PAGE_MARKER.test(line.trim())) break;
    const lineBoxes = boxesOf(line);
    if (lineBoxes.length > 0) {
      between.push(lineBoxes);
      continue;
    }
    const words = wordsOf(line);
    if (words.filter((word) => word.option).length >= 2) {
      header = words;
      break;
    }
  }
  if (header === null) return { ok: false, reason: "no-header" };
  const refusal: TickRefusal | null = !between.every((other) => underOwnWords(other, header))
    ? "other-block"
    : !underOwnWords(boxes, header)
      ? "not-under-word"
      : null;
  if (refusal !== null) {
    const word = readByOrder(lineBoxes, between, header);
    return word === null ? { ok: false, reason: refusal } : { ok: true, word };
  }
  const marked = boxes.find((box) => box.marked)!;
  return { ok: true, word: header[wordOver(marked, header)!]!.text };
}
