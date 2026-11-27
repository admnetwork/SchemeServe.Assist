import { describe, expect, it } from "vitest";
import { boxGlyph, TICK_GLYPHS } from "./pdf-glyphs";
import { layoutPdf, type PdfTextItem } from "./pdf-layout";

// Slice 5 Task 18b: the layout of the text of a PDF from the positions of its items. Synthetic items only.
// The cases of the review probe of 2026-11-27 are here: a box gives a tick only to the text next to it, or to the column
// header over it. Code never guesses a tick.

const item = (text: string, x: number, y: number, font = "Calibri", height = 10): PdfTextItem => ({ text, x, y, width: text.length * 5, height, font });
const BOLD = "Arial-BoldMT";
const BOXES = "DejaVuSans";
const box = (char: string, x: number, y: number) => item(char, x, y, BOXES);
const EMPTY = "☐";
const TICKED = "☒";

function page(items: PdfTextItem[]) {
  return layoutPdf([{ page: 1, items }]);
}

function lines(items: PdfTextItem[]): string[] {
  const { text, unread } = page(items);
  expect(unread).toEqual([]);
  return text.split("\n").slice(1);
}

describe("the glyph map", () => {
  it("knows the two Wingdings boxes of the real presentation, with or without a subset prefix", () => {
    expect(boxGlyph("FAAADJ+Wingdings-Regular", "")).toBe("empty");
    expect(boxGlyph("Wingdings-Regular", "")).toBe("empty");
    expect(boxGlyph("FAAADD+Wingdings2,Bold", "")).toBe("ticked");
    expect(boxGlyph("Wingdings2,Bold", "")).toBe("ticked");
  });

  it("knows the Unicode ballot boxes in any font", () => {
    expect(boxGlyph("DejaVuSans", "☐")).toBe("empty");
    expect(boxGlyph("DejaVuSans", "☒")).toBe("ticked");
    expect(boxGlyph("ArialUnicode", "☑")).toBe("ticked");
  });

  it("gives unknown for another glyph of a symbol font, and for another box or check mark", () => {
    expect(boxGlyph("Wingdings-Regular", "")).toBe("unknown");
    expect(boxGlyph("Wingdings2,Bold", "")).toBe("unknown");
    // The Wingdings bullet of Word: left until a sample shows it.
    expect(boxGlyph("Wingdings-Regular", "")).toBe("unknown");
    expect(boxGlyph("ZapfDingbats", "4")).toBe("unknown");
    expect(boxGlyph("Calibri", "✓")).toBe("unknown");
    expect(boxGlyph("Calibri", "□")).toBe("unknown");
  });

  it("gives unknown for a private-use character of a font with no name", () => {
    expect(boxGlyph("", "")).toBe("unknown");
    expect(boxGlyph("", "")).toBe("unknown");
    expect(boxGlyph("", "a")).toBeNull();
  });

  it("gives bullet for the small and the large black square", () => {
    expect(boxGlyph("Calibri", "▪")).toBe("bullet");
    expect(boxGlyph("Calibri", "■")).toBe("bullet");
  });

  it("gives null for plain text and a plain bullet", () => {
    expect(boxGlyph("Calibri", "a")).toBeNull();
    expect(boxGlyph("SymbolMT", "•")).toBeNull();
  });

  it("names the font pattern and the code point of each rule", () => {
    for (const rule of TICK_GLYPHS) expect(rule.codePoint).toBeGreaterThan(0x20);
  });
});

