import { describe, expect, it } from "vitest";
import { boxGlyph, TICK_GLYPHS } from "./pdf-glyphs";
import { FORM_FIELD_FONT, layoutPdf, type PdfPageText, type PdfTextItem } from "./pdf-layout";

// Slice 5 Task 18b: the transcript of a PDF page (Nic, 2026-11-27). Code writes the lines in reading order, with each
// box as "[x]" or "[ ]" where it stands. Code makes no claim of a label, a pair, a header, or a table.
// The layouts are those of the review probes of 2026-11-27 (t18b-probe2). Synthetic items only.

const item = (text: string, x: number, y: number, font = "Calibri", height = 10, width?: number): PdfTextItem => ({
  text,
  x,
  y,
  width: width ?? text.length * 5,
  height,
  font,
});
const B = "Arial-BoldMT";
const D = "DejaVuSans";
const WD = "Wingdings-Regular";
const WD2 = "Wingdings2,Bold";
const TICKED = "☒";
const EMPTY = "☐";
const WD2_TICKED = "";
const WD_EMPTY = "";

function transcript(pages: PdfPageText[]): string {
  const { text, unread } = layoutPdf(pages);
  expect(unread).toEqual([]);
  return text;
}

// The lines of one page, after its marker.
function page(items: PdfTextItem[]): string[] {
  const lines = transcript([{ page: 1, items }]).split("\n");
  expect(lines[0]).toBe("Page 1");
  return lines.slice(1);
}

function fold(line: string): string {
  return line.replace(/\s+/g, " ").trim();
}

// The lines of one page with each run of white space folded to one space, as quoteMatcher reads them.
function folded(items: PdfTextItem[]): string[] {
  return page(items).map(fold);
}

function foldedText(text: string): string {
  return text.split("\n").map(fold).join("\n");
}

// The centre column of a token in a line.
function centre(line: string, token: string, from = 0): number {
  const at = line.indexOf(token, from);
  expect(at, `${token} in "${line}"`).toBeGreaterThanOrEqual(0);
  return at + token.length / 2;
}

