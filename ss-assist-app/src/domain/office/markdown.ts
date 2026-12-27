import { escapeMarkdown } from "../bundle/summary";
import type { DocxBlock, DocxText } from "./docx";

// The writer of Markdown from the blocks of a Word file. So one list of blocks gives the two files (slice 13 Tasks 32 and 38).

// The words of a person, in a frame of their own. Markdown gives a quote. A Word file has no such block (see quoteTable).
export type QuoteBlock = { kind: "quote"; head: string; text: string };
export type MarkdownBlock = DocxBlock | QuoteBlock;

export const plainOf = (text: DocxText): string => (typeof text === "string" ? text : text.map((run) => (typeof run === "string" ? run : run.text)).join(""));

// The quote for a Word file: a table with one column, and the head on each page.
export const quoteTable = ({ head, text }: QuoteBlock): DocxBlock => ({ kind: "table", head: [head], rows: [[text]] });

// A control character has no place in a text file. A Word file shows U+FFFD for it (xml.ts), so this does too.
const cellText = (text: DocxText): string =>
  escapeMarkdown(plainOf(text))
    .replace(/[&~]/g, "\\$&")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "\uFFFD");

// Markdown reads some signs at the start of a line as a list, a head, or a line across the page.
const lineText = (text: DocxText): string => cellText(text).replace(/^([-+=])/, "\\$1").replace(/^(\d+)([.)])(?=\s|$)/, "$1\\$2");

// Each line of the text stays a line. A line end inside a paragraph is a "\" at the end of the line.
function quoteLines({ head, text }: QuoteBlock): string {
  const lines = text.split(/\r\n|[\r\n\u2028\u2029]/).map((line) => lineText(line.trim()));
  const body = lines.map((line, index) => (line === "" ? ">" : `> ${line}${lines[index + 1] ? "\\" : ""}`));
  return [`> **${lineText(head)}**`, ">", ...body].join("\n");
}

// The layout of Markdown. line and cell give the text of a line and of a cell of a table.
export function markdownLayout(blocks: readonly MarkdownBlock[], line: (text: DocxText) => string = lineText, cell: (text: DocxText) => string = cellText): string {
  const cells = (row: readonly DocxText[], width: number) => `| ${Array.from({ length: width }, (_, index) => cell(row[index] ?? "")).join(" | ")} |`;
  const parts = blocks.map((block): string => {
    switch (block.kind) {
      case "heading":
        return `${"#".repeat(block.level)} ${line(block.text)}`;
      case "paragraph":
        return line(block.text);
      case "list":
        return block.items.map((item) => `- ${line(item)}`).join("\n");
      case "table":
        return [cells(block.head, block.head.length), `|${" --- |".repeat(block.head.length)}`, ...block.rows.map((row) => cells(row, block.head.length))].join("\n");
      case "pageBreak":
        return "---";
      case "quote":
        return quoteLines(block);
    }
  });
  return `${parts.join("\n\n")}\n`;
}
