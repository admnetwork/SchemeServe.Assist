import { describe, expect, it } from "vitest";
import { FIXTURE, longPdf, presentationPdf } from "../../../test/pdf-fixture";
import { SUBMISSION_MAX_CHARACTERS } from "../../domain/ingest/submission";
import { readPdf, type PdfJsLib } from "./pdf-text";

// Slice 5 Task 18b: the browser reads a PDF with pdf.js. The tests run the legacy build of pdf.js in Node, on the
// synthetic presentation of test/pdf-fixture.ts. The page layout of the text comes from the positions of the items.

const legacy = () => import("pdfjs-dist/legacy/build/pdf.mjs") as Promise<PdfJsLib>;

async function presentation() {
  const result = await readPdf(new Blob([presentationPdf()]), legacy);
  if (!result.ok) throw new Error(`the fixture did not read: ${result.reason}`);
  return result;
}

function lines(text: string): string[] {
  return text.split("\n");
}

// The lines after the line that is exactly first, up to the next blank line.
function after(text: string, first: string): string[] {
  const all = lines(text);
  const at = all.indexOf(first);
  expect(at, `no line "${first}" in:\n${text}`).toBeGreaterThanOrEqual(0);
  const rest = all.slice(at + 1);
  const end = rest.findIndex((line) => line.trim() === "" || line.startsWith("Page ") || line.startsWith("## ") || !line.startsWith("["));
  return end === -1 ? rest : rest.slice(0, end);
}

