import { boxGlyph } from "./pdf-glyphs";
import { unreadBlock, type PdfPageText, type PdfTextItem, type UnreadPage } from "./pdf-layout";

// The vision fallback for the pages of a PDF that the transcript marks "not read" (slice 5 Task 18c, Nic 2026-11-28).
// The browser sends an image of each such page to a vision model, which gives the text of the page with each tick box
// as "[x]" or "[ ]" in place. The spike of 2026-11-27 showed that the model can drop an option, such as "None". So code
// checks each reply against the text layer of the page:
// - The option words of a page come from the text layer. They are there even when the layout cannot place the boxes on
//   a line (pdf-layout.ts). Each tick box takes the text item of its option on its row: the item right beside it, else
//   the nearest item on its left, else the nearest on its right. Each item serves one box only, so the second box of a
//   Yes and No table row takes no word. The option word is the first word of the item.
// - The reply must give the option word on a line with a box state, "[x]" or "[ ]", as often as the text layer holds
//   it. A box of a Yes column can stand far from its option, so the line counts, not the distance. A reply that misses
//   an option word leaves the page not read.
// - A page with no text layer, such as a scan, has no option words and no check. It is read, and marked unchecked.
// The text of each page read goes into the transcript at the place of the page, under a header that says the vision
// model read it. The spans of those pages let the review mark each fact whose quote is on such a page.
// Nothing here logs or stores a value.

// The limit of the image of one page, in characters of its data URI: 6 MiB, so about 4.5 MiB of image. The act route
// refuses a larger image. The browser renders a page at 1600 pixels on its long side as a JPEG, far under it.
export const PAGE_IMAGE_MAX_CHARS = 6 * 1024 * 1024;

// A box and a text item are on one row when their centres are within this many text heights. It is wider than the
// band of the layout (0.5), so that a box on a line of its own still finds its option.
const ROW_BAND = 1;
// An item right beside a box: within this many text heights of its edge, on either side.
const BESIDE = 3;
// An item touches a box at an overlap under this many text heights.
const TOUCH = 0.15;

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

type Gap = { item: PdfTextItem; gap: number };

// The item of the option of a box that is an item of its own, among the text items of its row that no other box took.
function optionItem(box: PdfTextItem, texts: readonly PdfTextItem[], taken: ReadonlySet<PdfTextItem>): PdfTextItem | null {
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
    if (gapAfter >= -TOUCH * size) after.push({ item: other, gap: Math.max(0, gapAfter) });
    else if (gapBefore >= -TOUCH * size) before.push({ item: other, gap: Math.max(0, gapBefore) });
  }
  const nearest = (list: Gap[]) => list.sort((a, b) => a.gap - b.gap)[0];
  const beside = nearest([...after, ...before].filter((entry) => entry.gap <= BESIDE * Math.max(height, heightOf(entry.item))));
  return (beside ?? nearest(before) ?? nearest(after))?.item ?? null;
}

// The option words of a page, one for each tick box that has an option on its row. A box in an item with text takes
// the word after it in the item, else the word before it. A box that is an item of its own takes the first word of the
// item of its option (optionItem). The boxes of a row go from left to right, so the first box takes an item first.
export function optionWords(page: PdfPageText): string[] {
  const words: { word: string; y: number; x: number }[] = [];
  const texts = page.items.filter((item) => firstWord(textOf(item)) !== null && ![...item.text.trim()].every((char) => isBox(item.font, char)));
  const boxes = page.items.filter((item) => item.text.trim() !== "" && [...item.text.trim()].every((char) => isBox(item.font, char)));
  // Mixed items: a box and its word in one item.
  for (const item of texts) {
    const chars = [...item.text];
    chars.forEach((char, index) => {
      if (!isBox(item.font, char)) return;
      const rest = chars.slice(index + 1);
      const next = rest.findIndex((other) => isBox(item.font, other));
      const word = firstWord((next === -1 ? rest : rest.slice(0, next)).join("")) ?? lastWord(chars.slice(0, index).join(""));
      if (word !== null) words.push({ word, y: item.y, x: item.x + index });
    });
  }
  const taken = new Set<PdfTextItem>(texts.filter((item) => [...item.text].some((char) => isBox(item.font, char))));
  const ordered = [...boxes].sort((a, b) => b.y - a.y || a.x - b.x);
  for (const box of ordered) {
    const item = optionItem(box, texts, taken);
    if (item === null) continue;
    taken.add(item);
    const word = firstWord(textOf(item));
    if (word !== null) words.push({ word, y: box.y, x: box.x });
  }
  return words.sort((a, b) => b.y - a.y || a.x - b.x).map((entry) => entry.word);
}

export type ReplyCheck = { ok: true } | { ok: false; missing: number };

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const BOX_MARK = /\[[x ]\]/u;

// The count of times that a word stands as a whole word on a line of the reply that has a box state.
function boxedCount(lines: readonly string[], word: string): number {
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escape(word)}(?![\\p{L}\\p{N}])`, "gu");
  let count = 0;
  for (const line of lines) if (BOX_MARK.test(line)) count += [...line.matchAll(pattern)].length;
  return count;
}

// The check of a reply against the option words of the page. Each option word must stand on a line with a box state,
// "[x]" or "[ ]", as often as the text layer holds it. missing is the count of option words with no box state. The result
// names no word, so that no text of the page goes into a reason.
export function checkPageReply(lines: readonly string[], options: readonly string[]): ReplyCheck {
  const wanted = new Map<string, number>();
  for (const word of options) wanted.set(word, (wanted.get(word) ?? 0) + 1);
  const folded = lines.map(foldMarks);
  let missing = 0;
  for (const [word, count] of wanted) missing += Math.max(0, count - boxedCount(folded, word));
  return missing === 0 ? { ok: true } : { ok: false, missing };
}

// "[X]" as "[x]". Only the case of the mark changes.
function foldMarks(line: string): string {
  return line.replace(/\[X\]/g, "[x]");
}

// A page that the vision model read: the page not read, the lines of the reply, and whether code checked them against
// the text layer. checked is false for a page with no text layer.
export type VisionRead = { unread: UnreadPage; lines: readonly string[]; checked: boolean };

// The place of a page that the vision model read, in the merged text: from its header to the end of its last line.
export type VisionPage = { page: number; start: number; end: number; checked: boolean };

export type VisionMerge = { text: string; pages: VisionPage[]; tooLong: number[] };

// The header of a page that the vision model read (Nic's decision 3 of 2026-11-28).
export function visionHeader(page: number, checked: boolean): string {
  return checked
    ? `Page ${page} (read by the vision model from an image of the page)`
    : `Page ${page} (read by the vision model from an image of the page. Assist could not check it against a text layer.)`;
}

// Control characters other than the tab are removed. A line break in a line of the reply starts a new line.
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/g;

function blockOf(read: VisionRead): string {
  const lines = read.lines.flatMap((line) => foldMarks(line).replace(/\r\n?/g, "\n").split("\n")).map((line) => line.replace(CONTROL, ""));
  return [visionHeader(read.unread.page, read.checked), ...lines].join("\n");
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
export type VisionMark = { page: number; checked: boolean };

// The mark of a quote: the page that the vision model read and that holds the start of the quote, or null.
// The quote is a QuoteSpan of review.ts, which imports this module.
export function visionMarkOf(pages: readonly VisionPage[] | undefined, quote: { start: number; end: number; line: number } | null): VisionMark | null {
  if (pages === undefined || quote === null) return null;
  const page = pages.find((entry) => quote.start >= entry.start && quote.start < entry.end);
  return page === undefined ? null : { page: page.page, checked: page.checked };
}
