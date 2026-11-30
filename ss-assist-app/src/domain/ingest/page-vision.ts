import { boxGlyph, type TickState } from "./pdf-glyphs";
import { unreadBlock, type PdfPageText, type PdfTextItem, type UnreadPage, type UnreadReason } from "./pdf-layout";

// The vision fallback for the pages of a PDF that the transcript marks "not read" (slice 5 Task 18c, Nic 2026-11-28).
// The browser sends an image of each such page to a vision model, which gives the text of the page with each tick box
// as "[x]" or "[ ]" in place. The spike of 2026-11-27 showed that the model can drop an option, such as "None". So code
// checks each reply against the text layer of the page:
// - The option words of a page come from the text layer. They are there even when the layout cannot place the boxes on
//   a line (pdf-layout.ts). The boxes of one row pair as the reply check pairs the marks of a line (Task 18e): all
//   with the item right beside them on their left, or all with the item right beside them on their right, whichever
//   pairs more boxes. A tie gives the boxes of the row no word, so the page is "not checked". A row with no item right
//   beside a box keeps the rule of Task 18c: each box takes the nearest item on its left, else the nearest on its right.
//   Each item serves one box only, so the second box of a Yes and No table row takes no word. The option word is the
//   word of the item next to the box: its first word when the item is right of the box, else its last word. The state
//   of the word is the state of its box in the glyph map, or null for a box glyph that the map does not know.
// - The reply must give the same option words with the same states in the same reading order (review R-A of
//   2026-11-28). Code pairs each mark of the reply with the option word next to it, with no other word between. Each
//   mark serves one word. A reply that misses an option word, has an extra mark, gives another state, or gives the words
//   in another order leaves the page not read. A page of two columns can come back not read. That is a safe failure.
// - Nic's decision of 2026-11-28: a page is "checked" only when each box of the page has an option word and a known
//   state, and the reply matches each one. Any other page that the vision model read is "not checked", as a page with no
//   text layer is.
// - Limit (review O-a of 2026-11-28): code sees only the boxes that are glyphs of the text layer. A box that the PDF
//   draws as a shape is not in the text layer, so code does not check it, and a page with such a box can still be
//   "checked".
// - Limit (review O-1 of 2026-11-28): the check compares the "[x]" and "[ ]" marks only. Free text with no mark that the
//   model invents, such as "Smoker: Yes" or a lone "X", is not detected.
// The text of each page read goes into the transcript at the place of the page, under a header that says the vision
// model read it. The spans of those pages let the review mark each fact whose quote is on such a page.
// Nothing here logs or stores a value.

// The limit of the image of one page, in characters of its data URI: 6 MiB, so about 4.5 MiB of image. The act route
// refuses a larger image. The browser renders a page at 1600 pixels on its long side as a JPEG, far under it.
export const PAGE_IMAGE_MAX_CHARS = 6 * 1024 * 1024;

// The time limit of one page call: 240 s, just above the limit of about 235 s of a Workers AI call
// (docs/model-results.md). The browser and the vision runner of eval/ stop a call past it (reviews O3 and O-c).
export const VISION_CALL_LIMIT_MS = 240_000;

// A box and a text item are on one row when their centres are within this many text heights. It is wider than the
// band of the layout (0.5), so that a box on a line of its own still finds its option.
const ROW_BAND = 1;
// An item right beside a box: within this many text heights of its edge, on either side.
const BESIDE = 3;
// An item touches a box at an overlap under this many text heights.
const TOUCH = 0.15;
// Two gaps under this many points apart are a tie.
const TIE = 0.01;

// A word of an option: the first run of letters and digits.
const WORD = /[\p{L}\p{N}]+/gu;

function isBox(font: string, char: string): boolean {
  const glyph = boxGlyph(font, char);
  return glyph === "ticked" || glyph === "empty" || glyph === "unknown";
}

function heightOf(item: PdfTextItem): number {
  return item.height > 0 ? item.height : 10;
}

function firstWord(text: string): string | null {
  return text.match(WORD)?.[0] ?? null;
}

function lastWord(text: string): string | null {
  const words = text.match(WORD);
  return words === null ? null : (words[words.length - 1] ?? null);
}

