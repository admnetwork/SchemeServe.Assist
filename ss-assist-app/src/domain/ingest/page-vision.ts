import { boxGlyph } from "./pdf-glyphs";
import { unreadBlock, type PdfPageText, type PdfTextItem, type UnreadPage } from "./pdf-layout";

// The vision fallback for the pages of a PDF that the transcript marks "not read" (slice 5 Task 18c, Nic 2026-11-28).
// The browser sends an image of each such page to a vision model, which gives the text of the page with each tick box
// as "[x]" or "[ ]" in place. The spike of 2026-11-27 showed that the model can drop an option, such as "None". So code
// checks each reply against the text layer of the page:
// - The option words of a page are the words that stand next to a tick box in the text layer. They are there even
//   when the layout cannot place the boxes on a line (pdf-layout.ts).
// - The reply must give a box state next to each option word, as often as the text layer holds it. A reply that
//   misses one leaves the page not read.
// - A page with no text layer, such as a scan, has no option words and no check. It is read, and marked unchecked.
// The text of each page read goes into the transcript at the place of the page, under a header that says the vision
// model read it. The spans of those pages let the review mark each fact whose quote is on such a page.
// Nothing here logs or stores a value.

// A box joins a word on its row: the centres of the box and of the word are within this many text heights. It is
// wider than the band of the layout (0.5), so that a box on a line of its own still finds its word.
const ROW_BAND = 1;
// A box joins the nearest word on its row within this many text heights of its edge.
const WORD_REACH = 3;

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

// The word of a box that is an item of its own: the first word of the nearest item on its right, or the last word of
// the nearest item on its left, within WORD_REACH text heights. Null when no word is near.
function wordNear(box: PdfTextItem, items: readonly PdfTextItem[]): string | null {
  const height = heightOf(box);
  const centre = box.y + height / 2;
  const right = box.x + box.width;
  let best: { gap: number; word: string } | null = null;
  for (const other of items) {
    if (other === box) continue;
    const text = textOf(other);
    if (firstWord(text) === null) continue;
    const band = ROW_BAND * Math.max(height, heightOf(other));
    if (Math.abs(other.y + heightOf(other) / 2 - centre) > band) continue;
    const reach = WORD_REACH * Math.max(height, heightOf(other));
    const after = other.x - right;
    const before = box.x - (other.x + other.width);
    let found: { gap: number; word: string } | null = null;
    if (after >= -height * 0.15 && after <= reach) found = { gap: Math.max(0, after), word: firstWord(text) ?? "" };
    else if (before >= -height * 0.15 && before <= reach) found = { gap: Math.max(0, before), word: lastWord(text) ?? "" };
    if (found !== null && found.word !== "" && (best === null || found.gap < best.gap)) best = found;
  }
  return best?.word ?? null;
}

// The option words of a page, in the order of its items: one word for each tick box that has a word next to it. A box
// in an item with text takes the word after it in the item, else the word before it. A box that is an item of its own
// takes the nearest word on its row. A box under a column header has no word on its row, and gives none.
export function optionWords(page: PdfPageText): string[] {
  const words: string[] = [];
  for (const item of page.items) {
    const chars = [...item.text];
    const boxes = chars.flatMap((char, index) => (isBox(item.font, char) ? [index] : []));
    if (boxes.length === 0) continue;
    const ownText = firstWord(textOf(item)) !== null;
    for (const index of boxes) {
      let word: string | null;
      if (ownText) {
        const after = chars.slice(index + 1).join("");
        const nextBox = [...after].findIndex((char) => isBox(item.font, char));
        word = firstWord(nextBox === -1 ? after : [...after].slice(0, nextBox).join("")) ?? lastWord(chars.slice(0, index).join(""));
      } else word = wordNear(item, page.items);
      if (word !== null) words.push(word);
    }
  }
  return words;
}

export type ReplyCheck = { ok: true } | { ok: false; missing: number };

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const BOX_BEFORE = /\[[x ]\]\s*$/u;
const BOX_AFTER = /^\s*\[[x ]\]/u;

// The count of times that a word stands as a whole word next to a box, in the lines of a reply.
function boxedCount(lines: readonly string[], word: string): number {
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escape(word)}(?![\\p{L}\\p{N}])`, "gu");
  let count = 0;
  for (const line of lines) {
    for (const match of line.matchAll(pattern)) {
      const at = match.index;
      if (BOX_BEFORE.test(line.slice(0, at)) || BOX_AFTER.test(line.slice(at + word.length))) count += 1;
    }
  }
  return count;
}

// The check of a reply against the option words of the page. Each option word must stand next to a box state, "[x]" or
// "[ ]", as often as the text layer holds it. missing is the count of option words with no box state. The result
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

// The mark of a quote: the page that the vision model read and that holds the start of the quote, or null.
// The quote is a QuoteSpan of review.ts, which imports this module.
export function visionMarkOf(pages: readonly VisionPage[] | undefined, quote: { start: number; end: number; line: number } | null): { page: number; checked: boolean } | null {
  if (pages === undefined || quote === null) return null;
  const page = pages.find((entry) => quote.start >= entry.start && quote.start < entry.end);
  return page === undefined ? null : { page: page.page, checked: page.checked };
}
