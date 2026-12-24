import { writeDocx, type DocxBlock, type DocxHeadingLevel } from "../office/docx";
import { localDate } from "../quote/quote-answers";

// The files of a clean copy (slice 13 Task 43). They come from the text of the copy only. So they hold no original file, name
// of it, property, comment, or image. The name of the file has the date only.

const HEADER = "Clean copy: made-up values stand in place of personal data. Assist can miss a value.";
// The writer refuses a column that is too narrow for one character.
const MAX_COLUMNS = 20;

// A text that the reader sees, and the place of each of its characters in the text of the copy.
export type Shown = { text: string; at: readonly number[] };

// The blocks go to the writer. shown has each text of the same blocks, so the search of the copy reads what the DOCX shows.
export type CleanDocument = { blocks: DocxBlock[]; shown: Shown[] };

const part = ({ text, at }: Shown, start: number, end: number): Shown => ({ text: text.slice(start, end), at: at.slice(start, end) });
const join = (all: readonly Shown[], mark: string): Shown => ({
  text: all.map(({ text }) => text).join(mark),
  at: all.flatMap(({ at }, index) => (index === 0 ? at : [...Array.from(mark, () => at[0] ?? 0), ...at])),
});

// The text with no marks: each match goes, but its first group stays.
export function withoutMarks(line: Shown, marks: RegExp): Shown {
  const kept: Shown[] = [];
  let from = 0;
  for (const match of line.text.matchAll(marks)) {
    kept.push(part(line, from, match.index));
    if (match[1] !== undefined) kept.push(part(line, match.index + match[0].indexOf(match[1]), match.index + match[0].indexOf(match[1]) + match[1].length));
    from = match.index + match[0].length;
  }
  if (from === 0) return line;
  kept.push(part(line, from, line.text.length));
  return join(kept, "");
}

const trimmed = (line: Shown): Shown => part(line, line.text.length - line.text.trimStart().length, Math.max(line.text.length - line.text.trimStart().length, line.text.trimEnd().length));

const ITEM = /^(\s*(?:([-*+])|\d+[.)])\s+)(.*)$/;
const HEADING = /^((#{1,6})[ \t]+)(.*?)[ \t]*#*[ \t]*$/;
const isRow = ({ text }: Shown) => /^\s*\|.*\|\s*$/.test(text);
const plainLine = (line: Shown) => withoutMarks(line, /\*\*|__|\\([\\`*_{}[\]()#+.!|<>&~-])/g);

function cellsOf(row: Shown): Shown[] {
  const line = trimmed(row);
  const cells: Shown[] = [];
  let from = 1;
  for (const { index } of line.text.matchAll(/(?<!\\)\|/g)) {
    if (index === 0) continue;
    cells.push(plainLine(trimmed(part(line, from, index))));
    from = index + 1;
  }
  return cells;
}

function tableOf(lines: readonly Shown[]): { block: DocxBlock; shown: Shown[] } {
  const text = join(lines.map(plainLine), "\n");
  const asText = { block: { kind: "paragraph", text: text.text } as const, shown: [text] };
  const rule = lines[1]?.text;
  if (rule === undefined || !/^[\s|:-]+$/.test(rule) || !rule.includes("-")) return asText;
  const head = cellsOf(lines[0]!);
  const rows = lines.slice(2).map(cellsOf);
  if (head.length > MAX_COLUMNS || rows.some((row) => row.length > head.length)) return asText;
  const textsOf = (row: readonly Shown[]) => row.map((cell) => cell.text);
  return { block: { kind: "table", head: textsOf(head), rows: rows.map(textsOf) }, shown: [...head, ...rows.flat()] };
}

// The blocks of the text. It reads headings, lists, and tables. Each other line stays a line.
export function cleanDocument(text: string): CleanDocument {
  const lines: Shown[] = [];
  for (const { 0: line, index } of text.matchAll(/[^\r\n]+|(?<=\n|^)(?=\r?\n)/g)) lines.push({ text: line, at: Array.from({ length: line.length }, (_, at) => index + at) });
  const blocks: DocxBlock[] = [];
  const shown: Shown[] = [];
  const takeWhile = (from: number, test: (line: Shown) => boolean) => {
    let end = from;
    while (end < lines.length && test(lines[end]!)) end += 1;
    return end;
  };
  for (let at = 0; at < lines.length; ) {
    const line = lines[at]!;
    const heading = HEADING.exec(line.text);
    const item = ITEM.exec(line.text);
    let end = at + 1;
    if (heading !== null) {
      const title = plainLine(part(line, heading[1]!.length, heading[1]!.length + heading[3]!.length));
      blocks.push({ kind: "heading", level: Math.min(heading[2]!.length, 4) as DocxHeadingLevel, text: title.text });
      shown.push(title);
    } else if (isRow(line)) {
      end = takeWhile(at, isRow);
      const table = tableOf(lines.slice(at, end));
      blocks.push(table.block);
      shown.push(...table.shown);
    } else if (item !== null) {
      const ordered = item[2] === undefined;
      end = takeWhile(at, (one) => {
        const match = ITEM.exec(one.text);
        return match !== null && (match[2] === undefined) === ordered;
      });
      const items = lines.slice(at, end).map((one) => plainLine(part(one, ITEM.exec(one.text)![1]!.length, one.text.length)));
      blocks.push({ kind: "list", ordered, items: items.map((one) => one.text) });
      shown.push(...items);
    } else if (line.text.trim() !== "") {
      end = takeWhile(at, (one) => one.text.trim() !== "" && !HEADING.test(one.text) && !isRow(one) && !ITEM.test(one.text));
      const paragraph = join(lines.slice(at, end).map(plainLine), "\n");
      blocks.push({ kind: "paragraph", text: paragraph.text });
      shown.push(paragraph);
    }
    at = end;
  }
  return { blocks, shown };
}

export const cleanDocx = ({ blocks }: CleanDocument, date: Date): Uint8Array<ArrayBuffer> => writeDocx({ title: "Clean copy", date, header: HEADER, blocks });

// All the texts of the DOCX in one text. A mark that is no letter stands between two of them.
export const textOfDocx = ({ shown }: CleanDocument): Shown => join(shown, "\n");

export const cleanFileName = (date: Date, extension: "md" | "docx"): string => `clean-copy-${localDate(date)}.${extension}`;
