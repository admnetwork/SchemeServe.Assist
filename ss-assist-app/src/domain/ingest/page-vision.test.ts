import { describe, expect, it } from "vitest";
import { layoutPdf, type PdfTextItem } from "./pdf-layout";
import { checkPageReply, judgePage, mergeVisionPages, normalizeReplyLines, optionWords, pageOptions, visionHeader, visionMarkOf, type VisionRead } from "./page-vision";

// Slice 5 Task 18c: the vision fallback for the pages that the transcript marks "not read" (Nic, 2026-11-28).
// The option words of a page come from its text layer. The reply of the vision model must give a box state next to
// each one, "None" included. A page with no text layer has no check. Synthetic items only.

const item = (text: string, x: number, y: number, font = "Calibri", height = 10, width?: number): PdfTextItem => ({
  text,
  x,
  y,
  width: width ?? text.length * 5,
  height,
  font,
});
const D = "DejaVuSans";
const WD = "Wingdings-Regular";
const TICKED = "☒";
const EMPTY = "☐";

// The option word of a box, with the state that the text layer gives, or null when the glyph map does not know it.
const w = (word: string, state: "ticked" | "empty" | null) => ({ word, state });

describe("optionWords", () => {
  it("gives the word after each box of an inline tick list, None included, with the state of each box", () => {
    const items = [
      item("Alarm type", 40, 700),
      item(TICKED, 150, 700, D, 10, 8),
      item("Monitored", 160, 700),
      item(EMPTY, 220, 700, D, 10, 8),
      item("Bells only", 230, 700),
      item(EMPTY, 300, 700, D, 10, 8),
      item("None", 310, 700),
    ];
    expect(optionWords({ page: 1, items })).toEqual([w("Monitored", "ticked"), w("Bells", "empty"), w("None", "empty")]);
  });

  it("gives the word before a box that stands after its label", () => {
    const items = [item("Yes", 200, 700), item(TICKED, 218, 700, D, 10, 8), item("No", 260, 700), item(EMPTY, 273, 700, D, 10, 8)];
    expect(optionWords({ page: 1, items })).toEqual([w("Yes", "ticked"), w("No", "empty")]);
  });

  it("reads a box and its word in one item", () => {
    expect(optionWords({ page: 1, items: [item(`${EMPTY} None of these`, 40, 700, D)] })).toEqual([w("None", "empty")]);
  });

  it("takes a box a little off the line of its word, as on a page with a box on its own line", () => {
    const items = [item(EMPTY, 40, 707, D, 10, 8), item("None", 52, 700)];
    expect(optionWords({ page: 1, items })).toEqual([w("None", "empty")]);
  });

  it("gives no state for a box glyph that the map does not know", () => {
    expect(optionWords({ page: 1, items: [item("\uF0A7", 40, 700, WD, 10, 8), item("None", 52, 700)] })).toEqual([w("None", null)]);
  });

  it("gives the word of the option of a box in a Yes column far right of it, as in the real presentation", () => {
    const items = [item("Yes", 520, 470), item("None", 199, 452), item(EMPTY, 522, 451.7, D, 12, 9), item("CCTV", 199, 432), item(TICKED, 522, 431.7, D, 12, 9)];
    expect(optionWords({ page: 1, items })).toEqual([w("None", "empty"), w("CCTV", "ticked")]);
  });

  it("gives one word for a row of a Yes and No column table, the last word of the label, with the state of its first box", () => {
    const items = [
      item("Yes", 300, 720),
      item("No", 330, 720),
      item("Any losses in the last 5 years", 40, 700),
      item(EMPTY, 302, 700, D, 10, 8),
      item(TICKED, 332, 700, D, 10, 8),
    ];
    // The label stands left of its box, so its option word is its last word, the word next to the box in a reply.
    expect(optionWords({ page: 1, items })).toEqual([w("years", "empty")]);
  });

  it("gives each box of an inline row its own word, when the second box is nearer the first word", () => {
    const items = [item("Smoke alarms fitted", 40, 700), item(TICKED, 200, 700, D, 10, 8), item("Yes", 220, 700, "Calibri", 10, 15), item(EMPTY, 242, 700, D, 10, 8), item("No", 262, 700)];
    expect(optionWords({ page: 1, items })).toEqual([w("Yes", "ticked"), w("No", "empty")]);
  });

  // Review O2 of the third review: a box as near the word on its left as the word on its right takes no word.
  it("gives no word to a box with a tie between two words, so the page is not complete", () => {
    const items = [item("Yes", 200, 700, "Calibri", 10, 15), item(EMPTY, 220, 700, D, 10, 8), item("No", 233, 700, "Calibri", 10, 10)];
    expect(pageOptions({ page: 1, items })).toEqual({ options: [], complete: false });
  });

  // Task 18e: the boxes of one row pair as the reply check pairs the marks of a line. All boxes take the word before
  // them, or all take the word after them, whichever pairs more boxes. Synthetic layout with the measured gaps of the
  // row: a word of 3 characters, box 1 13.2 pt after it, a word of 2 characters 8.4 pt after box 1, then box 2.
  const measuredRow = () => {
    const box1 = 40 + 11 + 13.2;
    const word2 = box1 + 9 + 8.4;
    const box2 = word2 + 7.3 + 17.1;
    return [item("Yes", 40, 700, "Calibri", 10, 11), item(EMPTY, box1, 700, D, 10, 9), item("No", word2, 700, "Calibri", 10, 7.3), item(TICKED, box2, 700, D, 10, 9)];
  };

  it("pairs each box of a row with the word before it, when the second word is nearer the first box (Task 18e)", () => {
    expect(pageOptions({ page: 1, items: measuredRow() })).toEqual({ options: [w("Yes", "empty"), w("No", "ticked")], complete: true });
  });

  it("reads the measured row when the reply gives each box after its word (Task 18e)", () => {
    const { options, complete } = pageOptions({ page: 1, items: measuredRow() });
    expect(judgePage("column-shift", ["Yes [ ] No [x]"], options, complete)).toEqual({ status: "read" });
  });

  it("pairs a row of 5 boxes, each after its word, with the word before each box", () => {
    const words = ["Brick", "Stone", "Timber", "Steel", "Other"];
    const items = words.flatMap((word, index) => [item(word, 40 + index * 80, 700, "Calibri", 10, 30), item(index === 2 ? TICKED : EMPTY, 74 + index * 80, 700, D, 10, 9)]);
    expect(pageOptions({ page: 1, items })).toEqual({ options: words.map((word, index) => w(word, index === 2 ? "ticked" : "empty")), complete: true });
  });

  it("pairs a row where each box stands before its word, when the first word is nearer the second box", () => {
    const items = [item(EMPTY, 40, 700, D, 10, 9), item("Yes", 66.1, 700, "Calibri", 10, 11), item(TICKED, 85.5, 700, D, 10, 9), item("No", 107.7, 700, "Calibri", 10, 7.3)];
    expect(pageOptions({ page: 1, items })).toEqual({ options: [w("Yes", "empty"), w("No", "ticked")], complete: true });
  });

  it("gives no word to the boxes of a row that pairs as many boxes with the word before them as with the word after them", () => {
    const items = [
      item("Yes", 200, 700, "Calibri", 10, 15),
      item(EMPTY, 218, 700, D, 10, 8),
      item("No", 232, 700, "Calibri", 10, 10),
      item(TICKED, 245, 700, D, 10, 8),
      item("Maybe", 259, 700, "Calibri", 10, 25),
    ];
    expect(pageOptions({ page: 1, items })).toEqual({ options: [], complete: false });
  });

  it("gives no word for a page with no box", () => {
    expect(optionWords({ page: 1, items: [item("Name", 40, 700), item("A. Sample", 150, 700)] })).toEqual([]);
  });
});