describe("layoutPdf: boxes beside their options", () => {
  it("gives the tick of a box to the text right of it, not to the value before it (probe 1)", () => {
    const out = lines([item("Sum insured", 40, 700, BOLD), item("500,000", 200, 700), box(TICKED, 290, 700), item("Index linked", 300, 700)]);
    expect(out).toEqual(["Sum insured: 500,000 [x] Index linked"]);
  });

  it("keeps two label and value columns apart, and gives the tick to the option right of the box (probe 5)", () => {
    const out = lines([item("Name", 40, 700, BOLD), item("Acme", 120, 700), item("Cover", 300, 700, BOLD), box(TICKED, 380, 700), item("Buildings", 395, 700)]);
    expect(out).toEqual(["Name: Acme", "Cover: [x] Buildings"]);
  });

  it("reads a row of boxes with their words inline (probe 6)", () => {
    const out = lines([item("Alarm", 40, 700, BOLD), box(TICKED, 200, 700), item("Yes", 215, 700), box(EMPTY, 260, 700), item("No", 275, 700)]);
    expect(out).toEqual(["Alarm: [x] Yes [ ] No"]);
  });

  it("reads Unicode ballot boxes before their options, one option per line, as a tick list", () => {
    const out = lines([
      item("Cover wanted", 40, 700, BOLD),
      box(TICKED, 200, 700),
      item("Buildings", 215, 700),
      box(EMPTY, 200, 680),
      item("Contents", 215, 680),
    ]);
    expect(out).toEqual(["Cover wanted:", "[x] Buildings", "[ ] Contents"]);
  });

  it("writes a box inside a line of text in place, before its word", () => {
    const { text } = page([item(`Smoke alarm ${TICKED} Yes ${EMPTY} No`, 40, 700)]);
    expect(text).toBe(["Page 1", "Smoke alarm [x] Yes [ ] No"].join("\n"));
  });

  it("marks a page not read when a box in a line of text has no word after it", () => {
    const { unread } = page([item(`Smoker ${EMPTY}`, 40, 700)]);
    expect(unread).toEqual([{ page: 1, reason: "box-without-option", detail: "The page has a tick box that is beside no option." }]);
  });

  it("marks a page not read when a box has no text right of it and no column header", () => {
    const { unread } = page([item("Name", 40, 700, BOLD), item("A value", 200, 700), box(EMPTY, 500, 700)]);
    expect(unread).toEqual([{ page: 1, reason: "box-without-option", detail: "The page has a tick box that is beside no option." }]);
  });

  it("marks a page with a Wingdings bullet as not read, because the map does not know it (probe 4)", () => {
    const { unread } = page([item("Notes", 40, 700, BOLD), item("", 200, 700, "Wingdings-Regular"), item("Some note", 215, 700)]);
    expect(unread).toEqual([{ page: 1, reason: "unknown-glyph", detail: "The page has a box glyph that Assist does not know: U+F0A7 in Wingdings-Regular." }]);
  });

  it("keeps a square bullet as text when it is beside no option", () => {
    expect(lines([item("Notes", 40, 700, BOLD), item("▪", 200, 700), item("Some note", 215, 700)])).toEqual(["Notes: ▪ Some note"]);
  });

  it("names the font of an unknown glyph with at most 40 safe characters", () => {
    const font = `<img src=x>${"Wingdings".repeat(8)}`;
    const { unread } = page([item("Notes", 40, 700, BOLD), item("", 200, 700, font), item("A note", 215, 700)]);
    const detail = unread[0]?.detail ?? "";
    const name = detail.replace(/^.* in /, "").replace(/\.$/, "");
    expect(name.length).toBeLessThanOrEqual(40);
    expect(name).toMatch(/^[A-Za-z0-9 ,+-]+$/);
  });

  it("names a font with no name as such", () => {
    const { unread } = page([item("Notes", 40, 700, BOLD), item("", 200, 700, ""), item("A note", 215, 700)]);
    expect(unread[0]?.detail).toBe("The page has a box glyph that Assist does not know: U+E000 in a font with no name.");
  });
});

