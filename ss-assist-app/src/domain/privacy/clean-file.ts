import { writeDocx, type DocxBlock, type DocxHeadingLevel } from "../office/docx";
import { localDate } from "../quote/quote-answers";

// The files of a clean copy (slice 13 Task 43). They come from the text of the copy only. So they hold no original file, name
// of it, property, comment, or image. The name of the file has the date only.

const HEADER = "Clean copy: made-up values stand in place of personal data. Assist can miss a value.";
// The writer refuses a column that is too narrow for one character.
const MAX_COLUMNS = 20;

const ITEM = /^\s*(?:([-*+])|\d+[.)])\s+(.*)$/;
const HEADING = /^(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$/;
const isRow = (line: string) => /^\s*\|.*\|\s*$/.test(line);
const plainLine = (text: string) => text.replace(/\*\*|__/g, "").replace(/\\([\\`*_{}[\]()#+.!|<>&~-])/g, "$1");
const cellsOf = (line: string) => line.trim().slice(1, -1).split(/(?<!\\)\|/).map((cell) => plainLine(cell.trim()));

function tableOf(lines: readonly string[]): DocxBlock {
  const text: DocxBlock = { kind: "paragraph", text: lines.map(plainLine).join("\n") };
  const isRule = (line: string | undefined) => line !== undefined && /^[\s|:-]+$/.test(line) && line.includes("-");
  if (!isRule(lines[1])) return text;
  const head = cellsOf(lines[0]!);
  const rows = lines.slice(2).map(cellsOf);
  return head.length > MAX_COLUMNS || rows.some((row) => row.length > head.length) ? text : { kind: "table", head, rows };
}

// The blocks of the text. It reads headings, lists, and tables. Each other line stays a line.
export function cleanBlocks(text: string): DocxBlock[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: DocxBlock[] = [];
  const takeWhile = (from: number, test: (line: string) => boolean) => {
    let end = from;
    while (end < lines.length && test(lines[end]!)) end += 1;
    return end;
  };
  for (let at = 0; at < lines.length; ) {
    const line = lines[at]!;
    const heading = HEADING.exec(line);
    const item = ITEM.exec(line);
    let end = at + 1;
    if (heading !== null) blocks.push({ kind: "heading", level: Math.min(heading[1]!.length, 4) as DocxHeadingLevel, text: plainLine(heading[2]!) });
    else if (isRow(line)) {
      end = takeWhile(at, isRow);
      blocks.push(tableOf(lines.slice(at, end)));
    } else if (item !== null) {
      const ordered = item[1] === undefined;
      end = takeWhile(at, (one) => ((ITEM.exec(one) ?? [])[1] === undefined) === ordered && ITEM.test(one));
      blocks.push({ kind: "list", ordered, items: lines.slice(at, end).map((one) => plainLine(ITEM.exec(one)![2]!)) });
    } else if (line.trim() !== "") {
      end = takeWhile(at, (one) => one.trim() !== "" && !HEADING.test(one) && !isRow(one) && !ITEM.test(one));
      blocks.push({ kind: "paragraph", text: lines.slice(at, end).map(plainLine).join("\n") });
    }
    at = end;
  }
  return blocks;
}

export const cleanDocx = (text: string, date: Date): Uint8Array<ArrayBuffer> => writeDocx({ title: "Clean copy", date, header: HEADER, blocks: cleanBlocks(text) });

export const cleanFileName = (date: Date, extension: "md" | "docx"): string => `clean-copy-${localDate(date)}.${extension}`;
