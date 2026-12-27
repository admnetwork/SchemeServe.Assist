// A PDF of running text, for the specification in plain language of E4 (slice 11 Task 35, Part C). It has paragraphs only: no
// heading, no table, and no page header. make-plain-pdf.mjs writes the file and its transcript.

import { pdfOf } from "../../test/pdf-fixture";

const SIZE = 10.5;
const LEFT = 56;
const TOP = 780;
const BOTTOM = 60;
const LINE = 14;
const PARAGRAPH_GAP = 8;
// No font is in the file, so the width of a line is an estimate. A line of this length stays on the page in Calibri and Helvetica.
const LINE_LENGTH = 92;

function linesOf(paragraph: string): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of paragraph.split(/\s+/)) {
    if (line !== "" && line.length + 1 + word.length > LINE_LENGTH) {
      lines.push(line);
      line = "";
    }
    line = line === "" ? word : `${line} ${word}`;
  }
  return line === "" ? lines : [...lines, line];
}

// One blank line separates two paragraphs of the text.
export function prosePdf(text: string): Uint8Array<ArrayBuffer> {
  type Draw = Parameters<typeof pdfOf>[0][number][number];
  const pages: Draw[][] = [[]];
  let y = TOP;
  for (const paragraph of text.trim().split(/\n\s*\n/)) {
    for (const line of linesOf(paragraph)) {
      if (y < BOTTOM) {
        pages.push([]);
        y = TOP;
      }
      pages.at(-1)!.push({ font: "F1", size: SIZE, x: LEFT, y, text: line });
      y -= LINE;
    }
    y -= PARAGRAPH_GAP;
  }
  return pdfOf(pages);
}