// The text of an item with its boxes removed.
function textOf(item: PdfTextItem): string {
  return [...item.text].filter((char) => !isBox(item.font, char)).join("");
}

type Gap = { item: PdfTextItem; gap: number; side: "after" | "before" };

// The text items of the row of a box that no other box took, on each side of the box.
function sidesOf(box: PdfTextItem, texts: readonly PdfTextItem[], taken: ReadonlySet<PdfTextItem>): { after: Gap[]; before: Gap[] } {
  const height = heightOf(box);
  const centre = box.y + height / 2;
  const right = box.x + box.width;
  const after: Gap[] = [];
  const before: Gap[] = [];
  for (const other of texts) {
    if (taken.has(other)) continue;
    const size = Math.max(height, heightOf(other));
    if (Math.abs(other.y + heightOf(other) / 2 - centre) > ROW_BAND * size) continue;
    const gapAfter = other.x - right;
    const gapBefore = box.x - (other.x + other.width);
    if (gapAfter >= -TOUCH * size) after.push({ item: other, gap: Math.max(0, gapAfter), side: "after" });
    else if (gapBefore >= -TOUCH * size) before.push({ item: other, gap: Math.max(0, gapBefore), side: "before" });
  }
  return { after, before };
}

// The nearest item, or null when a second item is as near. A tie gives the box no word, so the page is not complete
// (review O2 of 2026-11-28).
function nearest(list: readonly Gap[]): Gap | null {
  const [first, second] = [...list].sort((a, b) => a.gap - b.gap);
  if (first === undefined) return null;
  return second !== undefined && second.gap - first.gap < TIE ? null : first;
}

// The item right beside a box on one side, within BESIDE text heights of its edge.
function besideOn(box: PdfTextItem, side: "after" | "before", texts: readonly PdfTextItem[], taken: ReadonlySet<PdfTextItem>): Gap | null {
  const height = heightOf(box);
  return nearest(sidesOf(box, texts, taken)[side].filter((entry) => entry.gap <= BESIDE * Math.max(height, heightOf(entry.item))));
}

// The items of the options of the boxes of one row, in the order of the boxes from left to right (Task 18e). Each box
// takes the item right beside it on one side, the same side for the whole row: the side that pairs more boxes. A tie
// gives no box a word. When no box has an item right beside it, each box takes the nearest item on its left, else the
// nearest on its right (Task 18c).
function rowItems(row: readonly PdfTextItem[], texts: readonly PdfTextItem[], taken: ReadonlySet<PdfTextItem>): (Gap | null)[] {
  const pairOn = (pick: (box: PdfTextItem, used: ReadonlySet<PdfTextItem>) => Gap | null): (Gap | null)[] => {
    const used = new Set(taken);
    return row.map((box) => {
      const found = pick(box, used);
      if (found !== null) used.add(found.item);
      return found;
    });
  };
  const paired = (list: readonly (Gap | null)[]): number => list.filter((entry) => entry !== null).length;
  const after = pairOn((box, used) => besideOn(box, "after", texts, used));
  const before = pairOn((box, used) => besideOn(box, "before", texts, used));
  if (paired(after) === 0 && paired(before) === 0) {
    return pairOn((box, used) => {
      const { after: right, before: left } = sidesOf(box, texts, used);
      return left.length > 0 ? nearest(left) : nearest(right);
    });
  }
  if (paired(after) === paired(before)) return row.map(() => null);
  return paired(before) > paired(after) ? before : after;
}

// The boxes in rows from the top, each row from left to right. A box joins the row of the box before it when its
// centre is within half a text height of the centre of the first box of the row.
function boxRows(boxes: readonly PdfTextItem[]): PdfTextItem[][] {
  const rows: PdfTextItem[][] = [];
  const centre = (box: PdfTextItem): number => box.y + heightOf(box) / 2;
  for (const box of [...boxes].sort((a, b) => centre(b) - centre(a))) {
    const row = rows[rows.length - 1];
    if (row !== undefined && Math.abs(centre(row[0]!) - centre(box)) <= 0.5 * Math.max(heightOf(row[0]!), heightOf(box))) row.push(box);
    else rows.push([box]);
  }
  return rows.map((row) => row.sort((a, b) => a.x - b.x));
}