describe("the glyph map", () => {
  it("knows the two Wingdings boxes of the real presentation, with or without a subset prefix", () => {
    expect(boxGlyph("FAAADJ+Wingdings-Regular", WD_EMPTY)).toBe("empty");
    expect(boxGlyph("Wingdings-Regular", WD_EMPTY)).toBe("empty");
    expect(boxGlyph("FAAADD+Wingdings2,Bold", WD2_TICKED)).toBe("ticked");
    expect(boxGlyph("Wingdings2,Bold", WD2_TICKED)).toBe("ticked");
  });

  it("knows the Unicode ballot boxes in any font", () => {
    expect(boxGlyph("DejaVuSans", EMPTY)).toBe("empty");
    expect(boxGlyph("DejaVuSans", TICKED)).toBe("ticked");
    expect(boxGlyph("ArialUnicode", "☑")).toBe("ticked");
  });

  it("gives unknown for another glyph of a symbol font, and for another box or check mark", () => {
    expect(boxGlyph("Wingdings-Regular", "")).toBe("unknown");
    expect(boxGlyph("Wingdings2,Bold", WD_EMPTY)).toBe("unknown");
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

  it("gives space for the space character of a symbol font (U+F020), and unknown for it in another font", () => {
    expect(boxGlyph("Wingdings2", "\uf020")).toBe("space");
    expect(boxGlyph("FAAADD+Wingdings-Regular", "\uf020")).toBe("space");
    expect(boxGlyph("", "\uf020")).toBe("unknown");
    expect(boxGlyph("Calibri", "\uf020")).toBeNull();
  });

  it("gives bullet for the small and the large black square, and null for plain text", () => {
    expect(boxGlyph("Calibri", "▪")).toBe("bullet");
    expect(boxGlyph("Calibri", "■")).toBe("bullet");
    expect(boxGlyph("Calibri", "a")).toBeNull();
    expect(boxGlyph("SymbolMT", "•")).toBeNull();
  });

  it("names the font pattern and the code point of each rule", () => {
    for (const rule of TICK_GLYPHS) expect(rule.codePoint).toBeGreaterThan(0x20);
  });
});

describe("the transcript rule: the layout mode", () => {
  // The character width of these pages is 5 points: each item is 5 points wide per character.
  it("starts each run at its column of the character grid, from the leftmost item of the page", () => {
    expect(page([item("Left", 40, 700), item("Right", 140, 700)])).toEqual([`Left${" ".repeat(16)}Right`]);
  });

  it("keeps the indent of a line that starts right of the left edge", () => {
    expect(page([item("Left", 40, 720), item("Column", 200, 700)])).toEqual(["Left", `${" ".repeat(32)}Column`]);
  });

  it("puts one space between a run and the run before it when they overlap or touch, and none inside a word", () => {
    expect(page([item("abc", 40, 700), item("def", 50, 700)])).toEqual(["abc def"]);
    expect(page([item("one", 40, 700), item("two", 57, 700)])).toEqual(["one two"]);
    expect(page([item("Insur", 40, 700), item("ance", 65.5, 700)])).toEqual(["Insurance"]);
  });

  it("puts items within 0.3 text heights of one baseline on one line, in x order, whatever the order of the items", () => {
    expect(page([item("b", 100, 697.5), item("a", 40, 700), item("c", 40, 696.5)])).toEqual([`a${" ".repeat(11)}b`, "c"]);
  });

  it("caps the column at 300, so that a wide layout cannot make a long line", () => {
    const lines = page([item("Left", 0, 700, "Calibri", 10, 0.4), item("Right", 590, 700, "Calibri", 10, 0.5)]);
    expect(lines).toEqual([`Left${" ".repeat(296)}Right`]);
  });

  it("writes each box in place as [x] or [ ], and attaches it to nothing", () => {
    expect(page([item(`Smoke alarm ${TICKED} Yes ${EMPTY} No`, 40, 700)])).toEqual(["Smoke alarm [x] Yes [ ] No"]);
    expect(page([item(`Smoker ${EMPTY}`, 40, 700)])).toEqual(["Smoker [ ]"]);
  });

  it("keeps bold text as plain text, with no heading mark", () => {
    expect(folded([item("Insured Details", 40, 720, B, 16), item("Name", 40, 700, B), item("Acme", 200, 700)])).toEqual(["Insured Details", "Name Acme"]);
  });

  it("puts a 'Page N' marker before each page, with a blank line between pages", () => {
    expect(transcript([{ page: 1, items: [item("a", 40, 700)] }, { page: 2, items: [item("b", 40, 700)] }])).toBe("Page 1\na\n\nPage 2\nb");
  });

  it("keeps a square bullet as text", () => {
    expect(folded([item("Notes", 40, 700, B), item("\u25aa", 200, 700), item("Some note", 207, 700)])).toEqual(["Notes \u25aa Some note"]);
  });

  it("probe 6e: each box stands in the column of its header, also with close Yes and No headers", () => {
    const [header = "", row = ""] = page([
      item("Yes", 500, 730, B, 8, 13),
      item("No", 516, 730, B, 8, 10),
      item("Any claims", 40, 700, B, 8),
      item("None", 200, 700, "Calibri", 8),
      item(TICKED, 518, 700, D, 8, 6),
    ]);
    const box = centre(row, "[x]");
    expect(Math.abs(box - centre(header, "No"))).toBeLessThan(Math.abs(box - centre(header, "Yes")));
  });

  it("probe 1c: each box stands in the column of its own header of two Yes and No sets", () => {
    const [header = "", row = ""] = page([
      item("Yes", 240, 730, B), item("No", 270, 730, B), item("Yes", 520, 730, B), item("No", 550, 730, B),
      item("Alarm", 40, 700, B), item("Fitted", 150, 700), item(TICKED, 245, 700, D),
      item("Sprinkler", 320, 700, B), item("None", 430, 700), item(EMPTY, 552, 700, D),
    ]);
    const ticked = centre(row, "[x]");
    const empty = centre(row, "[ ]");
    const [firstYes, firstNo] = [centre(header, "Yes"), centre(header, "No")];
    const [secondYes, secondNo] = [centre(header, "Yes", header.indexOf("No") + 2), centre(header, "No", header.indexOf("No") + 2)];
    expect(Math.abs(ticked - firstYes)).toBeLessThan(Math.abs(ticked - firstNo));
    expect(Math.abs(empty - secondNo)).toBeLessThan(Math.abs(empty - secondYes));
  });
});

describe("the transcript of each probe layout of the review", () => {
  const cases: [string, PdfTextItem[], string[]][] = [
    [
      "1a two Yes/No sets, same rows",
      [
        item("Yes", 240, 730, B), item("No", 270, 730, B), item("Yes", 520, 730, B), item("No", 550, 730, B),
        item("Alarm", 40, 700, B), item("Fitted", 150, 700), item(TICKED, 245, 700, D), item(EMPTY, 272, 700, D),
        item("Sprinkler", 320, 700, B), item("None", 430, 700), item(EMPTY, 525, 700, D), item(TICKED, 552, 700, D),
      ],
      ["Yes No Yes No", "Alarm Fitted [x] [ ] Sprinkler None [ ] [x]"],
    ],
    [
      "1b two Yes/No sets, right rows offset",
      [
        item("Yes", 240, 730, B), item("No", 270, 730, B), item("Yes", 520, 730, B), item("No", 550, 730, B),
        item("Alarm", 40, 700, B), item("Fitted", 150, 700), item(TICKED, 245, 700, D), item(EMPTY, 272, 700, D),
        item("Sprinkler", 320, 690, B), item("None", 430, 690), item(EMPTY, 525, 690, D), item(TICKED, 552, 690, D),
      ],
      ["Yes No Yes No", "Alarm Fitted [x] [ ]", "Sprinkler None [ ] [x]"],
    ],
    [
      "1c one box in each row on one line",
      [
        item("Yes", 240, 730, B), item("No", 270, 730, B), item("Yes", 520, 730, B), item("No", 550, 730, B),
        item("Alarm", 40, 700, B), item("Fitted", 150, 700), item(TICKED, 245, 700, D),
        item("Sprinkler", 320, 700, B), item("None", 430, 700), item(EMPTY, 552, 700, D),
      ],
      ["Yes No Yes No", "Alarm Fitted [x] Sprinkler None [ ]"],
    ],
    [
      "5a table with a box cell",
      [
        item("Insurer", 40, 760, B), item("Premium", 200, 760, B), item("Selected", 350, 760, B),
        item("Aviva", 40, 745), item("1,000", 200, 745), item(TICKED, 360, 745, D),
        item("Axa", 40, 730), item("2,000", 200, 730), item(EMPTY, 360, 730, D),
      ],
      ["Insurer Premium Selected", "Aviva 1,000 [x]", "Axa 2,000 [ ]"],
    ],
    [
      "6a narrow Yes/No, box between",
      [item("Yes", 500, 730, B, 8, 13), item("No", 516, 730, B, 8, 10), item("Any claims", 40, 700, B, 8), item("Text", 200, 700, "Calibri", 8), item(TICKED, 511, 700, D, 8, 6)],
      ["Yes No", "Any claims Text [x]"],
    ],
    [
      "6b narrow Y/N, box between",
      [item("Y", 500, 730, B, 10, 5), item("N", 510, 730, B, 10, 5), item("Any claims", 40, 700, B), item("Text", 200, 700), item(TICKED, 504, 700, D, 10, 4)],
      ["Y N", "Any claims Text [x]"],
    ],
    ["6c single Yes, box off centre", [item("Yes", 500, 730, B), item("Any claims", 40, 700, B), item("Text", 200, 700), item(TICKED, 513, 700, D, 10, 5)], ["Yes", "Any claims Text [x]"]],
    [
      "6d 8 point Y/N, box between",
      [item("Y", 500, 730, B, 8, 3), item("N", 510.5, 730, B, 8, 3), item("Any claims", 40, 700, B, 8), item("Text", 200, 700, "Calibri", 8), item(TICKED, 505, 700, D, 8, 3.5)],
      ["Y N", "Any claims Text [x]"],
    ],
    [
      "6e Yes No header, box under No only",
      [item("Yes", 500, 730, B, 8, 13), item("No", 516, 730, B, 8, 10), item("Any claims", 40, 700, B, 8), item("None", 200, 700, "Calibri", 8), item(TICKED, 518, 700, D, 8, 6)],
      ["Yes No", "Any claims None [x]"],
    ],
    ["8a two values that overlap one label", [item("Address", 40, 700, B), item("1 High St", 200, 706), item("Town", 200, 694)], ["1 High St", "Address", "Town"]],
    ["8b two values on the line of a label", [item("Name", 40, 700, B), item("Acme", 200, 700), item("Ltd", 400, 700)], ["Name Acme Ltd"]],
    ["8c one value between two labels", [item("Name", 40, 706, B), item("Trade", 40, 694, B), item("Acme", 200, 700)], ["Name", "Acme", "Trade"]],
    [
      "8d a value between two labels",
      [item("Ref", 40, 740, B), item("X1", 200, 740), item("Name", 40, 708, B), item("Trade", 40, 692, B), item("Acme", 200, 700)],
      ["Ref X1", "Name", "Acme", "Trade"],
    ],
    ["8e two columns, right row 10 lower", [item("Name", 40, 700, B), item("Acme", 120, 700), item("Cover", 300, 690, B), item("Buildings", 400, 698)], ["Name Acme Buildings", "Cover"]],
    ["8f two columns, right row 4 lower", [item("Name", 40, 700, B), item("Acme", 120, 700), item("Cover", 300, 696, B), item("Buildings", 400, 699)], ["Name Acme Buildings", "Cover"]],
    ["13a box inside an item, after its option", [item("Sum insured", 40, 700, B), item(`500,000 Index linked ${TICKED} Excess 250`, 200, 700)], ["Sum insured 500,000 Index linked [x] Excess 250"]],  ];
  // The probes compare the folded lines: the order of the text and of each box. The layout tests above check columns.
  for (const [name, items, expected] of cases) {
    it(name, () => {
      expect(folded(items)).toEqual(expected);
    });
  }

  // Round 5 of the review: on a line with a box, each item must land in its own column. In these probes the items are
  // 5 points a character and a box glyph is narrower than "[x]", so the item after a box lands late. The page is not read.
  const late: [string, PdfTextItem[]][] = [
    ["3a box then bold label", [item("Alarm", 40, 700, B), item(TICKED, 200, 700, D), item("Cover", 212, 700, B), item("Buildings", 300, 700)]],
    ["3b box then bold label, no value", [item("Alarm", 40, 700, B), item("Fitted", 150, 700), item(TICKED, 200, 700, D), item("Index", 212, 700, B)]],
    ["4a box after its option", [item("Sum insured", 40, 700, B), item("500,000", 200, 700), item("Index linked", 260, 700), item(TICKED, 322, 700, D)]],
    [
      "5b table, box at the left of the text of a cell",
      [
        item("Insurer", 40, 760, B), item("Premium", 200, 760, B), item("Notes", 350, 760, B),
        item("Aviva", 40, 745), item("1,000", 200, 745), item(TICKED, 350, 745, D), item("Lead", 362, 745),
        item("Axa", 40, 730), item("2,000", 200, 730), item(EMPTY, 350, 730, D), item("Lead", 362, 730),
      ],
    ],
    [
      "7 wrapped label and value with a box",
      [item("Business", 40, 700, B), item("description", 40, 688, B), item("Manufacture of", 200, 700), item(TICKED, 200, 688, D), item("metal parts", 212, 688)],
    ],
    ["9 Wingdings 2 tick and Wingdings empty box", [item("Alarm", 40, 700, B), item(WD2_TICKED, 200, 700, WD2), item("Yes", 212, 700), item(WD_EMPTY, 260, 700, WD), item("No", 272, 700)]],
    ["9b Wingdings boxes after their words", [item("Alarm", 40, 700, B), item("Yes", 200, 700), item(WD2_TICKED, 220, 700, WD2), item("No", 232, 700), item(WD_EMPTY, 250, 700, WD)]],
    ["10a bold label over a list", [item("Cover", 40, 730, B), item(TICKED, 40, 715, D), item("Buildings", 52, 715), item(EMPTY, 40, 700, D), item("Contents", 52, 700)]],
    ["10b label and value over a box", [item("Sum insured", 40, 730, B), item("500,000", 200, 730), item(TICKED, 40, 715, D), item("Index linked", 52, 715)]],
    ["11 items right to left", [item("Alarm", 40, 700, B), item("No", 272, 700), item(EMPTY, 260, 700, D), item("Yes", 212, 700), item(TICKED, 200, 700, D)]],
    ["original: box before an option after a value", [item("Sum insured", 40, 700, B), item("500,000", 200, 700), item(TICKED, 290, 700, D), item("Index linked", 300, 700)]],
    ["14 box then a plain value of a second column", [item("Alarm", 40, 700, B), item(TICKED, 200, 700, D), item("Acme", 212, 700), item("Name", 300, 700, B), item("Bob", 400, 700)]],
    [
      "15 label over a list, two lines up",
      [item("Risks", 40, 740, B), item("Fire", 200, 740), item(TICKED, 40, 715, D), item("Theft", 52, 715), item(EMPTY, 40, 700, D), item("Flood", 52, 700)],
    ],
  ];
  for (const [name, items] of late) {
    it(`${name}: an item lands late on a line with a box, so the page is not read`, () => {
      expect(layoutPdf([{ page: 1, items }]).unread.map((entry) => entry.reason)).toEqual(["column-shift"]);
    });
  }

  it("2a and 2b: a box on the next page is written where it stands, with no header of the page before", () => {
    const yesPage: PdfPageText = { page: 1, items: [item("Yes", 520, 730, B), item("Any claims", 40, 700, B), item("See schedule", 200, 700), item(TICKED, 522, 700, D)] };
    expect(
      foldedText(transcript([yesPage, { page: 2, items: [item("Section 2 Vehicles", 40, 760, B, 16), item("Vehicle", 40, 730, B), item("Ford Transit", 200, 730), item(TICKED, 522, 730, D)] }])),
    ).toBe(["Page 1", "Yes", "Any claims See schedule [x]", "", "Page 2", "Section 2 Vehicles", "Vehicle Ford Transit [x]"].join("\n"));
    expect(
      foldedText(transcript([
        yesPage,
        {
          page: 2,
          items: [item("Item", 40, 760, B), item("Amount", 200, 760, B), item("Notes", 350, 760, B), item("Van", 40, 745), item("1,000", 200, 745), item("ok", 350, 745), item(TICKED, 522, 745, D)],
        },
      ])),
    ).toBe(["Page 1", "Yes", "Any claims See schedule [x]", "", "Page 2", "Item Amount Notes", "Van 1,000 ok [x]"].join("\n"));
  });
});

describe("pages not read", () => {
  it("marks a page with only white space as not read", () => {
    const { text, unread } = layoutPdf([{ page: 1, items: [item("   ", 40, 700)] }]);
    expect(unread).toEqual([{ page: 1, reason: "no-text", detail: "The page has no text layer." }]);
    expect(text).toBe("Page 1\n(Not read. The page has no text layer.)");
  });

  it("reads a Wingdings 2 tick followed by the symbol space U+F020 in one item, as a broker presentation gives it", () => {
    const lines = folded([
      item("CCTV", 300, 705),
      item("\uf054\uf020", 498, 705, "Wingdings2", 10, 22.8),
      item(WD_EMPTY, 522, 705, WD, 10, 10.7),
      item("Intruder Alarm", 300, 665),
      item("\uf06f\uf020", 498, 665, "Wingdings-Regular", 10, 22.8),
      item(WD2_TICKED, 522, 665, "Wingdings2", 10, 10.7),
    ]);
    expect(lines).toEqual(["CCTV [x] [ ]", "Intruder Alarm [ ] [x]"]);
  });

  it("marks a page with a Wingdings bullet as not read, because the map does not know it", () => {
    const { unread } = layoutPdf([{ page: 1, items: [item("Notes", 40, 700, B), item("", 200, 700, WD), item("Some note", 215, 700)] }]);
    expect(unread).toEqual([{ page: 1, reason: "unknown-glyph", detail: "The page has a box glyph that Assist does not know: U+F0A7 in Wingdings-Regular." }]);
  });

  it("names the font of an unknown glyph with at most 40 safe characters, or as a font with no name", () => {
    const font = `<img src=x>${"Wingdings".repeat(8)}`;
    const named = layoutPdf([{ page: 1, items: [item("", 200, 700, font)] }]).unread[0]?.detail ?? "";
    const name = named.replace(/^.* in /, "").replace(/\.$/, "");
    expect(name.length).toBeLessThanOrEqual(40);
    expect(name).toMatch(/^[A-Za-z0-9 ,+-]+$/);
    expect(layoutPdf([{ page: 1, items: [item("", 200, 700, "")] }]).unread[0]?.detail).toBe(
      "The page has a box glyph that Assist does not know: U+E000 in a font with no name.",
    );
  });

  it("marks a page with rotated, sheared, upside down, or mirrored text as not read", () => {
    const odd = (transform: number[]): PdfTextItem => ({ ...item("Confidential draft", 210, 700), transform });
    const transforms = [
      [0, 10, -10, 0, 210, 700],
      [10, 0, 5, 10, 212, 700],
      [10, 2, 0, 10, 212, 700],
      [10, 1e-3, 0, 10, 212, 700],
      [-10, 0, 0, -10, 212, 700],
      [-10, 0, 0, 10, 212, 700],
      [10, 0, 0, -10, 212, 700],
    ];
    for (const transform of transforms.map(odd)) {
      const { text, unread } = layoutPdf([{ page: 1, items: [item("Alarm", 40, 700, B), item(TICKED, 200, 700, D), transform] }]);
      expect(unread).toEqual([{ page: 1, reason: "rotated-text", detail: "The page has rotated or skewed text." }]);
      expect(text).toBe("Page 1\n(Not read. The page has rotated or skewed text.)");
    }
  });

  it("reads a page whose items have an upright transform", () => {
    expect(folded([{ ...item("Alarm", 40, 700, B), transform: [10, 0, 0, 10, 40, 700] }, { ...item(TICKED, 200, 700, D), transform: [12, 0, 0, 12, 200, 700] }])).toEqual(["Alarm [x]"]);
  });

  it("reads an italic shear, and b and c under 1e-6 of a, as upright", () => {
    for (const transform of [
      [10, 0, 2, 10, 210, 700],
      [10, 0, -3.5, 10, 210, 700],
      [10, 1e-9, 0, 10, 210, 700],
      [10, 6e-17, 6e-17, 10, 210, 700],
    ]) {
      expect(folded([item("Alarm", 40, 700, B), { ...item("Fitted", 210, 700), transform }])).toEqual(["Alarm Fitted"]);
    }
  });

  it("reads a page with entries of -0, and a page whose only rotated item is white space (probes R4, R5)", () => {
    expect(folded([{ ...item("Alarm", 40, 700, B), transform: [10, -0, -0, 10, 40, 700] }])).toEqual(["Alarm"]);
    expect(folded([item("Alarm", 40, 700, B), { ...item("   ", 100, 700), transform: [0, 10, -10, 0, 100, 700] }])).toEqual(["Alarm"]);
  });

  it("joins a box to the nearest text line within half a text height (probes F2, F3, F4, L4)", () => {
    expect(folded([item("Smoker", 40, 700), item(TICKED, 100, 703.5, D, 6, 6)])).toEqual(["Smoker [x]"]);
    expect(folded([item("Smoker", 40, 700), item(TICKED, 100, 703.5, D, 10, 6)])).toEqual(["Smoker [x]"]);
    expect(folded([item(TICKED, 100, 703.5, D, 10, 6), item("Smoker", 40, 700)])).toEqual(["Smoker [x]"]);
    expect(folded([item("Smoker", 40, 700, B, 8), item(TICKED, 200, 703.5, D), item("Diabetic", 40, 680, B, 8), item(EMPTY, 200, 683.5, D)])).toEqual([
      "Smoker [x]",
      "Diabetic [ ]",
    ]);
  });

  it("marks a page not read when a box is as near two text lines (probe F5)", () => {
    const { unread } = layoutPdf([{ page: 1, items: [item("Upper", 200, 705.8), item(TICKED, 100, 702.9, D, 10, 6), item("Lower", 40, 700)] }]);
    expect(unread).toEqual([{ page: 1, reason: "box-between-lines", detail: "The page has a tick box between two lines of text." }]);
  });

  it("marks a page not read when a box is more than half a text height from every text line", () => {
    const above = [item("Smoker", 40, 700, B, 8), item(TICKED, 200, 706, D), item("Diabetic", 40, 680, B, 8), item(EMPTY, 200, 686, D)];
    const below = [item("Smoker", 40, 700, B, 8), item(TICKED, 200, 694, D), item("Diabetic", 40, 680, B, 8), item(EMPTY, 200, 674, D)];
    for (const items of [above, below]) {
      const { text, unread } = layoutPdf([{ page: 1, items }]);
      expect(unread).toEqual([{ page: 1, reason: "box-own-line", detail: "The page has a tick box on a line with no text." }]);
      expect(text).toBe("Page 1\n(Not read. The page has a tick box on a line with no text.)");
    }
  });
});

// The guard of the columns (review of 2026-11-27, round 4). The probe items have a width per character, w.
const pw = (text: string, x: number, y: number, options: { font?: string; h?: number; w?: number } = {}): PdfTextItem =>
  item(text, x, y, options.font ?? "Calibri", options.h ?? 10, (options.w ?? 5) * [...text].length);

const NO_BOX_VALUES = Array.from({ length: 9 }, (_, index) => [
  pw("\u00a3250,000", 300, 600 - index * 14, { w: 5.1 }),
  pw("2019", 420, 600 - index * 14, { w: 5.1 }),
  pw("Yes", 480, 600 - index * 14, { w: 5.1 }),
]).flat();
const LABEL = "Has any proposer or director ever been convicted of";

describe("the guard of the columns", () => {
  it("probe R2: a narrow label would push the Yes box under No, so the page is not read", () => {
    const { unread } = layoutPdf([
      {
        page: 1,
        items: [
          pw("Statement", 40, 760), pw("Yes", 290, 760, { w: 5.1 }), pw("No", 320, 760, { w: 5.1 }),
          pw(LABEL, 40, 740, { w: 4.5 }), pw(TICKED, 292, 740, { font: D, w: 8 }),
          ...NO_BOX_VALUES,
        ],
      },
    ]);
    expect(unread).toEqual([{ page: 1, reason: "column-shift", detail: "The page has a tick box or a column header that the layout would move to another column." }]);
  });

  it("keeps a pushed item on a page with no box", () => {
    const lines = folded([pw("Statement", 40, 760), pw("Yes", 290, 760, { w: 5.1 }), pw("No", 320, 760, { w: 5.1 }), pw(LABEL, 40, 740, { w: 4.5 }), pw("Noted", 292, 740), ...NO_BOX_VALUES]);
    expect(lines[1]).toBe(`${LABEL} Noted`);
  });

  it("probe 4b: boxes packed after their words would push the next box, so the page is not read", () => {
    const { unread } = layoutPdf([{ page: 1, items: [item("Alarm", 40, 700, B), item("Yes", 200, 700), item(TICKED, 217, 700, D), item("No", 230, 700), item(EMPTY, 242, 700, D)] }]);
    expect(unread.map((entry) => entry.reason)).toEqual(["column-shift"]);
  });

  it("probe B: a narrow header label sets a narrow grid, and each box stands under its header", () => {
    const lines = page([
      pw("Is it filled in, illicit, little, limit ill-fit lit lilt", 40, 730, { w: 2.6 }), pw("Yes", 190, 730), pw("No", 214, 730),
      pw("Row one", 40, 700), pw(EMPTY, 191, 700, { font: D, w: 6 }), pw(TICKED, 215, 700, { font: D, w: 6 }),
      pw("Row two", 40, 680), pw(TICKED, 191, 680, { font: D, w: 6 }), pw(EMPTY, 215, 680, { font: D, w: 6 }),
    ]);
    const [header = "", one = "", two = ""] = lines;
    const [yes, no] = [centre(header, "Yes"), centre(header, "No")];
    expect(Math.abs(centre(one, "[x]") - no)).toBeLessThan(Math.abs(centre(one, "[x]") - yes));
    expect(Math.abs(centre(two, "[x]") - yes)).toBeLessThan(Math.abs(centre(two, "[x]") - no));
  });

  it("probe C: one box on a row with a narrow label stands under its header", () => {
    const [header = "", row = ""] = page([
      pw("Statement", 40, 730), pw("Yes", 240, 730), pw("No", 262, 730),
      pw("Illicit trading in fill-in liability limits illicitly ill", 40, 700, { w: 2.6 }), pw(TICKED, 241, 700, { font: D, w: 6 }),
    ]);
    const box = centre(row, "[x]");
    expect(Math.abs(box - centre(header, "Yes"))).toBeLessThan(Math.abs(box - centre(header, "No")));
  });

  it("probe G: on a page with no box, text past column 300 is kept at the cap, and none is dropped", () => {
    const lines = page([
      pw("Left", 0, 700, { w: 0.5 }), pw("Far right text that must not drop", 400, 700, { w: 0.5 }),
      pw("Another", 0, 680, { w: 0.5 }), pw("Mid", 160, 680, { w: 0.5 }), pw("Far", 400, 680, { w: 0.5 }),
    ]);
    expect(lines).toEqual([`Left${" ".repeat(296)}Far right text that must not drop`, `Another${" ".repeat(293)}Mid Far`]);
  });

  it("probe G3: on a page with a box, text past column 300 makes the page not read", () => {
    const { unread } = layoutPdf([
      { page: 1, items: [pw("Yes", 540, 730, { w: 1.5 }), pw("No", 560, 730, { w: 1.5 }), pw("Row label", 0, 700, { w: 1.5 }), pw(TICKED, 561, 700, { font: D, w: 1.5 })] },
    ]);
    expect(unread).toEqual([{ page: 1, reason: "column-cap", detail: "The page has a tick box and text past column 300." }]);
  });

  it("probes 1a and 1c: a box one column late would stand under N, so the page is not read", () => {
    const shift = [{ page: 1, reason: "column-shift", detail: "The page has a tick box or a column header that the layout would move to another column." }];
    expect(
      layoutPdf([
        {
          page: 1,
          items: [
            pw("Question", 40, 730), pw("Y", 140, 730), pw("N", 150, 730),
            pw("ABCDEFGHIJKLMNOPQRST", 40, 700), pw(TICKED, 142, 700, { font: D, w: 6 }),
            pw("Another row label", 40, 680), pw(EMPTY, 151, 680, { font: D, w: 6 }),
          ],
        },
      ]).unread,
    ).toEqual(shift);
    expect(
      layoutPdf([
        { page: 1, items: [pw("Question", 40, 730), pw("Y", 140, 730), pw("N", 155, 730), pw("ABCDEFGHIJKLMNOPQRST", 40, 700), pw(TICKED, 142, 700, { font: D, w: 6 })] },
      ]).unread,
    ).toEqual(shift);
  });

  it("keeps the word space on a line with no box of a page with a box", () => {
    expect(folded([pw("one", 40, 720), pw("two", 57, 720), pw("Smoker", 40, 700), pw(TICKED, 100, 700, { font: D, w: 6 })])).toEqual(["one two", "Smoker [x]"]);
  });

  it("refuses a page where a word touches its box, because the word lands late", () => {
    expect(layoutPdf([{ page: 1, items: [pw(TICKED, 40, 700, { font: D, w: 6 }), pw("Yes", 46.5, 700)] }]).unread.map((entry) => entry.reason)).toEqual(["column-shift"]);
  });
});

// Task 9m, sub-task 1 (Heron case 16837811, Nic approved the risk on 2026-11-29). A Yes and No pair of boxes stands
// beside a label of 2 to 4 lines, at the midpoint between two lines of the label. The geometry is the measured geometry
// of the real file: text height 11.1, box height 12, label lines 12.6 apart, rows about 20 apart, the box 6.3 from each
// of the two lines, and the boxes at x 498 and 522. The text is synthetic.
const LABEL_H = 11.1;
const label = (text: string, y: number, x = 300): PdfTextItem => item(text, x, y, "Calibri", LABEL_H);
// The ticked Wingdings 2 box with its symbol space, then the empty Wingdings box, on one baseline.
const pair = (y: number): PdfTextItem[] => [item(`${WD2_TICKED}`, 498, y, "Wingdings2", 12, 22.8), item(WD_EMPTY, 522, y, WD, 12, 10.7)];
const reasons = (items: PdfTextItem[]) => layoutPdf([{ page: 1, items }]).unread.map((entry) => entry.reason);

describe("a box between two lines of one wrapped label", () => {
  it("attaches the boxes to the upper line of a label of 2 lines", () => {
    expect(folded([label("Is the business run", 700), label("from the premises?", 687.4), ...pair(693.7)])).toEqual([
      "Is the business run [x] [ ]",
      "from the premises?",
    ]);
  });

  it("attaches the boxes to the upper line of the pair for a label of 3 and of 4 lines", () => {
    expect(
      folded([
        label("Has the business", 700), label("traded for more", 687.4), label("than three years?", 674.8), ...pair(681.1),
        label("Is any part of", 654.8), label("the building of", 642.2), label("timber or other", 629.6), label("combustible build?", 617), ...pair(648.5),
      ]),
    ).toEqual([
      "Has the business",
      "traded for more [x] [ ]",
      "than three years?",
      "Is any part of [x] [ ]",
      "the building of",
      "timber or other",
      "combustible build?",
    ]);
  });

  it("attaches the boxes with the measured pitch of a label of 4 lines, box between lines 2 and 3", () => {
    expect(folded([label("First line", 412.9), label("Second line", 400.4), label("Third line", 387.7), label("Fourth line", 374.8), ...pair(394.1)])).toEqual([
      "First line",
      "Second line [x] [ ]",
      "Third line",
      "Fourth line",
    ]);
  });

  it("keeps a box on the baseline of a label line on that line, beside a box between two lines", () => {
    expect(folded([label("Is the business run", 700), label("from the premises?", 687.4), ...pair(693.7), label("Any claims?", 667.4), ...pair(667.4)])).toEqual([
      "Is the business run [x] [ ]",
      "from the premises?",
      "Any claims? [x] [ ]",
    ]);
  });

  it("refuses a box nearer to one line than the midpoint allows", () => {
    expect(reasons([label("Is the business run", 700), label("from the premises?", 686), ...pair(694.3)])).toEqual(["box-own-line"]);
  });

  it("refuses a box at the midpoint of two lines that are more than one line pitch apart, such as two rows", () => {
    expect(reasons([label("Any claims?", 700), label("Any convictions?", 680), ...pair(690)])).toEqual(["box-own-line"]);
  });

  it("refuses a box between two lines of a tight list when each line has a box of its own", () => {
    expect(
      reasons([
        label("Option one", 700), ...pair(700),
        label("Option two", 687.4), ...pair(687.4),
        item(TICKED, 498, 693.7, D, 12, 8),
      ]),
    ).toEqual(["box-own-line"]);
  });

  it("refuses a box between two lines that start in different columns", () => {
    expect(reasons([label("Is the business run", 700), label("from the premises?", 687.4, 340), ...pair(693.7)])).toEqual(["box-own-line"]);
  });

  // Review of Task 9m, R2: a chain of midpoint boxes over a tight list would move each tick to the option above it.
  it("R2 refuses a chain of midpoint boxes over a tight list", () => {
    expect(
      reasons([
        label("Business status", 700), label("Option one", 687.4), label("Option two", 674.8), label("Option three", 662.2),
        item(TICKED, 498, 693.7, D, 12, 8), item(EMPTY, 498, 681.1, D, 12, 8), item(EMPTY, 498, 668.5, D, 12, 8),
      ]),
    ).toEqual(["box-own-line"]);
  });

  // R3: the label column is the item nearest left of the box, not the leftmost item of the line.
  it("R3 refuses a box between two lines whose items nearest left of the box start in different columns", () => {
    expect(
      reasons([
        label("Name", 700, 40), label("Status: Option one", 700, 200),
        label("Trade", 687.4, 40), label("Option two", 687.4, 260),
        item(TICKED, 400, 693.7, D, 12, 8),
      ]),
    ).toEqual(["box-own-line"]);
  });

  it("refuses a box as near two lines of one label that start in different columns (probe F5)", () => {
    expect(reasons([label("Upper", 705.8, 340), label("Lower", 700), item(TICKED, 498, 702.9, D, 12, 8)])).toEqual(["box-between-lines"]);
  });

  it("attaches a box as near two adjacent lines of one label that start in the same column", () => {
    expect(folded([label("Upper", 705.8), label("Lower", 700), item(TICKED, 498, 702.9, D, 12, 8)])).toEqual(["Upper [x]", "Lower"]);
  });
});

// Task 9m, sub-task 2. The footer of a page is in a smaller font than the body. The grid of the page is wider than a
// footer character, so the long first item of the footer pushes the next item. A line with no box is measured with its
// own character width. A line with a box keeps the grid of the page.
describe("a pushed item on a line with no box, in a smaller font", () => {
  const FOOTER = "Synthetic Broking Ltd is authorised and regulated by a body (Firm";
  const body = Array.from({ length: 40 }, (_value, index) => pw(`Body line number ${index + 1}`, 40, 760 - index * 14));
  const boxLine = [pw("Smoker", 40, 180), pw(TICKED, 200, 180, { font: D, w: 6 })];
  const footer = (): PdfTextItem[] => {
    const long = pw(FOOTER, 40, 100, { h: 7, w: 3 });
    const reference = pw("Reference", long.x + long.width + 2, 100, { h: 7, w: 3 });
    const number = pw("Number", reference.x + reference.width + 2, 100, { h: 7, w: 3 });
    const tail = pw("A99999)", number.x + number.width + 2, 100, { h: 7, w: 3 });
    return [long, reference, number, tail];
  };

  it("reads a footer of a smaller font under a page with boxes", () => {
    const lines = folded([...body, ...boxLine, ...footer()]);
    expect(lines).toContain("Smoker [x]");
    expect(lines[lines.length - 1]).toBe(`${FOOTER} Reference Number A99999)`);
  });

  // The recheck applies only to a line whose items are all below 0.85 times the median text height of the page. A
  // header line in the body height keeps the refusal, so that its "Yes" never stands right of its true column.
  it("still refuses a header line with no box in the body height, in a narrower font, that is pushed", () => {
    expect(reasons([...body, ...boxLine, pw(LABEL, 40, 140, { w: 4.5 }), pw("Yes", 272, 140, { w: 5.1 })])).toEqual(["column-shift"]);
  });

  // Review of Task 9m, R4: a column header in a small font over the boxes is not a footer. It keeps the refusal.
  it("R4 still refuses a small-font column header over the boxes, pushed on the grid of the page", () => {
    const unknown = pw("Unknown", 300, 200, { h: 8, w: 3 });
    expect(reasons([...body, unknown, pw("Yes", 323, 200, { h: 8, w: 3 }), pw("Smoker", 40, 186), pw(TICKED, 323, 186, { font: D, w: 6 })])).toEqual(["column-shift"]);
  });

  it("still refuses a body line that is pushed in the body font", () => {
    expect(reasons([...body, ...boxLine, pw("ABCDEFGHIJ", 40, 140), pw("Next", 80, 140)])).toEqual(["column-shift"]);
  });

  it("still refuses a line with a box whose item the page grid pushes", () => {
    const [long, reference] = footer();
    expect(reasons([...body, long!, reference!, pw(TICKED, reference!.x + reference!.width + 20, 100, { font: D, w: 6 })])).toEqual(["column-shift"]);
  });
});

// Slice 5 Task 18d: the values of the form fields of a page. pdf-text.ts gives them as items in the form field font,
// with the count of values and whether code could place each one. Synthetic items only.
describe("layoutPdf with form field values", () => {
  const value = (text: string, x: number, y: number) => item(text, x, y, FORM_FIELD_FONT, 16, 250);

  it("reads a field value like printed text, beside its label", () => {
    const { text, unread, formFieldValues } = layoutPdf([{ page: 1, items: [item("Name of firm", 40, 700), value("Synthetic Studio", 150, 698)], formFields: { values: 1, unplaced: false } }]);
    expect(unread).toEqual([]);
    expect(text.split("\n").map(fold)).toEqual(["Page 1", "Name of firm Synthetic Studio"]);
    expect(formFieldValues).toBe(1);
  });

  it("marks a page with a value that code cannot place as not read, and counts no value of it", () => {
    const { text, unread, formFieldValues } = layoutPdf([
      { page: 1, items: [item("Name of firm", 40, 700)], formFields: { values: 3, unplaced: true } },
      { page: 2, items: [item("Trade", 40, 700), value("Synthetic", 150, 698)], formFields: { values: 2, unplaced: false } },
    ]);
    expect(unread).toEqual([{ page: 1, reason: "form-field", detail: "The page has a form field value that Assist cannot place." }]);
    expect(text).toContain("(Not read. The page has a form field value that Assist cannot place.)");
    expect(formFieldValues).toBe(2);
  });

  it("keeps a page whose only text is field values as not read with no-text", () => {
    const { unread, formFieldValues } = layoutPdf([{ page: 1, items: [value("Synthetic", 150, 698)], formFields: { values: 1, unplaced: false } }]);
    expect(unread).toEqual([{ page: 1, reason: "no-text", detail: "The page has no text layer." }]);
    expect(formFieldValues).toBe(0);
  });

  it("gives a count of 0 for pages with no form fields", () => {
    expect(layoutPdf([{ page: 1, items: [item("Name", 40, 700)] }]).formFieldValues).toBe(0);
  });

  // Review of Task 18d, C1 and R1.
  const part = (text: string, x: number, y: number, width: number, fieldLine = 0): PdfTextItem => ({ ...item(text, x, y, FORM_FIELD_FONT, 10, width), fieldLine });

  it("C1 puts a space between two field values whose text touches", () => {
    const { text, unread } = layoutPdf([{ page: 1, items: [item("Limits", 40, 700), part("150000", 100, 700, 30), part("175000", 130, 700, 30)], formFields: { values: 2, unplaced: false } }]);
    expect(unread).toEqual([]);
    expect(text.split("\n").map(fold)).toEqual(["Page 1", "Limits 150000 175000"]);
  });

  it("C1 refuses the page when two field values overlap", () => {
    const { unread } = layoutPdf([{ page: 1, items: [item("Limits", 40, 700), part("150000", 100, 700, 30), part("175000", 120, 700, 30)], formFields: { values: 2, unplaced: false } }]);
    expect(unread.map((page) => page.reason)).toEqual(["form-field"]);
  });

  it("R1 refuses the page when the first line of a value joins no printed line, and keeps the next lines of a value", () => {
    const alone = layoutPdf([{ page: 1, items: [item("Claims", 40, 712), item("Losses", 40, 690), part("Synthetic", 150, 701, 60)], formFields: { values: 1, unplaced: false } }]);
    expect(alone.unread.map((page) => page.reason)).toEqual(["form-field"]);
    // Task 18e (Nic, 2026-11-30): the owner can stand up to 3.5 text heights above. 3.6 text heights is too far.
    const far = layoutPdf([{ page: 1, items: [item("Claims", 40, 712), part("Synthetic", 50, 676, 60), item("Losses", 40, 630)], formFields: { values: 1, unplaced: false } }]);
    expect(far.unread.map((page) => page.reason)).toEqual(["form-field"]);
    const aside = layoutPdf([{ page: 1, items: [item("Claims", 40, 712), part("Synthetic", 200, 702, 60), item("Losses", 40, 680)], formFields: { values: 1, unplaced: false } }]);
    expect(aside.unread.map((page) => page.reason)).toEqual(["form-field"]);
    const tie = layoutPdf([{ page: 1, items: [item("Claims", 40, 714), part("Synthetic", 50, 702, 60), item("Losses", 40, 689)], formFields: { values: 1, unplaced: false } }]);
    expect(tie.unread.map((page) => page.reason)).toEqual(["form-field"]);
    const lines = layoutPdf([{ page: 1, items: [item("Details", 40, 700), part("One", 150, 700, 20), part("Two", 150, 686, 20, 1)], formFields: { values: 1, unplaced: false } }]);
    expect(lines.unread).toEqual([]);
    expect(lines.text.split("\n").map(fold)).toEqual(["Page 1", "Details One", "Two"]);
  });

  it("R1 reads a value under the printed line that owns it: near, overlapping, and clearly nearer than the line below", () => {
    const { text, unread } = layoutPdf([{ page: 1, items: [item("Address of the firm", 40, 715), part("Synthetic Street", 45, 703, 80), item("Next question", 40, 680)], formFields: { values: 1, unplaced: false } }]);
    expect(unread).toEqual([]);
    expect(text.split("\n").map(fold)).toEqual(["Page 1", "Address of the firm", "Synthetic Street", "Next question"]);
  });

  it("R1 reads a value 3.2 text heights under the printed line that owns it (Task 18e)", () => {
    const { text, unread } = layoutPdf([{ page: 1, items: [item("Address of the firm", 40, 712), part("Synthetic Street", 45, 680, 80), item("Next question", 40, 640)], formFields: { values: 1, unplaced: false } }]);
    expect(unread).toEqual([]);
    expect(text.split("\n").map(fold)).toEqual(["Page 1", "Address of the firm", "Synthetic Street", "Next question"]);
  });
});

// Slice 5 Task 18e: invisible text (render mode 3 or 7) that lies on visible text. pdf-text.ts marks an item invisible
// when its font draws only invisible text on the page. The geometry is that of page 1 of a real form (counts and
// coordinates only). The text is synthetic.
describe("layoutPdf with invisible text", () => {
  const TITLE = "Synthetic proposal form for a design practice.";
  const BODY = "Section";
  const HIDDEN_BODY = "Section 1";
  const shown = (text: string, x: number, y: number, width: number, height: number): PdfTextItem => ({ text, x, y, width, height, font: "Arial-BoldMT" });
  const hidden = (text: string, x: number, y: number, width: number, height: number): PdfTextItem => ({ ...shown(text, x, y, width, height), font: "Hidden-Font", invisible: true });
  const box = (glyph: string, x: number): PdfTextItem => ({ text: glyph, x, y: 340.3, width: 8.8, height: 8.7, font: FORM_FIELD_FONT });
  const boxRow = [shown("Partnership", 36.8, 341.3, 47.1, 10), box(EMPTY, 89.5), shown("Sole trader", 170.7, 341.3, 46.1, 10), box(EMPTY, 224.4), shown("LLP", 299.2, 341.3, 12.5, 10), box(TICKED, 321.2)];
  const measured = [shown(TITLE, 36.8, 751.4, 428.6, 21.96), hidden(TITLE, 37.1, 750.8, 493.4, 23.39), shown(BODY, 36.7, 697.4, 35.8, 10.07), hidden(HIDDEN_BODY, 36.8, 697.5, 37.2, 9.96), ...boxRow];

  it("leaves out invisible text that lies on visible text, so the page with boxes reads", () => {
    const { text, unread } = layoutPdf([{ page: 1, items: measured }]);
    expect(unread).toEqual([]);
    expect(text.split("\n").map(fold)).toEqual(["Page 1", TITLE, BODY, "Partnership [ ] Sole trader [ ] LLP [x]"]);
  });

  it("keeps invisible text that lies on no visible text, such as the text layer of a scan", () => {
    const { text, unread } = layoutPdf([{ page: 1, items: [hidden("Synthetic scanned line", 40, 700, 110, 10), shown("Printed footer", 40, 60, 70, 10)] }]);
    expect(unread).toEqual([]);
    expect(text.split("\n").map(fold)).toEqual(["Page 1", "Synthetic scanned line", "Printed footer"]);
  });

  it("keeps the guard when the item on visible text is not invisible", () => {
    const visible = measured.map((entry) => (entry.invisible === true ? { ...entry, invisible: false } : entry));
    expect(layoutPdf([{ page: 1, items: visible }]).unread.map((entry) => entry.reason)).toEqual(["column-shift"]);
  });
});