// Nic's decision of 2026-11-28: a page is "checked" only when each box of the page has a known state and an option word.
describe("pageOptions", () => {
  it("is complete when each box has an option word and a known state", () => {
    const items = [item(TICKED, 150, 700, D, 10, 8), item("Monitored", 160, 700), item(EMPTY, 300, 700, D, 10, 8), item("None", 310, 700)];
    expect(pageOptions({ page: 1, items })).toEqual({ options: [w("Monitored", "ticked"), w("None", "empty")], complete: true });
  });

  it("is not complete with a box that the glyph map does not know", () => {
    expect(pageOptions({ page: 1, items: [item("\uF0A7", 40, 700, WD, 10, 8), item("None", 52, 700)] }).complete).toBe(false);
  });

  it("is not complete with a box that has no option word, such as the second box of a Yes and No table row", () => {
    const items = [item("Any losses", 40, 700), item(EMPTY, 302, 700, D, 10, 8), item(TICKED, 332, 700, D, 10, 8)];
    expect(pageOptions({ page: 1, items }).complete).toBe(false);
  });

  it("is not complete with no box, and with no text layer", () => {
    expect(pageOptions({ page: 1, items: [item("Name", 40, 700)] }).complete).toBe(false);
    expect(pageOptions({ page: 1, items: [] })).toEqual({ options: [], complete: false });
  });
});