describe("layoutPdf: boxes under column headers", () => {
  it("gives each box of a Yes column to the option on its line (probe 2)", () => {
    const out = lines([item("Yes", 520, 730, BOLD), item("Any claims", 40, 700, BOLD), item("See schedule", 200, 700), box(EMPTY, 522, 700)]);
    expect(out).toEqual(["Any claims:", "[ ] See schedule"]);
  });

  it("reads Yes and No columns as one answer of the row (probe 3)", () => {
    const out = lines([
      item("Yes", 480, 730, BOLD),
      item("No", 520, 730, BOLD),
      item("Any claims", 40, 700, BOLD),
      item("Answer below", 200, 700),
      box(EMPTY, 482, 700),
      box(TICKED, 522, 700),
    ]);
    expect(out).toEqual(["Any claims: Answer below [ ] Yes [x] No"]);
  });

  it("reads Yes, No, and N/A columns for a label with no value", () => {
    const out = lines([
      item("Yes", 440, 730, BOLD),
      item("No", 480, 730, BOLD),
      item("N/A", 520, 730, BOLD),
      item("Listed building?", 40, 700, BOLD),
      box(EMPTY, 442, 700),
      box(EMPTY, 482, 700),
      box(TICKED, 522, 700),
      item("Flat roof?", 40, 680, BOLD),
      box(TICKED, 442, 680),
      box(EMPTY, 482, 680),
      box(EMPTY, 522, 680),
    ]);
    expect(out).toEqual(["Listed building? [ ] Yes [ ] No [x] N/A", "Flat roof? [x] Yes [ ] No [ ] N/A"]);
  });

  it("marks a page not read when a row of Yes and No boxes has two ticks", () => {
    const { unread } = page([item("Yes", 480, 730, BOLD), item("No", 520, 730, BOLD), item("Any claims", 40, 700, BOLD), box(TICKED, 482, 700), box(TICKED, 522, 700)]);
    expect(unread).toEqual([{ page: 1, reason: "two-ticks-in-row", detail: "The page has a row of boxes under column headers with more than one tick." }]);
  });

  it("marks a page not read when a row of Yes and No boxes has no tick", () => {
    const { unread } = page([item("Yes", 480, 730, BOLD), item("No", 520, 730, BOLD), item("Any claims", 40, 700, BOLD), box(EMPTY, 482, 700), box(EMPTY, 522, 700)]);
    expect(unread).toEqual([{ page: 1, reason: "no-tick-in-row", detail: "The page has a row of boxes under column headers with no tick." }]);
  });

  it("marks a page not read when a box under column headers lines up with none of them", () => {
    const { unread } = page([
      item("Yes", 480, 730, BOLD),
      item("No", 520, 730, BOLD),
      item("Any claims", 40, 700, BOLD),
      box(EMPTY, 482, 700),
      box(TICKED, 522, 700),
      box(EMPTY, 400, 700),
    ]);
    expect(unread).toEqual([{ page: 1, reason: "box-without-header", detail: "The page has a tick box that lines up with no column header over it." }]);
  });

  it("marks a page not read when two values on the line of a Yes box can take it", () => {
    const { unread } = page([item("Yes", 520, 730, BOLD), item("Name", 40, 700, BOLD), item("Acme", 200, 700), item("Second value", 330, 700), box(TICKED, 522, 700)]);
    expect(unread).toEqual([{ page: 1, reason: "box-ambiguous", detail: "The page has a tick box that more than one option can take." }]);
  });

  it("marks a page not read when a square bullet stands in a column of boxes", () => {
    const { unread } = page([item("Yes", 520, 730, BOLD), item("Any claims", 40, 700, BOLD), item("See schedule", 200, 700), item("■", 522, 700)]);
    expect(unread).toEqual([{ page: 1, reason: "unknown-glyph", detail: "The page has a box glyph that Assist does not know: U+25A0 in Calibri." }]);
  });
});

describe("layoutPdf: pages", () => {
  it("marks a page with only white space as not read", () => {
    const { unread } = page([item("   ", 40, 700)]);
    expect(unread).toEqual([{ page: 1, reason: "no-text", detail: "The page has no text layer." }]);
  });

  it("joins a tick list across a page break under the Yes column of the page before, past a footer and a big page number", () => {
    const footer = (number: number) => [item("Synthetic footer text", 57, 32.5, "Calibri", 9), item(String(number), 528, 24, "Calibri", 18)];
    const { text, unread } = layoutPdf([
      { page: 1, items: [item("Yes", 500, 140, BOLD), item("Cover wanted", 40, 120, BOLD), item("Buildings", 200, 120), box(EMPTY, 500, 120), ...footer(1)] },
      { page: 2, items: [item("Contents", 200, 760), box(TICKED, 500, 760), item("Next label", 40, 700, BOLD), item("A value", 200, 700), ...footer(2)] },
    ]);
    expect(unread).toEqual([]);
    const all = text.split("\n");
    expect(all.slice(1, 4)).toEqual(["Cover wanted:", "[ ] Buildings", "[x] Contents"]);
    expect(all).toContain("Next label: A value");
    expect(all.filter((line) => line.startsWith("## "))).toEqual([]);
  });
});