// The state of a box glyph, or null when the glyph map does not know it.
function stateOf(font: string, char: string): TickState | null {
  const glyph = boxGlyph(font, char);
  return glyph === "ticked" || glyph === "empty" ? glyph : null;
}

// An option word of a page, with the state of its box, or null when code does not know the state.
export type OptionWord = { word: string; state: TickState | null };

// The option words of a page, and whether they are complete: the page has a box, and each box has an option word and a
// known state. Only a complete page can be "checked".
export type PageOptions = { options: OptionWord[]; complete: boolean };

export function pageOptions(page: PdfPageText): PageOptions {
  const { words, boxes } = collect(page);
  const options = words.map(({ word, state }) => ({ word, state }));
  return { options, complete: boxes > 0 && options.length === boxes && options.every((option) => option.state !== null) };
}

// The option words of a page, one for each tick box that has an option on its row.
export function optionWords(page: PdfPageText): OptionWord[] {
  return pageOptions(page).options;
}

type Placed = OptionWord & { y: number; x: number; h: number };

// The words in reading order: rows from the top, each row from left to right. A word joins the row of the word before
// it when its baseline is within half a text height of the first word of the row.
function readingOrder(words: readonly Placed[]): Placed[] {
  const rows: Placed[][] = [];
  for (const word of [...words].sort((a, b) => b.y - a.y)) {
    const row = rows[rows.length - 1];
    if (row !== undefined && Math.abs(row[0]!.y - word.y) <= 0.5 * Math.max(row[0]!.h, word.h)) row.push(word);
    else rows.push([word]);
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x));
}

// A box in an item with text takes the word after it in the item, else the word before it. A box that is an item of
// its own takes the word of the item of its option that is next to it (rowItems). The rows go from the top, so a box of
// an upper row takes an item first. boxes is the count of boxes of the page.
function collect(page: PdfPageText): { words: Placed[]; boxes: number } {
  const words: Placed[] = [];
  let count = 0;
  const texts = page.items.filter((item) => firstWord(textOf(item)) !== null && ![...item.text.trim()].every((char) => isBox(item.font, char)));
  const boxes = page.items.filter((item) => item.text.trim() !== "" && [...item.text.trim()].every((char) => isBox(item.font, char)));
  // Mixed items: a box and its word in one item.
  for (const item of texts) {
    const chars = [...item.text];
    chars.forEach((char, index) => {
      if (!isBox(item.font, char)) return;
      count += 1;
      const rest = chars.slice(index + 1);
      const next = rest.findIndex((other) => isBox(item.font, other));
      const word = firstWord((next === -1 ? rest : rest.slice(0, next)).join("")) ?? lastWord(chars.slice(0, index).join(""));
      if (word !== null) words.push({ word, state: stateOf(item.font, char), y: item.y, x: item.x + index, h: heightOf(item) });
    });
  }
  const taken = new Set<PdfTextItem>(texts.filter((item) => [...item.text].some((char) => isBox(item.font, char))));
  for (const row of boxRows(boxes)) {
    const found = rowItems(row, texts, taken);
    row.forEach((box, index) => {
      // A box item counts as one box. Its state is known only when each of its glyphs has the same known state.
      count += 1;
      const states = [...box.text.trim()].map((char) => stateOf(box.font, char));
      const state = states.every((item) => item !== null && item === states[0]) ? (states[0] ?? null) : null;
      const gap = found[index] ?? null;
      if (gap === null) return;
      taken.add(gap.item);
      const text = textOf(gap.item);
      const word = gap.side === "after" ? firstWord(text) : lastWord(text);
      if (word !== null) words.push({ word, state, y: box.y, x: box.x, h: heightOf(box) });
    });
  }
  return { words: readingOrder(words), boxes: count };
}

