import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pageOptions } from "../../../src/domain/ingest/page-vision";
import { layoutPdf } from "../../../src/domain/ingest/pdf-layout";
import { readPdfPages, type PdfJsLib } from "../../../src/ui/ingest/pdf-text";

// Slice 5 Task 18c, review R2 of 2026-11-28: the synthetic page of the live vision test. The browser layout code, with
// the legacy build of pdf.js in Node, must mark it "not read" with the reason box-own-line, and the text layer must give
// an option word and a known state for each box, "None" included, so that the reply check can check each box.

const legacy = () => import("pdfjs-dist/legacy/build/pdf.mjs") as Promise<PdfJsLib>;
const PDF = new URL("./vision-form.pdf", import.meta.url);

describe("the synthetic vision page", () => {
  it("is not read, with the reason box-own-line, and gives each box an option word and a known state", async () => {
    const pages = await readPdfPages(await legacy(), new Uint8Array(readFileSync(PDF)));
    expect(pages).toHaveLength(1);
    const { unread } = layoutPdf(pages);
    expect(unread.map((page) => [page.page, page.reason])).toEqual([[1, "box-own-line"]]);
    expect(pageOptions(pages[0]!)).toEqual({
      options: [
        { word: "Window", state: "ticked" },
        { word: "Intruder", state: "empty" },
        { word: "Smoke", state: "ticked" },
        { word: "None", state: "empty" },
        { word: "Paint", state: "empty" },
        { word: "Gas", state: "empty" },
        { word: "None", state: "ticked" },
        { word: "Yes", state: "empty" },
        { word: "No", state: "ticked" },
      ],
      complete: true,
    });
  });
});
