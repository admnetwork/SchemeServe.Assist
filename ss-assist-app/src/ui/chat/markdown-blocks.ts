// The reader of the small part of Markdown that a chat reply can use: paragraphs, headings, lists, bold text, code,
// tables, quotes, and rules (slice 13 Task 10). It gives data, and Markdown.tsx makes the elements. Each other mark stays as text, such as
// a link, an image, or HTML. Each function reads the text one time, so a long reply cannot make it slow.
// The file viewer uses the same blocks (slice 19 Task 25).

export type Inline = string | { code: string } | { bold: Inline[] } | { italic: Inline[] };

export type ListBlock = { kind: "list"; ordered: boolean; from: number; items: { parts: (string | ListBlock)[] }[] };

export type Block =
  | { kind: "paragraph" | "code"; text: string }
  | { kind: "heading"; level: number; text: string }
  | { kind: "quote"; blocks: Block[] }
  // A line across the reply, from a line such as "---".
  | { kind: "rule" }
  // rows holds the source line of each row. See cellsOf.
  | { kind: "table"; head: string[]; rows: string[] }
  | ListBlock;

// The most levels of a list. A deeper item goes in the last level.
const MAX_DEPTH = 8;

// The most quotes inside each other. A deeper mark stays as text.
const MAX_QUOTES = 4;

// The most columns of a table in a file. The browser needs very much time for the layout of a table with thousands of columns.
export const MAX_COLUMNS = 100;

const FENCE = /^\s*(`{3,}|~{3,})(.*)$/;
const HEADING = /^ {0,3}(#{1,6})\s+(\S.*)$/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s(.*)$/;
const QUOTE = /^ {0,3}> ?/;
// A line that means "more than", such as "> 3 in 5 years" or ">£50,000". It opens no quote, because the text would lose the sign
// and change its meaning. A numbered item after the mark is still a quote.
const MORE_THAN = /^ {0,3}>\s*(?:=|[-+]?\s*[£$€]|[-+]?[.,]?\d(?!\d{0,8}[.)]\s))/;
const DASHES = /^:?-+:?$/;

// A real value in place of a label (slice 13 Task 12). Each mark of it goes to a private character, so that this reader never
// takes it for Markdown. A line end becomes a space. plainText gives the marks back, for the text of an element.
const PRIVATE = 0xe000;

export function literalText(value: string): string {
  return value.replace(/\s+/g, " ").replace(/[!-/:-@[-`{-~]/g, (mark) => String.fromCharCode(PRIVATE + mark.charCodeAt(0)));
}

export function plainText(text: string): string {
  return text.replace(/[\ue021-\ue07e]/g, (mark) => String.fromCharCode(mark.charCodeAt(0) - PRIVATE));
}

const isBlank = (line: string): boolean => line.trim() === "";

// The width of the space before the text. A tab counts as four.
function indentOf(line: string): number {
  let width = 0;
  for (const mark of line) {
    if (mark === " ") width += 1;
    else if (mark === "\t") width += 4;
    else break;
  }
  return width;
}

const isRule = (line: string): boolean => indentOf(line) <= 3 && /^(-{3,}|\*{3,}|_{3,})$/.test(line.replace(/[ \t]/g, ""));

// The cells of a table line. "\|" is a pipe inside a cell.
export function cellsOf(line: string): string[] {
  const cells = [""];
  const text = line.trim();
  for (let at = text.startsWith("|") ? 1 : 0; at < text.length; at += 1) {
    if (text[at] === "\\" && text[at + 1] === "|") {
      cells[cells.length - 1] += "|";
      at += 1;
    } else if (text[at] === "|") {
      if (at < text.length - 1) cells.push("");
    } else cells[cells.length - 1] += text[at];
  }
  return cells.map((cell) => cell.trim());
}

// The number of the columns that a table of a file shows. A row shows no cell after them.
export const columnsOf = (head: readonly string[]): number => Math.min(head.length, MAX_COLUMNS);

