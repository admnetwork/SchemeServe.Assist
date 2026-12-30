import type { Inline } from "../chat/markdown-blocks";

// The marks in a line of a Markdown file (slice 19 Task 25): bold and italic text in the two forms, code, a backslash before a
// sign, and the signs of HTML such as &amp;. The files that Assist makes have all of them. A chat reply has its own reader
// (markdown-blocks.ts). A link, an image, and raw HTML stay as text. The reader goes over the text one time, so a long line
// cannot make it slow.

// A cell of a Markdown table has no other sign for a new line, and the specification for the build uses it. In a cell it gives
// a line end, and no element. In code, and after a backslash, it stays as text.
const CELL_BREAK = /<br\s*\/?>/iy;

const ESCAPED = /[!-/:-@[-`{-~]/;
const WORD = /[\p{L}\p{N}]/u;
const SPACE = /\s/;
// A longer run of marks is text, such as a line to write on.
const MAX_RUN = 3;
// The most marks inside each other.
const MAX_DEPTH = 8;

const SIGN = /&(?:#(\d{1,7})|#[xX]([\da-fA-F]{1,6})|([a-zA-Z]{2,6}));/y;
const SIGNS: ReadonlyMap<string, string> = new Map(
  Object.entries({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", pound: "£", euro: "€", ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", hellip: "…", bull: "•" }),
);

type Style = "bold" | "italic";
// left: the signs of the run that belong to no pair. ends and starts: the pairs that end or start here, the inner one first.
type Run = { mark: string; left: number; opens: boolean; closes: boolean; ends: Style[]; starts: Style[] };
type Item = string | { code: string } | Run;

const isRun = (item: Item): item is Run => typeof item !== "string" && "mark" in item;

function signAt(text: string, at: number): { value: string; end: number } | undefined {
  SIGN.lastIndex = at;
  const found = SIGN.exec(text);
  if (found === null) return undefined;
  const [, decimal, hex, name] = found;
  const code = decimal !== undefined ? Number(decimal) : hex !== undefined ? Number.parseInt(hex, 16) : undefined;
  const value = code === undefined ? SIGNS.get(name!) : code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : undefined;
  return value === undefined ? undefined : { value, end: SIGN.lastIndex };
}

// The end of each run of backticks that has a later run of the same length: the place of that run.
function codeEnds(text: string): Map<number, number> {
  const ends = new Map<number, number>();
  const later = new Map<number, number>();
  for (const { 0: run, index } of [...text.matchAll(/`+/g)].reverse()) {
    const end = later.get(run.length);
    if (end !== undefined) ends.set(index, end);
    later.set(run.length, index);
  }
  return ends;
}

function breakEnd(text: string, at: number): number | undefined {
  CELL_BREAK.lastIndex = at;
  return CELL_BREAK.test(text) ? CELL_BREAK.lastIndex : undefined;
}

function itemsOf(text: string, isCell: boolean): Item[] {
  const items: Item[] = [];
  const ends = codeEnds(text);
  let words = "";
  const add = (item: Item) => {
    if (words !== "") items.push(words);
    words = "";
    items.push(item);
  };
  let at = 0;
  while (at < text.length) {
    const char = text[at]!;
    const next = text[at + 1];
    if (char === "\\" && next !== undefined && (next === "\n" || ESCAPED.test(next))) {
      words += next;
      at += 2;
    } else if (char === "`") {
      let from = at;
      while (text[from] === "`") from += 1;
      const end = ends.get(at);
      if (end === undefined) words += text.slice(at, from);
      else {
        const code = text.slice(from, end);
        add({ code: code.startsWith(" ") && code.endsWith(" ") && code.trim() !== "" ? code.slice(1, -1) : code });
      }
      at = end === undefined ? from : end + from - at;
    } else if (char === "*" || char === "_") {
      let end = at;
      while (text[end] === char) end += 1;
      const before = text[at - 1] ?? " ";
      const after = text[end] ?? " ";
      // "_" inside a word is a part of a name, such as a system ID.
      const opens = !SPACE.test(after) && (char === "*" || !WORD.test(before));
      const closes = !SPACE.test(before) && (char === "*" || !WORD.test(after));
      if (end - at > MAX_RUN || (!opens && !closes)) words += text.slice(at, end);
      else add({ mark: char, left: end - at, opens, closes, ends: [], starts: [] });
      at = end;
    } else {
      const lineEnd = isCell && char === "<" ? breakEnd(text, at) : undefined;
      const sign = lineEnd !== undefined ? { value: "\n", end: lineEnd } : char === "&" ? signAt(text, at) : undefined;
      words += sign?.value ?? char;
      at = sign?.end ?? at + 1;
    }
  }
  if (words !== "") items.push(words);
  return items;
}

// Finds the pairs. An open run inside a pair, with no end there, stays as text. open counts the open runs of each mark, so a
// run with no start needs no search.
function pair(items: readonly Item[]): void {
  const stack: Run[] = [];
  const open: Record<string, number> = { "*": 0, _: 0 };
  for (const item of items) {
    if (!isRun(item)) continue;
    while (item.closes && item.left > 0 && open[item.mark]! > 0) {
      while (stack[stack.length - 1]!.mark !== item.mark) open[stack.pop()!.mark]! -= 1;
      const start = stack[stack.length - 1]!;
      const isBold = start.left >= 2 && item.left >= 2;
      const style = isBold ? "bold" : "italic";
      start.starts.push(style);
      item.ends.push(style);
      start.left -= isBold ? 2 : 1;
      item.left -= isBold ? 2 : 1;
      if (start.left === 0) {
        stack.pop();
        open[item.mark]! -= 1;
      }
    }
    if (item.opens && item.left > 0 && stack.length < MAX_DEPTH) {
      stack.push(item);
      open[item.mark]! += 1;
    }
  }
}

export function readFileInline(text: string, isCell = false): Inline[] {
  const items = itemsOf(text, isCell);
  pair(items);
  const root: Inline[] = [];
  const stack = [root];
  const add = (part: string) => {
    const parts = stack[stack.length - 1]!;
    if (typeof parts[parts.length - 1] === "string") parts[parts.length - 1] += part;
    else parts.push(part);
  };
  for (const item of items) {
    if (typeof item === "string") add(item);
    else if (!isRun(item)) stack[stack.length - 1]!.push(item);
    else {
      item.ends.forEach(() => stack.pop());
      if (item.left > 0) add(item.mark.repeat(item.left));
      for (const style of [...item.starts].reverse()) {
        const inner: Inline[] = [];
        stack[stack.length - 1]!.push(style === "bold" ? { bold: inner } : { italic: inner });
        stack.push(inner);
      }
    }
  }
  return root;
}
