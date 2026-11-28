import { describe, expect, it } from "vitest";
import { layoutPdf, type PdfTextItem } from "./pdf-layout";
import { checkPageReply, mergeVisionPages, optionWords, visionHeader, visionMarkOf, type VisionRead } from "./page-vision";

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

describe("optionWords", () => {
  it("gives the word after each box of an inline tick list, None included", () => {
    const items = [
      item("Alarm type", 40, 700),
      item(TICKED, 150, 700, D, 10, 8),
      item("Monitored", 160, 700),
      item(EMPTY, 220, 700, D, 10, 8),
      item("Bells only", 230, 700),
      item(EMPTY, 300, 700, D, 10, 8),
      item("None", 310, 700),
    ];
    expect(optionWords({ page: 1, items })).toEqual(["Monitored", "Bells", "None"]);
  });

  it("gives the word before a box that stands after its label", () => {
    const items = [item("Yes", 200, 700), item(TICKED, 218, 700, D, 10, 8), item("No", 260, 700), item(EMPTY, 273, 700, D, 10, 8)];
    expect(optionWords({ page: 1, items })).toEqual(["Yes", "No"]);
  });

  it("reads a box and its word in one item", () => {
    expect(optionWords({ page: 1, items: [item(`${EMPTY} None of these`, 40, 700, D)] })).toEqual(["None"]);
  });

  it("takes a box a little off the line of its word, as on a page with a box on its own line", () => {
    const items = [item(EMPTY, 40, 707, D, 10, 8), item("None", 52, 700)];
    expect(optionWords({ page: 1, items })).toEqual(["None"]);
  });

  it("counts a box glyph that the map does not know", () => {
    expect(optionWords({ page: 1, items: [item("\uF0A7", 40, 700, WD, 10, 8), item("None", 52, 700)] })).toEqual(["None"]);
  });

  it("gives the word of the option of a box in a Yes column far right of it, as in the real presentation", () => {
    const items = [item("Yes", 520, 470), item("None", 199, 452), item(EMPTY, 522, 451.7, D, 12, 9), item("CCTV", 199, 432), item(TICKED, 522, 431.7, D, 12, 9)];
    expect(optionWords({ page: 1, items })).toEqual(["None", "CCTV"]);
  });

  it("gives one word for a row of a Yes and No column table, so that the second box does not count its label twice", () => {
    const items = [
      item("Yes", 300, 720),
      item("No", 330, 720),
      item("Any losses in the last 5 years", 40, 700),
      item(EMPTY, 302, 700, D, 10, 8),
      item(TICKED, 332, 700, D, 10, 8),
    ];
    expect(optionWords({ page: 1, items })).toEqual(["Any"]);
  });

  it("gives each box of an inline row its own word, when the second box is nearer the first word", () => {
    const items = [item("Smoke alarms fitted", 40, 700), item(TICKED, 200, 700, D, 10, 8), item("Yes", 220, 700, "Calibri", 10, 15), item(EMPTY, 242, 700, D, 10, 8), item("No", 262, 700)];
    expect(optionWords({ page: 1, items })).toEqual(["Yes", "No"]);
  });

  it("gives no word for a page with no box", () => {
    expect(optionWords({ page: 1, items: [item("Name", 40, 700), item("A. Sample", 150, 700)] })).toEqual([]);
  });
});

describe("checkPageReply", () => {
  const options = ["Monitored", "Bells", "None"];

  it("passes a reply with a box next to every option word", () => {
    expect(checkPageReply(["Alarm type [x] Monitored [ ] Bells only [ ] None"], options)).toEqual({ ok: true });
  });

  it("passes a box after the word", () => {
    expect(checkPageReply(["Yes [x]   No [ ]"], ["Yes", "No"])).toEqual({ ok: true });
  });

  it("refuses a reply that drops None, as the spike of 2026-11-27 did", () => {
    expect(checkPageReply(["Alarm type [x] Monitored [ ] Bells only"], options)).toEqual({ ok: false, missing: 1 });
  });

  it("refuses an option word on a line with no box", () => {
    expect(checkPageReply(["Alarm type [x] Monitored [ ] Bells only", "None"], options)).toEqual({ ok: false, missing: 1 });
  });

  it("passes an option word on a line with a box far from it, as in a Yes column", () => {
    expect(checkPageReply(["None                                   [ ]", "CCTV                                   [x]"], ["None", "CCTV"])).toEqual({ ok: true });
  });

  it("counts each option word as often as the text layer holds it", () => {
    const two = ["Yes", "No", "Yes", "No"];
    expect(checkPageReply(["Alarm [x] Yes [ ] No", "Locks [ ] Yes [x] No"], two)).toEqual({ ok: true });
    expect(checkPageReply(["Alarm [x] Yes [ ] No", "Locks Yes No"], two)).toEqual({ ok: false, missing: 2 });
  });

  it("matches a whole word only", () => {
    expect(checkPageReply(["[x] Nonesuch"], ["None"])).toEqual({ ok: false, missing: 1 });
  });

  it("passes a page with no option word", () => {
    expect(checkPageReply(["Some text"], [])).toEqual({ ok: true });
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

  it("says in the header that the vision model read the page, and that code could not check a page with no text layer", () => {
    expect(visionHeader(2, true)).toBe("Page 2 (read by the vision model from an image of the page)");
    expect(visionHeader(2, false)).toBe("Page 2 (read by the vision model from an image of the page. Assist could not check it against a text layer.)");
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

  it("gives null for a quote on a page that code read, and for a quote that code did not find", () => {
    expect(visionMarkOf(pages, { start: 0, end: 5, line: 1 })).toBeNull();
    expect(visionMarkOf(pages, { start: 40, end: 41, line: 5 })).toBeNull();
    expect(visionMarkOf(pages, null)).toBeNull();
    expect(visionMarkOf(undefined, { start: 12, end: 20, line: 3 })).toBeNull();
  });
});