// True when a table of a file has a cell that does not show.
export function leavesCellsOut(blocks: readonly Block[]): boolean {
  return blocks.some((block) => {
    if (block.kind === "quote") return leavesCellsOut(block.blocks);
    if (block.kind !== "table") return false;
    const columns = columnsOf(block.head);
    return block.head.length > columns || block.rows.some((line) => cellsOf(line).length > columns);
  });
}

type Fence = { mark: string; info: string };

function fenceOf(line: string): Fence | null {
  const match = FENCE.exec(line);
  return match && !match[2].includes("`") ? { mark: match[1], info: match[2] } : null;
}

// The head of the table that starts at a line, or null. rowsAt is the line of the first row.
// While the reply is open, the line under the head can still come, so a line that starts with a pipe is a table.
function tableAt(lines: readonly string[], at: number, open: boolean): { head: string[]; rowsAt: number } | null {
  const line = lines[at];
  if (!line.includes("|")) return null;
  const next = lines[at + 1];
  if (next !== undefined && next.includes("-")) {
    const head = cellsOf(line);
    const dashes = cellsOf(next);
    if (dashes.length === head.length && dashes.every((cell) => DASHES.test(cell))) return { head, rowsAt: at + 2 };
  }
  const last = lines.length - 1;
  const canCome = open && line.trimStart().startsWith("|") && (at === last || (at + 1 === last && /^[\s|:-]*$/.test(next)));
  return canCome ? { head: cellsOf(line), rowsAt: lines.length } : null;
}

// Read the list that starts at a line. The lists of the open items are in levels, the outer one first.
function listAt(lines: readonly string[], start: number, open: boolean): { block: ListBlock; end: number } {
  const listOf = (mark: string): ListBlock => {
    const ordered = /\d/.test(mark);
    return { kind: "list", ordered, from: ordered ? Number.parseInt(mark, 10) : 1, items: [] };
  };
  const first = ITEM.exec(lines[start]);
  const block = listOf(first?.[2] ?? "-");
  const levels = [{ list: block, indent: indentOf(lines[start]) }];
  let at = start;
  while (at < lines.length) {
    if (isBlank(lines[at])) {
      // The list goes on after blank lines when its next line is an item or has an indent.
      let next = at;
      while (next < lines.length && isBlank(lines[next])) next += 1;
      if (next === lines.length) break;
      if (!ITEM.test(lines[next]) && indentOf(lines[next]) <= levels[0].indent) break;
      at = next;
    }
    const line = lines[at];
    if (isRule(line) || fenceOf(line) || tableAt(lines, at, open)) break;
    const indent = indentOf(line);
    const item = ITEM.exec(line);
    if (item) {
      while (levels.length > 1 && indent < levels[levels.length - 1].indent) levels.pop();
      let top = levels[levels.length - 1];
      const next = listOf(item[2]);
      if (at > start && indent > top.indent + 1 && levels.length < MAX_DEPTH) {
        top.list.items[top.list.items.length - 1].parts.push(next);
        top = { list: next, indent };
        levels.push(top);
      } else if (top.list.ordered !== next.ordered && levels.length === 1) {
        break;
      } else if (top.list.ordered !== next.ordered) {
        levels.pop();
        levels[levels.length - 1].list.items[levels[levels.length - 1].list.items.length - 1].parts.push(next);
        top = { list: next, indent };
        levels.push(top);
      }
      top.list.items.push({ parts: [item[3]] });
    } else {
      if (indent <= levels[0].indent) break;
      while (levels.length > 1 && indent <= levels[levels.length - 1].indent) levels.pop();
      const { items } = levels[levels.length - 1].list;
      const { parts } = items[items.length - 1];
      const last = parts[parts.length - 1];
      if (typeof last === "string") parts[parts.length - 1] = `${last}\n${line.trim()}`;
      else parts.push(line.trim());
    }
    at += 1;
  }
  return { block, end: at };
}