// The result of the check. missing: the count of option words that the reply lacks. extra: the count of marks that the
// text layer does not have: a mark beside an option word more than the text layer has, a box-like character other than
// "[x]" and "[ ]", and on a complete page a mark that pairs with no option word, or a mark more than the page has boxes
// (third review of 2026-11-28). wrong: the count of option words in the right place with another state. order:
// true when the reply gives the same option words in another order. wrong counts only when the words of the reply are
// those of the text layer in the same order.
export type ReplyCheck = { ok: true } | { ok: false; missing: number; wrong: number; extra: number; order: boolean };

const TOKEN = /\[[x ]\]|[\p{L}\p{N}]+/gu;
const MARKS = /\[[x ]\]/g;
// The allowlist of reply marks (fourth review of 2026-11-28). A page can be "read" only when every mark-like text of the
// reply is a canonical "[x]" or "[ ]" that the check paired and compared. On any page, each of these counts as extra:
// - a combining mark after a bracket, a parenthesis, an "x", or a space, such as a strike through "[x]";
// - a bracket or parenthesis group of at most 3 characters inside that is not exactly "[x]" or "[ ]", such as "(x)",
//   "[ x ]", "[v]", or "[]";
// - a symbol of the Unicode class So, such as a ballot box, a check mark, an emoji, or a black or white circle, and a
//   math symbol of the class Sm other than the signs of normal text "+ < = > ± ~ | −", such as "√" or "⊠".
// Nic's decision of 2026-11-28 exempts the short groups and symbols of normal form text:
// - a group whose inside is exactly one currency sign or "%", 1 to 3 ASCII digits 0 to 9, or 1 or 2 ASCII letters a to z or A to Z
//   other than "x", "X", "v", and "V", such as "(£)", "(%)", "(12)", "(a)", or "(ii)". "(iv)" holds a v, so it stays extra;
// - the symbols "°", "©", "®", and the fraction slash U+2044, which NFKC makes from "½".
// So a square bullet "■" or "(iv)" still makes a page not read. That is a safe failure: the page then shows as not read,
// and the person answers its questions.
const COMBINING_AFTER_MARK = /(?<=[[\]()x ])\p{M}/gu;
const SMALL_GROUP = /[[(][^[\]()]{0,3}[\])]/gu;
const SYMBOL = /(?![°©®])\p{So}|(?![+<=>±~|−\u2044])\p{Sm}/gu;
// The inside of an exempt group: one currency sign or "%", 1 to 3 digits, or 1 or 2 letters with no x or v.
// The letters and the digits are ASCII only, so that a look-alike of x or v, such as the Cyrillic "х", "ʋ" (U+028B), or
// the Arabic-Indic seven "٧", and a letter with a diacritic stay extra.
const EXEMPT_GROUP = /^[[(](?:\p{Sc}|%|[0-9]{1,3}|[a-uwyzA-UWYZ]{1,2})[\])]$/u;

// The count of mark-like texts of a normalized line that are not a canonical mark.
function strayMarks(line: string): number {
  const groups = [...line.matchAll(SMALL_GROUP)].filter((match) => match[0] !== "[x]" && match[0] !== "[ ]" && !EXEMPT_GROUP.test(match[0])).length;
  return [...line.matchAll(COMBINING_AFTER_MARK)].length + groups + [...line.matchAll(SYMBOL)].length;
}

type Pair = { word: string; state: TickState };

// The lines of a reply as the transcript writes them (reviews of 2026-11-28). The check and the transcript read the
// same lines:
// 1. Each line break starts a new line: CR LF, CR, LF, NEL (U+0085), and the line and paragraph separators.
// 2. NFKC folds each compatibility form, such as full-width brackets, to its plain form.
// 3. Each format character (\p{Cf}), such as a zero-width space, and each control character other than the tab are
//    removed.
// 4. "[X]" is "[x]".
export function normalizeReplyLines(lines: readonly string[]): string[] {
  return lines
    .flatMap((line) => line.split(/\r\n?|[\n\u0085\u2028\u2029]/))
    .map((line) => foldMarks(line.normalize("NFKC").replace(/\p{Cf}/gu, "").replace(CONTROL, "")));
}

