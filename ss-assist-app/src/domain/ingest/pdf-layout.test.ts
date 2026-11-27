import { describe, expect, it } from "vitest";
import { boxGlyph, TICK_GLYPHS } from "./pdf-glyphs";
import { layoutPdf, type PdfTextItem } from "./pdf-layout";

// Slice 5 Task 18b: the layout of the text of a PDF from the positions of its items. Synthetic items only.

const item = (text: string, x: number, y: number, font = "Calibri", height = 10): PdfTextItem => ({ text, x, y, width: text.length * 5, height, font });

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
    expect(boxGlyph("ZapfDingbats", "4")).toBe("unknown");
    expect(boxGlyph("Calibri", "✓")).toBe("unknown");
    expect(boxGlyph("Calibri", "□")).toBe("unknown");
  });

  it("gives null for plain text and a plain bullet", () => {
    expect(boxGlyph("Calibri", "a")).toBeNull();
    expect(boxGlyph("SymbolMT", "•")).toBeNull();
  });

  it("names the font pattern and the code point of each rule", () => {
    for (const rule of TICK_GLYPHS) expect(rule.codePoint).toBeGreaterThan(0x20);
  });
});

describe("layoutPdf", () => {
  it("reads Unicode ballot boxes of a form as a tick list", () => {
    const { text, unread } = layoutPdf([
      {
        page: 1,
        items: [
          item("Cover wanted", 40, 700, "Arial-BoldMT"),
          item("Buildings", 200, 700),
          item("☒", 500, 700, "DejaVuSans"),
          item("Contents", 200, 680),
          item("☐", 500, 680, "DejaVuSans"),
          item("Stock", 200, 660),
          item("☑", 500, 660, "DejaVuSans"),
        ],
      },
    ]);
    expect(unread).toEqual([]);
    expect(text).toBe(["Page 1", "Cover wanted:", "[x] Buildings", "[ ] Contents", "[x] Stock"].join("\n"));
  });

  it("marks a page with only white space as not read", () => {
    const { unread } = layoutPdf([{ page: 1, items: [item("   ", 40, 700)] }]);
    expect(unread).toEqual([{ page: 1, reason: "no-text", detail: "The page has no text layer." }]);
  });

  it("marks a page with a box that is beside no option as not read", () => {
    const { unread } = layoutPdf([{ page: 1, items: [item("Name", 40, 700, "Arial-BoldMT"), item("A value", 200, 700), item("☐", 500, 400, "DejaVuSans")] }]);
    expect(unread).toEqual([{ page: 1, reason: "box-without-option", detail: "The page has a tick box that is beside no option." }]);
  });

  it("marks a page with two boxes beside one option as not read", () => {
    const { unread } = layoutPdf([
      { page: 1, items: [item("Name", 40, 700, "Arial-BoldMT"), item("Buildings", 200, 700), item("☐", 450, 700, "DejaVuSans"), item("☒", 500, 700, "DejaVuSans")] },
    ]);
    expect(unread).toEqual([{ page: 1, reason: "boxes-on-one-option", detail: "The page has more than one tick box beside one option." }]);
  });

  it("joins a tick list across a page break when a footer ends the page before and a page number is big", () => {
    const footer = (page: number) => [item("Synthetic footer text", 57, 32.5, "Calibri", 9), item(String(page), 528, 24, "Calibri", 18)];
    const { text } = layoutPdf([
      {
        page: 1,
        items: [item("Cover wanted", 40, 120, "Arial-BoldMT"), item("Buildings", 200, 120), item("\u2610", 500, 120, "DejaVuSans"), ...footer(1)],
      },
      { page: 2, items: [item("Contents", 200, 760), item("\u2612", 500, 760, "DejaVuSans"), item("Next label", 40, 700, "Arial-BoldMT"), item("A value", 200, 700), ...footer(2)] },
    ]);
    const lines = text.split("\n");
    expect(lines.slice(1, 4)).toEqual(["Cover wanted:", "[ ] Buildings", "[x] Contents"]);
    expect(lines).toContain("Next label: A value");
    expect(lines.filter((line) => line.startsWith("## "))).toEqual([]);
  });

  it("writes a box inside a line of text in place", () => {
    const { text } = layoutPdf([{ page: 1, items: [item("Smoke alarm ☒ Yes ☐ No", 40, 700)] }]);
    expect(text).toBe(["Page 1", "Smoke alarm [x] Yes [ ] No"].join("\n"));
  });
});