// The blocks of some lines, each with the line where it starts. quotes is the number of the quotes that a line can still open.
function blocksOf(lines: readonly string[], open: boolean, quotes = MAX_QUOTES): { block: Block; line: number }[] {
  const found: { block: Block; line: number }[] = [];
  const isQuote = (line: string): boolean => quotes > 0 && QUOTE.test(line) && !MORE_THAN.test(line);
  let at = 0;
  while (at < lines.length) {
    const start = at;
    const line = lines[at];
    if (isBlank(line)) {
      at += 1;
      continue;
    }
    if (isQuote(line)) {
      const quoted: string[] = [];
      for (; at < lines.length && QUOTE.test(lines[at]); at += 1) quoted.push(lines[at].replace(QUOTE, ""));
      // More text can come in the last quote only. A line end can stand after it.
      const isAtEnd = at === lines.length || (at === lines.length - 1 && lines[at] === "");
      found.push({ block: { kind: "quote", blocks: blocksOf(quoted, open && isAtEnd, quotes - 1).map(({ block }) => block) }, line: start });
      continue;
    }
    const fence = fenceOf(line);
    if (fence) {
      const indent = line.length - line.trimStart().length;
      const code: string[] = [];
      for (at += 1; at < lines.length; at += 1) {
        const end = lines[at].trim();
        if (end.startsWith(fence.mark) && end === fence.mark[0].repeat(end.length)) break;
        const spaces = lines[at].length - lines[at].trimStart().length;
        code.push(lines[at].slice(Math.min(indent, spaces)));
      }
      at += 1;
      found.push({ block: { kind: "code", text: code.join("\n") }, line: start });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      at += 1;
      found.push({ block: { kind: "heading", level: heading[1].length, text: heading[2] }, line: start });
      continue;
    }
    const table = tableAt(lines, at, open);
    if (table) {
      const rows: string[] = [];
      for (at = table.rowsAt; at < lines.length && lines[at].includes("|"); at += 1) rows.push(lines[at]);
      found.push({ block: { kind: "table", head: table.head, rows }, line: start });
      continue;
    }
    if (isRule(line)) {
      at += 1;
      found.push({ block: { kind: "rule" }, line: start });
      continue;
    }
    if (ITEM.test(line)) {
      const list = listAt(lines, at, open);
      at = list.end;
      found.push({ block: list.block, line: start });
      continue;
    }
    const text = [line.trim()];
    for (at += 1; at < lines.length; at += 1) {
      const next = lines[at];
      const item = ITEM.exec(next);
      // A number other than 1 does not start a list inside a paragraph, such as a year at the start of a line.
      if (isBlank(next) || isQuote(next) || isRule(next) || fenceOf(next) || HEADING.test(next) || (item && (!/\d/.test(item[2]) || Number.parseInt(item[2], 10) === 1)) || tableAt(lines, at, open)) break;
      text.push(next.trim());
    }
    found.push({ block: { kind: "paragraph", text: text.join("\n") }, line: start });
  }
  return found;
}

const linesOf = (text: string): string[] => text.split("\n").map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line));

// open is true while more text can come.
export function readBlocks(text: string, open: boolean): Block[] {
  return blocksOf(linesOf(text), open).map(({ block }) => block);
}

// The blocks of a text that grows. More text cannot change the first kept blocks. restAt is the place in the text after them.
export type Blocks = { text: string; blocks: Block[]; kept: number; restAt: number };