describe("readPdf on the synthetic presentation", () => {
  it("gives each tick option with its own state", async () => {
    const { text } = await presentation();
    const declarations = after(text, FIXTURE.declarationLabel);
    expect(declarations).toEqual(FIXTURE.declarations.map(([option, ticked]) => `${ticked ? "[x]" : "[ ]"} ${option}`));
    const risks = after(text, `${FIXTURE.riskLabel}:`);
    expect(risks).toEqual(FIXTURE.risks.map(([option, ticked]) => `${ticked ? "[x]" : "[ ]"} ${option}`));
  });

  it("keeps each label apart from its value", async () => {
    const { text } = await presentation();
    expect(lines(text)).toContain(`Full Client Name: ${FIXTURE.clientName}`);
    expect(lines(text)).toContain(`Contact Ref: ${FIXTURE.contactRef}`);
    expect(lines(text)).toContain(`Company name: ${FIXTURE.companyName}`);
    expect(lines(text)).toContain(`Year business established (yyyy): ${FIXTURE.established}`);
    expect(lines(text)).toContain(`Number of employees: ${FIXTURE.employees}`);
    expect(lines(text)).toContain(`Address: ${FIXTURE.address.join(", ")}`);
  });

  it("pairs a wrapped label with its value", async () => {
    const { text } = await presentation();
    expect(lines(text)).toContain(`Turnover (next twelve months) (£): ${FIXTURE.turnover}`);
    expect(lines(text)).toContain(FIXTURE.declarationLabel);
  });

  it("keeps the table cells apart, in the right columns, with a header row", async () => {
    const { text } = await presentation();
    const all = lines(text);
    const header = all.indexOf(FIXTURE.claimsHeader.join(" | "));
    expect(header, text).toBeGreaterThanOrEqual(0);
    expect(all.slice(header + 1, header + 3)).toEqual(FIXTURE.claims.map((row) => row.join(" | ")));
  });

  it("joins the tick list that runs across the page break to its label on the page before", async () => {
    const { text } = await presentation();
    const all = lines(text);
    const label = all.indexOf(FIXTURE.declarationLabel);
    expect(all.indexOf("Page 2")).toBeGreaterThan(label + FIXTURE.declarations.length);
  });

  it("keeps the section headings and the subtitle, with a marker line before each page", async () => {
    const { text } = await presentation();
    const all = lines(text);
    for (const heading of ["Client Details and General Information", "Insured Details", "Stock", FIXTURE.claimsHeading, "Declaration"]) {
      expect(all).toContain(`## ${heading}`);
    }
    const markers = all.filter((line) => /^Page \d+$/.test(line));
    expect(markers).toEqual(["Page 1", "Page 2", "Page 3", "Page 4", "Page 5", "Page 6", "Page 7"]);
    expect(all[0]).toBe("Page 1");
  });

  it("marks a page with no text and a page with an unknown box glyph as not read, with a reason", async () => {
    const { text, unread } = await presentation();
    expect(unread).toEqual([
      { page: 4, reason: "no-text", detail: "The page has no text layer." },
      { page: 5, reason: "unknown-glyph", detail: "The page has a box glyph that Assist does not know: U+F071 in Wingdings-Regular." },
    ]);
    // The text of page 5 is not read.
    expect(text).not.toContain("Any other cover required");
    const all = lines(text);
    expect(all[all.indexOf("Page 4") + 1]).toBe("(Not read. The page has no text layer.)");
  });

  it("reads separate Yes and No columns as one answer per row", async () => {
    const all = lines((await presentation()).text);
    for (const [question, answer] of FIXTURE.yesNo) {
      expect(all).toContain(`${question} ${answer === "Yes" ? "[x] Yes [ ] No" : "[ ] Yes [x] No"}`);
    }
  });

  it("reads inline boxes, each before its own word", async () => {
    const all = lines((await presentation()).text);
    for (const [question, answer] of FIXTURE.inline) {
      expect(all).toContain(`${question}: ${answer === "Yes" ? "[x] Yes [ ] No" : "[ ] Yes [x] No"}`);
    }
  });

  it("gets the operator list only of a page with text, for its font names", async () => {
    let operatorLists = 0;
    const counting = async (): Promise<PdfJsLib> => {
      const lib = await legacy();
      return {
        getDocument: (params) => {
          const task = lib.getDocument(params);
          const promise = task.promise.then((document) => ({
            numPages: document.numPages,
            getPage: async (number: number) => {
              const page = await document.getPage(number);
              return Object.assign(Object.create(page) as typeof page, {
                getOperatorList: () => {
                  operatorLists += 1;
                  return page.getOperatorList();
                },
                getTextContent: () => page.getTextContent(),
                cleanup: () => page.cleanup(),
              });
            },
          }));
          return { promise, destroy: () => task.destroy() };
        },
      };
    };
    const result = await readPdf(new Blob([presentationPdf()]), counting);
    expect(result.ok).toBe(true);
    // Seven pages, and page 4 has no text.
    expect(operatorLists).toBe(6);
  });

  it("refuses a text over the limit, and never cuts it", async () => {
    const result = await readPdf(new Blob([longPdf(SUBMISSION_MAX_CHARACTERS)]), legacy);
    expect(result).toEqual({ ok: false, reason: "too-long" });
  });

  it("refuses a file that is not a PDF", async () => {
    const result = await readPdf(new Blob(["not a pdf"]), legacy);
    expect(result).toEqual({ ok: false, reason: "not-convertible" });
  });

  it("refuses a PDF with no page read, and keeps the list of pages not read for the vision fallback", async () => {
    const { pdfOf } = await import("../../../test/pdf-fixture");
    const result = await readPdf(new Blob([pdfOf([[], []])]), legacy);
    expect(result).toEqual({
      ok: false,
      reason: "not-convertible",
      unread: [
        { page: 1, reason: "no-text", detail: "The page has no text layer." },
        { page: 2, reason: "no-text", detail: "The page has no text layer." },
      ],
    });
  });

  it("gives its own reason when the PDF reader does not load", async () => {
    const result = await readPdf(new Blob([presentationPdf()]), () => Promise.reject(new Error("chunk load failed")));
    expect(result).toEqual({ ok: false, reason: "reader-unavailable" });
  });
});