describe("checkPageReply", () => {
  const options = [w("Monitored", "ticked"), w("Bells", "empty"), w("None", "empty")];

  it("passes a reply with the state of the text layer beside every option word", () => {
    expect(checkPageReply(["Alarm type [x] Monitored [ ] Bells only [ ] None"], options)).toEqual({ ok: true });
  });

  it("refuses a flipped tick", () => {
    expect(checkPageReply(["Alarm type [ ] Monitored [x] Bells only [ ] None"], options)).toEqual({ ok: false, missing: 0, wrong: 2, extra: 0, order: false });
  });

  it("refuses one mark for two option words", () => {
    expect(checkPageReply(["[x] Yes No"], [w("Yes", "ticked"), w("No", "empty")])).toEqual({ ok: false, missing: 1, wrong: 0, extra: 0, order: false });
  });

  it("passes a box after the word", () => {
    expect(checkPageReply(["Yes [x]   No [ ]"], [w("Yes", "ticked"), w("No", "empty")])).toEqual({ ok: true });
  });

  it("refuses a reply that drops None, as the spike of 2026-11-27 did", () => {
    expect(checkPageReply(["Alarm type [x] Monitored [ ] Bells only"], options)).toEqual({ ok: false, missing: 1, wrong: 0, extra: 0, order: false });
  });

  it("refuses an option word on a line with no box", () => {
    expect(checkPageReply(["Alarm type [x] Monitored [ ] Bells only", "None"], options)).toEqual({ ok: false, missing: 1, wrong: 0, extra: 0, order: false });
  });

  it("passes an option word on a line with a box far from it, as in a Yes column", () => {
    expect(checkPageReply(["None                                   [ ]", "CCTV                                   [x]"], [w("None", "empty"), w("CCTV", "ticked")])).toEqual({ ok: true });
  });

  it("counts each option word and state as often as the text layer holds it", () => {
    const two = [w("Yes", "ticked"), w("No", "empty"), w("Yes", "empty"), w("No", "ticked")];
    expect(checkPageReply(["Alarm [x] Yes [ ] No", "Locks [ ] Yes [x] No"], two)).toEqual({ ok: true });
    expect(checkPageReply(["Alarm [x] Yes [ ] No", "Locks Yes No"], two)).toEqual({ ok: false, missing: 2, wrong: 0, extra: 0, order: false });
  });

  it("matches a whole word only", () => {
    expect(checkPageReply(["[x] Nonesuch"], [w("None", "ticked")])).toEqual({ ok: false, missing: 1, wrong: 0, extra: 0, order: false });
  });

  it("checks only the word of a box whose state code does not know", () => {
    expect(checkPageReply(["[x] None"], [w("None", null)])).toEqual({ ok: true });
    expect(checkPageReply(["[ ] None"], [w("None", null)])).toEqual({ ok: true });
    expect(checkPageReply(["None"], [w("None", null)])).toEqual({ ok: false, missing: 1, wrong: 0, extra: 0, order: false });
  });

  it("passes a page with no option word", () => {
    expect(checkPageReply(["Some text"], [])).toEqual({ ok: true });
  });

  // Review R-A of 2026-11-28: the check compares the words and the states in reading order.
  it("refuses the ticks of two lists that change places when a word repeats", () => {
    const four = [w("Yes", "ticked"), w("No", "empty"), w("Yes", "empty"), w("No", "ticked")];
    expect(checkPageReply(["Q1 [ ] Yes [x] No", "Q2 [x] Yes [ ] No"], four)).toEqual({ ok: false, missing: 0, wrong: 4, extra: 0, order: false });
    const nones = [w("Window", "ticked"), w("None", "ticked"), w("Paint", "empty"), w("None", "empty")];
    expect(checkPageReply(["[x] Window [ ] None", "[ ] Paint [x] None"], nones)).toEqual({ ok: false, missing: 0, wrong: 2, extra: 0, order: false });
  });

  it("refuses an extra mark beside an option word", () => {
    expect(checkPageReply(["[x] Yes [ ] No", "[x] No"], [w("Yes", "ticked"), w("No", "empty")])).toEqual({ ok: false, missing: 0, wrong: 0, extra: 1, order: false });
  });

  it("ignores an option word in label text that is not next to a mark", () => {
    const options = [w("Yes", "ticked"), w("No", "empty")];
    expect(checkPageReply(["No. of claims: [x] Yes [ ] No"], options)).toEqual({ ok: true });
    expect(checkPageReply(["No. of claims: [ ] Yes [x] No"], options)).toEqual({ ok: false, missing: 0, wrong: 2, extra: 0, order: false });
  });

  it("refuses the option words in another order than the text layer", () => {
    expect(checkPageReply(["[ ] No [x] Yes"], [w("Yes", "ticked"), w("No", "empty")])).toEqual({ ok: false, missing: 0, wrong: 0, extra: 0, order: true });
  });

  // Review R1 of the third review, 2026-11-28: on a complete page, a mark that pairs with no option word, a mark more
  // than the page has boxes, and a box-like character other than the two marks each fail as extra.
  it.each([
    ["a mark with no word between two options", ["[ ] Yes [x] [ ] No"], [w("Yes", "empty"), w("No", "empty")]],
    ["a mark after the last option", ["[x] Yes [ ] No [x]"], [w("Yes", "ticked"), w("No", "empty")]],
    ["a mark after the last option, with the words before their marks", ["[ ] Yes [x] No [ ]"], [w("Yes", "empty"), w("No", "ticked")]],
    ["a box glyph beside the marks", ["[x] Yes [ ] No \u2612"], [w("Yes", "ticked"), w("No", "empty")]],
  ])("refuses %s on a complete page", (_name, lines, options) => {
    expect(checkPageReply(lines, options, true)).toMatchObject({ ok: false, extra: 1 });
  });

  it.each(["\u2610", "\u2611", "\u2713", "\u2714", "\u2717", "\u2718", "\u25a1", "\u25a0"])("refuses the box-like character %s in a reply", (char) => {
    expect(checkPageReply([`[x] Yes [ ] No ${char}`], [w("Yes", "ticked"), w("No", "empty")])).toMatchObject({ ok: false, extra: 1 });
  });

  // Fourth review of 2026-11-28 (R-1): an allowlist. A page is read only when every mark-like text of the reply is a
  // canonical "[x]" or "[ ]" that the check paired and compared. Each probe stands on an extra line beside text with no
  // box, on a complete page.
  it.each([
    "[*]",
    "[v]",
    "(x)",
    "( )",
    "[ x ]",
    "[x ]",
    "[]",
    "\uff3b\uff58\uff3d",
    "[\u0445]",
    "[\u00d7]",
    "[x\u200b]",
    "[\u200bx]",
    "[\ufeff ]",
    "[x\u2060]",
    "[x\u0336]",
    "\u2705",
    "\u25cf Male \u25cb Female",
    "(\u2022) Male ( ) Female",
    "\ud83d\uddf9",
    "\u22a0",
    "\u221a",
  ])("refuses the mark %j that is not a canonical mark", (probe) => {
    const lines = ["[x] Yes [ ] No", `Smoker ${probe}`];
    expect(checkPageReply(lines, [w("Yes", "ticked"), w("No", "empty")], true)).toMatchObject({ ok: false });
    expect(judgePage("box-own-line", lines, [w("Yes", "ticked"), w("No", "empty")], true)).toMatchObject({ status: "not-read" });
  });

  // Nic's decision of 2026-11-28: narrow exemptions to the allowlist for the short groups and symbols of normal form text.
  it.each(["Sum insured (\u00a3)", "($)", "(\u20ac)", "(%)", "(1)", "(12)", "(a)", "(ii)", "20\u00b0", "\u00a9 2026", "\u00ae", "\u00bd"])(
    "reads a page with the exempt text %j on an extra line",
    (text) => {
      const lines = ["[x] Yes [ ] No", `Note ${text}`];
      expect(judgePage("box-own-line", lines, [w("Yes", "ticked"), w("No", "empty")], true)).toEqual({ status: "read" });
    },
  );

  it.each(["(x)", "(v)", "(iv)", "[v]", "(X)", "( )", "[]", "(\u2713)", "(\u028b)", "(\u028b\u028b)", "(\u00e9)", "(\u0667)", "(\u0663)"])("still refuses the group %j", (text) => {
    const lines = ["[x] Yes [ ] No", `Note ${text}`];
    expect(judgePage("box-own-line", lines, [w("Yes", "ticked"), w("No", "empty")], true)).toMatchObject({ status: "not-read" });
  });

  it("does not count the signs of normal text", () => {
    const lines = ["Paid \u00a33,180 at 5% & 10/12 - due 2026-11-28, total + fees = 1 < 2 > 0 \u00b1 ~ | \u2212", "[x] Yes [ ] No"];
    expect(checkPageReply(lines, [w("Yes", "ticked"), w("No", "empty")], true)).toEqual({ ok: true });
  });

  // Fourth review (R-2): every line break that the transcript can hold splits the reply.
  it.each([
    ["U+2029", "Yes [x]\u2029No [ ]"],
    ["U+0085", "Yes [x]\u0085No [ ]"],
    ["U+2028", "Yes [x]\u2028No [ ]"],
  ])("splits a reply line at %s", (_name, line) => {
    expect(normalizeReplyLines([line])).toEqual(["Yes [x]", "No [ ]"]);
    expect(checkPageReply([line], [w("Yes", "ticked"), w("No", "empty")], true)).toEqual({ ok: true });
  });

  it("checks a plain reply line with two pairs", () => {
    expect(checkPageReply(["Yes [x] No [ ]"], [w("Yes", "ticked"), w("No", "empty")], true)).toEqual({ ok: true });
  });

  it("removes the controls of the C1 range", () => {
    expect(normalizeReplyLines(["a\u0080b\u009fc"])).toEqual(["abc"]);
  });

  // Review R2 of the third review: the check reads the lines as the transcript writes them.
  it("splits a reply line at each line break before it checks it, as the transcript does", () => {
    expect(checkPageReply(["Smoker\n[x] Pets\n[ ]"], [w("Smoker", "ticked"), w("Pets", "empty")], true)).toMatchObject({ ok: false });
    expect(normalizeReplyLines(["a\r\nb", "c\u0007d", "[X] e"])).toEqual(["a", "b", "cd", "[x] e"]);
  });

  it("pairs a mark only with the option word next to it", () => {
    expect(checkPageReply(["None of the above apply [ ]"], [w("None", "empty")])).toEqual({ ok: false, missing: 1, wrong: 0, extra: 0, order: false });
    expect(checkPageReply(["None of the above apply [ ]"], [w("apply", "empty")])).toEqual({ ok: true });
  });
});