// Read a text that goes on from the last one. Only the text after the kept blocks is read again, and a kept block keeps
// its object, so that React does not render it again.
// A block is kept when the next block has two complete lines. The reader looks at most one line ahead to choose the kind of
// a block, so no more text can join the two blocks.
export function growBlocks(last: Blocks | undefined, text: string, open: boolean): Blocks {
  const from = last !== undefined && text.startsWith(last.text) ? last : { blocks: [], kept: 0, restAt: 0 };
  const rest = text.slice(from.restAt);
  const lines = linesOf(rest);
  const found = blocksOf(lines, open);
  const blocks = from.blocks.slice(0, from.kept);
  for (const { block } of found) blocks.push(block);
  let next = found.length - 1;
  while (next > 0 && lines.length - 1 - found[next].line < 2) next -= 1;
  if (next <= 0) return { text, blocks, kept: from.kept, restAt: from.restAt };
  let at = 0;
  for (let line = 0; line < found[next].line; line += 1) at = rest.indexOf("\n", at) + 1;
  return { text, blocks, kept: from.kept + next, restAt: from.restAt + at };
}

type Mark = { mark: string; opens: boolean; closes: boolean };

// The code spans of a text, and the text between them. A span ends at the next run of the same number of backticks.
function codeSpans(text: string): (string | { code: string })[] {
  const runs = [...text.matchAll(/`+/g)].map((match) => ({ at: match.index, size: match[0].length }));
  const next: number[] = [];
  const seen = new Map<number, number>();
  for (let n = runs.length - 1; n >= 0; n -= 1) {
    next[n] = seen.get(runs[n].size) ?? -1;
    seen.set(runs[n].size, n);
  }
  const parts: (string | { code: string })[] = [];
  let from = 0;
  for (let n = 0; n < runs.length; n += 1) {
    if (next[n] === -1) continue;
    const { at, size } = runs[n];
    const end = runs[next[n]].at;
    if (at > from) parts.push(text.slice(from, at));
    const code = text.slice(at + size, end);
    parts.push({ code: code.startsWith(" ") && code.endsWith(" ") && !isBlank(code) ? code.slice(1, -1) : code });
    from = end + size;
    n = next[n];
  }
  if (from < text.length) parts.push(text.slice(from));
  return parts;
}

// The bold text and the code of a text. A mark with no end stays as text.
export function readInline(text: string): Inline[] {
  const items: (string | { code: string } | Mark)[] = [];
  const spans = codeSpans(text);
  spans.forEach((span, index) => {
    if (typeof span !== "string") return items.push(span);
    let from = 0;
    for (const { 0: run, index: at } of span.matchAll(/\*+/g)) {
      if (run.length !== 2 && run.length !== 3) continue;
      if (at > from) items.push(span.slice(from, at));
      from = at + run.length;
      // A code span beside the mark is not a space.
      const before = at === 0 ? index > 0 : !/\s/.test(span[at - 1]);
      const after = from === span.length ? index < spans.length - 1 : !/\s/.test(span[from]);
      items.push({ mark: run, opens: after, closes: before });
    }
    if (from < span.length) items.push(span.slice(from));
  });

  // The place of the end mark of each start mark.
  const ends = new Map<number, number>();
  let start = -1;
  items.forEach((item, at) => {
    if (typeof item === "string" || !("mark" in item)) return;
    const open = start === -1 ? undefined : (items[start] as Mark);
    if (open?.mark === item.mark && item.closes && at > start + 1) {
      ends.set(start, at);
      start = -1;
    } else if (open === undefined && item.opens) start = at;
  });

  const result: Inline[] = [];
  let parts = result;
  let end = -1;
  items.forEach((item, at) => {
    if (typeof item !== "string" && "code" in item) return parts.push(item);
    if (at === end) {
      parts = result;
      return;
    }
    const pair = ends.get(at);
    if (pair !== undefined) {
      const bold: Inline[] = [];
      result.push({ bold });
      parts = bold;
      end = pair;
      return;
    }
    const literal = typeof item === "string" ? item : item.mark;
    const last = parts[parts.length - 1];
    if (typeof last === "string") parts[parts.length - 1] = last + literal;
    else parts.push(literal);
  });
  return result;
}
