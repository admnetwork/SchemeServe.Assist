import { describe, expect, it } from "vitest";
import { FIXTURE, longPdf, presentationPdf, smallFormPdf } from "../../../test/pdf-fixture";
import { SUBMISSION_MAX_CHARACTERS } from "../../domain/ingest/submission";
import { readPdf, readPdfPages, type PdfJsLib } from "./pdf-text";

// Slice 5 Task 18b: the browser reads a PDF with pdf.js. The tests run the legacy build of pdf.js in Node, on the
// synthetic presentation of test/pdf-fixture.ts. The text is a transcript (Nic, 2026-11-27): the lines in reading
// order, in layout mode, with each box as "[x]" or "[ ]" where it stands. The tests fold each run of spaces to one space,
// as quoteMatcher does.

const legacy = () => import("pdfjs-dist/legacy/build/pdf.mjs") as Promise<PdfJsLib>;

async function presentation() {
  const result = await readPdf(new Blob([presentationPdf()]), legacy);
  if (!result.ok) throw new Error(`the fixture did not read: ${result.reason}`);
  return result;
}

function lines(text: string): string[] {
  return text.split("\n").map((line) => line.replace(/\s+/g, " ").trim());
}

function mark(ticked: boolean): string {
  return ticked ? "[x]" : "[ ]";
}

describe("readPdf on the synthetic presentation", () => {
  it("writes each tick box in place, on the line of its option", async () => {
    const all = lines((await presentation()).text);
    for (const [option, ticked] of FIXTURE.declarations) {
      if (option.startsWith("Been declared")) continue;
      expect(all, option).toContain(`${option} ${mark(ticked)}`);
    }
    // The wrapped option has its box on its first line, which also holds a line of the label.
    const first = all.findIndex((line) => line.endsWith("Been declared bankrupt or insolvent, or been the [ ]"));
    expect(all[first]).toBe("apply to any proposer or Been declared bankrupt or insolvent, or been the [ ]");
    expect(all[first + 1]).toBe("partner: subject of a winding up order");
    for (const [option, ticked] of FIXTURE.risks) {
      if (option === "Fire alarm") expect(all).toContain(`${FIXTURE.riskLabel} Fire alarm ${mark(ticked)}`);
      else expect(all, option).toContain(`${option} ${mark(ticked)}`);
    }
  });

  it("keeps each label apart from its value by its column", async () => {
    const all = lines((await presentation()).text);
    expect(all).toContain(`Full Client Name ${FIXTURE.clientName}`);
    expect(all).toContain(`Contact Ref ${FIXTURE.contactRef}`);
    expect(all).toContain(`Company name: ${FIXTURE.companyName}`);
    expect(all).toContain(`Year business established (yyyy): ${FIXTURE.established}`);
    expect(all).toContain(`Number of employees: ${FIXTURE.employees}`);
    const [street, road, town, county, postcode] = FIXTURE.address;
    const at = all.indexOf(`${street}`);
    expect(all.slice(at, at + 5)).toEqual([`${street}`, `${road}`, `Address ${town}`, `${county}`, `${postcode}`]);
  });

  it("writes the lines of a wrapped label and its value in reading order", async () => {
    const all = lines((await presentation()).text);
    const at = all.indexOf("Turnover (next twelve months)");
    expect(all.slice(at, at + 3)).toEqual(["Turnover (next twelve months)", `${FIXTURE.turnover}`, "(£):"]);
    expect(all).toContain(FIXTURE.declarationLabel[0]);
  });

  it("writes each line of the table with its cells apart", async () => {
    const all = lines((await presentation()).text);
    const at = all.indexOf("Claim Reserve Recovery");
    expect(all.slice(at, at + 3)).toEqual(["Claim Reserve Recovery", "Date Cause Description Paid (£) Total (£)", "settled? (£) (£)"]);
    expect(all).toContain("14 Mar 2022 cellar, stock Yes 3,180.00 - - 3,180.00");
    expect(all).toContain("02 Oct 2023 Theft No - 1,250.00 - 1,250.00");
  });

  it("keeps the headings as plain text, with a marker line before each page", async () => {
    const all = lines((await presentation()).text);
    for (const heading of ["Client Details and General Information", "Insured Details", "Stock", FIXTURE.claimsHeading, "Declaration"]) {
      expect(all).toContain(heading);
    }
    expect(all.some((line) => line.startsWith("## "))).toBe(false);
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

  it("writes a Yes and No column table as its own lines, with each box in its column", async () => {
    const all = lines((await presentation()).text);
    expect(all).toContain("Yes No");
    for (const [question, answer] of FIXTURE.yesNo) expect(all).toContain(`${question} ${mark(answer === "Yes")} ${mark(answer === "No")}`);
  });

  it("writes inline boxes before their words: [x] Yes [ ] No", async () => {
    const all = lines((await presentation()).text);
    for (const [question, answer] of FIXTURE.inline) expect(all).toContain(`${question} ${mark(answer === "Yes")} Yes ${mark(answer === "No")} No`);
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

  it("keeps the full transform of each item, so that rotated or skewed text marks its page not read (probes 12, 12b, 12c)", async () => {
    const fonts: Record<string, string> = { f1: "Calibri", f2: "Arial-BoldMT", f3: "DejaVuSans" };
    const fake = (items: unknown[]): PdfJsLib => ({
      getDocument: () => ({
        promise: Promise.resolve({
          numPages: 1,
          getPage: async () => ({
            getOperatorList: async () => ({}),
            getTextContent: async () => ({ items }),
            commonObjs: { has: (id: string) => id in fonts, get: (id: string) => ({ name: fonts[id] }) },
            cleanup: () => undefined,
          }),
        }),
        destroy: async () => undefined,
      }),
    });
    const at = (str: string, transform: number[], fontName = "f1") => ({ str, transform, width: str.length * 5, height: 10, fontName });
    const upright = (x: number, y: number) => [10, 0, 0, 10, x, y];
    const turned = (x: number, y: number) => [0, 10, -10, 0, x, y];
    const layouts = [
      [at("Alarm", turned(100, 100), "f2"), at("\u2612", turned(100, 200), "f3"), at("Yes", turned(100, 212))],
      [at("Alarm", upright(40, 700), "f2"), at("\u2610", turned(200, 700), "f3"), at("Yes", upright(212, 700))],
      [at("Alarm", upright(40, 700), "f2"), at("\u2612", upright(200, 700), "f3"), at("Confidential draft", turned(210, 700))],
    ];
    for (const items of layouts) {
      const pages = await readPdfPages(fake(items), new Uint8Array());
      expect(pages[0]?.items.map((item) => item.transform)).toEqual(items.map((item) => item.transform));
      const result = await readPdf(new Blob(["%PDF"]), async () => fake(items));
      expect(result).toEqual({ ok: false, reason: "not-convertible", unread: [{ page: 1, reason: "rotated-text", detail: "The page has rotated or skewed text." }] });
    }
  });

  it("reads a page with /Rotate 90 and upright content in its true order", async () => {
    const result = await readPdf(new Blob([smallFormPdf({ rotate: 90 })]), legacy);
    if (!result.ok) throw new Error(result.reason);
    expect(lines(result.text)).toEqual(["Page 1", "Smoke alarms fitted [x] Yes"]);
  });

  it("marks a page with content rotated in the content stream as not read", async () => {
    const result = await readPdf(new Blob([smallFormPdf({ turned: true })]), legacy);
    expect(result).toEqual({ ok: false, reason: "not-convertible", unread: [{ page: 1, reason: "rotated-text", detail: "The page has rotated or skewed text." }] });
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