describe("mergeVisionPages", () => {
  // Page 1 reads, page 2 has no text layer, page 3 has a box between two lines.
  const layout = layoutPdf([
    { page: 1, items: [item("Name", 40, 700), item("A. Sample", 150, 700)] },
    { page: 2, items: [] },
    { page: 3, items: [item("Upper", 200, 705.8), item(TICKED, 100, 702.9, D, 10, 6), item("Lower", 40, 700)] },
  ]);
  const [two, three] = layout.unread;

  it("puts the text of each page read under a header that says the vision model read it, in the place of the page", () => {
    const reads: VisionRead[] = [
      { unread: two!, lines: ["Scanned line", "[x] Yes [ ] No"], checked: false },
      { unread: three!, lines: ["Upper", "[x] Lower"], checked: true },
    ];
    const merged = mergeVisionPages(layout.text, reads, 200_000);
    expect(merged.text).toBe(
      [
        layout.text.split("\n\n")[0],
        `${visionHeader(2, false)}\nScanned line\n[x] Yes [ ] No`,
        `${visionHeader(3, true)}\nUpper\n[x] Lower`,
      ].join("\n\n"),
    );
    expect(merged.tooLong).toEqual([]);
    expect(merged.pages.map(({ page, checked }) => ({ page, checked }))).toEqual([
      { page: 2, checked: false },
      { page: 3, checked: true },
    ]);
    for (const page of merged.pages) {
      const block = merged.text.slice(page.start, page.end);
      expect(block.startsWith(visionHeader(page.page, page.checked))).toBe(true);
    }
    expect(merged.text.slice(merged.pages[1]!.end)).toBe("");
  });

  it("says in the header that the vision model read the page, and that code could not check each tick box of a page not checked", () => {
    expect(visionHeader(2, true)).toBe("Page 2 (read by the vision model from an image of the page)");
    expect(visionHeader(2, false)).toBe("Page 2 (read by the vision model from an image of the page. Assist could not check each tick box against a text layer.)");
  });

  it("keeps a page not read when its text would pass the character limit, and never cuts text", () => {
    const merged = mergeVisionPages(layout.text, [{ unread: two!, lines: ["x".repeat(500)], checked: false }], layout.text.length + 100);
    expect(merged.text).toBe(layout.text);
    expect(merged.pages).toEqual([]);
    expect(merged.tooLong).toEqual([2]);
  });

  it("writes each line of the reply on its own line, and removes control characters", () => {
    const merged = mergeVisionPages(layout.text, [{ unread: two!, lines: ["a\nb", "c\u0007d"], checked: false }], 200_000);
    expect(merged.text).toContain(`${visionHeader(2, false)}\na\nb\ncd\n\n`);
  });

  it("writes [X] as [x]", () => {
    const merged = mergeVisionPages(layout.text, [{ unread: two!, lines: ["[X] Yes"], checked: false }], 200_000);
    expect(merged.text).toContain("\n[x] Yes");
  });
});