// The marked option words of one line, in line order. A mark pairs with the token next to it when that token is an
// option word. On each line, the marks all pair with the word after them, as in "[x] Yes [ ] No", or all with the word
// before them, as in "Yes [x] No [ ]" or a Yes column. Code takes the side that pairs more marks, and the word after on
// a tie. A word that is not next to a mark, such as "No" in "No. of claims", is not paired.
function pairsOf(line: string, words: ReadonlySet<string>): { pairs: Pair[]; unpaired: number } {
  const tokens = [...line.matchAll(TOKEN)].map((match) => match[0]);
  const pairsOn = (step: 1 | -1): Pair[] => {
    const pairs: { at: number; pair: Pair }[] = [];
    tokens.forEach((token, index) => {
      if (token !== "[x]" && token !== "[ ]") return;
      const next = tokens[index + step];
      if (next !== undefined && words.has(next)) pairs.push({ at: Math.min(index, index + step), pair: { word: next, state: token === "[x]" ? "ticked" : "empty" } });
    });
    return pairs.sort((a, b) => a.at - b.at).map((entry) => entry.pair);
  };
  const after = pairsOn(1);
  const before = pairsOn(-1);
  const pairs = before.length > after.length ? before : after;
  const marks = tokens.filter((token) => token === "[x]" || token === "[ ]").length;
  return { pairs, unpaired: marks - pairs.length };
}

// The check of a reply against the option words of the page, in reading order (review R-A of 2026-11-28). The marked
// option words of the reply, line by line, must be the option words of the text layer, in the same order, each with the
// state of the text layer where code knows it. The result names no word, so that no text of the page goes into a
// reason.
// complete: each box of the page has an option word and a known state (pageOptions). Only then does a mark that pairs
// with no option word count as extra, because a box with no word cannot pair.
export function checkPageReply(lines: readonly string[], options: readonly OptionWord[], complete = false): ReplyCheck {
  const words = new Set(options.map((option) => option.word));
  const normal = normalizeReplyLines(lines);
  const read = normal.map((line) => pairsOf(line, words));
  const given = read.flatMap((line) => line.pairs);
  let missing = 0;
  let extra = normal.reduce((sum, line) => sum + strayMarks(line), 0);
  if (complete) {
    const marks = normal.reduce((sum, line) => sum + [...line.matchAll(MARKS)].length, 0);
    const unpaired = read.reduce((sum, line) => sum + line.unpaired, 0);
    extra += Math.max(unpaired, marks - options.length);
  }
  for (const word of words) {
    const wanted = options.filter((option) => option.word === word).length;
    const got = given.filter((pair) => pair.word === word).length;
    missing += Math.max(0, wanted - got);
    extra += Math.max(0, got - wanted);
  }
  const sameWords = given.length === options.length && given.every((pair, index) => pair.word === options[index]!.word);
  const wrong = sameWords ? given.filter((pair, index) => options[index]!.state !== null && options[index]!.state !== pair.state).length : 0;
  const order = !sameWords && missing === 0 && extra === 0;
  return missing === 0 && extra === 0 && wrong === 0 && !order ? { ok: true } : { ok: false, missing, wrong, extra, order };
}

// Why a page that the vision model read is "unchecked": it has no text layer, its text layer gives no tick box with an
// option word, or code checked only part of it, because a box has no known state or no option word.
export type UncheckedReason = "no-text" | "no-option" | "partial";

// The judgement of one reply. read: code checked each box of the page, and the reply matched each one (Nic's decision
// of 2026-11-28). unchecked: the reply passed the checks that code could make. not-read: the reply failed the check.
export type PageJudgement =
  | { status: "read" }
  | { status: "unchecked"; unchecked: UncheckedReason }
  | { status: "not-read"; missing: number; wrong: number; extra: number; order: boolean };

// The judgement of the reply of one page not read, with the reason of the layout, the option words of its text layer,
// and whether they are complete (pageOptions). The browser and the vision runner of eval/ use it.
export function judgePage(reason: UnreadReason, lines: readonly string[], options: readonly OptionWord[], complete: boolean): PageJudgement {
  // A page with no text layer has no option words, and no check (Nic's decision 2).
  if (reason === "no-text") return { status: "unchecked", unchecked: "no-text" };
  const check = checkPageReply(lines, options, complete);
  if (!check.ok) return { status: "not-read", missing: check.missing, wrong: check.wrong, extra: check.extra, order: check.order };
  if (complete) return { status: "read" };
  return { status: "unchecked", unchecked: options.length === 0 ? "no-option" : "partial" };
}