describe("visionMarkOf", () => {
  const pages = [
    { page: 2, start: 10, end: 40, checked: true },
    { page: 3, start: 42, end: 80, checked: false },
  ];

  it("gives the mark of the page that holds the start of the quote", () => {
    expect(visionMarkOf(pages, { start: 12, end: 20, line: 3 })).toEqual({ page: 2, checked: true });
    expect(visionMarkOf(pages, { start: 50, end: 60, line: 9 })).toEqual({ page: 3, checked: false });
  });

  // Task 18g: a vision page of a PDF in a bundle names its file, and so does the mark.
  it("gives the file of a page of a bundle", () => {
    const bundled = [{ page: 2, start: 10, end: 40, checked: true, file: "claims-statement.pdf" }];
    expect(visionMarkOf(bundled, { start: 12, end: 20, line: 3 })).toEqual({ page: 2, checked: true, file: "claims-statement.pdf" });
  });

  it("marks a quote that starts on a page that code read and ends on a vision page (review O1)", () => {
    expect(visionMarkOf(pages, { start: 5, end: 11, line: 1 })).toEqual({ page: 2, checked: true });
  });

  it("marks a quote across two vision pages with the first page, and not checked when one of them is not checked", () => {
    expect(visionMarkOf(pages, { start: 35, end: 45, line: 6 })).toEqual({ page: 2, checked: false });
  });

  it("gives null for a quote on a page that code read, and for a quote that code did not find", () => {
    expect(visionMarkOf(pages, { start: 0, end: 5, line: 1 })).toBeNull();
    expect(visionMarkOf(pages, { start: 40, end: 42, line: 5 })).toBeNull();
    expect(visionMarkOf(pages, null)).toBeNull();
    expect(visionMarkOf(undefined, { start: 12, end: 20, line: 3 })).toBeNull();
  });
});

// The judgement of one reply, as the browser and the vision runner of eval/ make it (review R2 of 2026-11-28).
describe("judgePage", () => {
  const options = [w("None", "empty"), w("CCTV", "ticked")];

  it("reads and checks a complete page whose reply matches each box", () => {
    expect(judgePage("box-own-line", ["[ ] None [x] CCTV"], options, true)).toEqual({ status: "read" });
  });

  it("leaves a page not read when the reply misses a word or flips a state", () => {
    expect(judgePage("box-own-line", ["[x] CCTV"], options, true)).toEqual({ status: "not-read", missing: 1, wrong: 0, extra: 0, order: false });
    expect(judgePage("box-own-line", ["[x] None [ ] CCTV"], options, true)).toEqual({ status: "not-read", missing: 0, wrong: 2, extra: 0, order: false });
  });

  it("marks a page unchecked with its reason", () => {
    expect(judgePage("no-text", ["Scanned text"], [], false)).toEqual({ status: "unchecked", unchecked: "no-text" });
    expect(judgePage("column-shift", ["Some text"], [], false)).toEqual({ status: "unchecked", unchecked: "no-option" });
    expect(judgePage("unknown-glyph", ["[x] None"], [w("None", null)], false)).toEqual({ status: "unchecked", unchecked: "partial" });
  });
});