// "[X]" as "[x]". Only the case of the mark changes.
function foldMarks(line: string): string {
  return line.replace(/\[X\]/g, "[x]");
}

// A page that the vision model read: the page not read, the lines of the reply, and whether code checked them against
// the text layer. checked is true only for a complete page (pageOptions) whose reply passed the check.
export type VisionRead = { unread: UnreadPage; lines: readonly string[]; checked: boolean };

// The place of a page that the vision model read, in the merged text: from its header to the end of its last line.
// file is the name of the PDF of a bundle that holds the page (Task 18g). A single PDF has no file.
export type VisionPage = { page: number; start: number; end: number; checked: boolean; file?: string };

export type VisionMerge = { text: string; pages: VisionPage[]; tooLong: number[] };

// The header of a page that the vision model read (Nic's decision 3 of 2026-11-28).
export function visionHeader(page: number, checked: boolean): string {
  return checked
    ? `Page ${page} (read by the vision model from an image of the page)`
    : `Page ${page} (read by the vision model from an image of the page. Assist could not check each tick box against a text layer.)`;
}

// Control characters other than the tab are removed. A line break in a line of the reply starts a new line.
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

function blockOf(read: VisionRead): string {
  return [visionHeader(read.unread.page, read.checked), ...normalizeReplyLines(read.lines)].join("\n");
}

function count(text: string): number {
  let total = 0;
  for (const _ of text) total += 1;
  return total;
}

// The transcript with the text of each page read in place of its block. A page whose text would take the transcript
// past maxCharacters stays not read, and its number goes into tooLong. Code never cuts text. The pages go in page
// order, so a later page is the one that stays not read.
export function mergeVisionPages(text: string, reads: readonly VisionRead[], maxCharacters: number): VisionMerge {
  // The block of each page in the transcript. A block starts the text, or follows a blank line.
  const found = reads
    .map((read) => {
      const block = unreadBlock(read.unread);
      let at = text.startsWith(block) ? 0 : -1;
      if (at === -1) {
        const after = text.indexOf(`\n\n${block}`);
        at = after === -1 ? -1 : after + 2;
      }
      return { read, block, at };
    })
    .filter((entry) => entry.at !== -1)
    .sort((a, b) => a.at - b.at);
  let total = count(text);
  const chosen: { read: VisionRead; block: string; at: number; text: string }[] = [];
  const tooLong: number[] = [];
  for (const entry of found) {
    const replacement = blockOf(entry.read);
    const next = total - count(entry.block) + count(replacement);
    if (next > maxCharacters) {
      tooLong.push(entry.read.unread.page);
      continue;
    }
    total = next;
    chosen.push({ ...entry, text: replacement });
  }
  let out = "";
  let from = 0;
  const pages: VisionPage[] = [];
  for (const entry of chosen) {
    out += text.slice(from, entry.at);
    const start = out.length;
    out += entry.text;
    pages.push({ page: entry.read.unread.page, start, end: out.length, checked: entry.read.checked });
    from = entry.at + entry.block.length;
  }
  out += text.slice(from);
  return { text: out, pages, tooLong };
}

// The mark of a fact whose quote is on a page that the vision model read: the page, and whether code checked it.
export type VisionMark = { page: number; checked: boolean; file?: string };

// The mark of a quote: the first page that the vision model read and that the quote overlaps, or null (review O1). The
// mark is not checked when any page that the quote overlaps is not checked. The quote is a QuoteSpan of review.ts,
// which imports this module.
export function visionMarkOf(pages: readonly VisionPage[] | undefined, quote: { start: number; end: number; line: number } | null): VisionMark | null {
  if (pages === undefined || quote === null) return null;
  const overlapped = pages.filter((entry) => quote.start < entry.end && quote.end > entry.start).sort((a, b) => a.start - b.start);
  const first = overlapped[0];
  if (first === undefined) return null;
  return { page: first.page, checked: overlapped.every((entry) => entry.checked), ...(first.file === undefined ? {} : { file: first.file }) };
}
