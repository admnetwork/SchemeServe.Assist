import { describe, expect, it } from "vitest";
import type { Fact } from "./facts";
import { needsTickProof, proveTickReading } from "./tick-column";

// Task 9v (Nic, 2026-11-30): code proves the column of a marked tick box from the header line above it. All layouts are
// synthetic, in the form of the PDF transcript (pdf-layout.ts).

function fact(value: string, quote: string | string[]): Fact {
  const pieces = Array.isArray(quote) ? quote : [quote];
  return { id: "f", topic: "risk", label: "A fact", value, source: "submission", quote: pieces.join(" … "), ...(pieces.length > 1 ? { quoteParts: pieces } : {}) };
}

const PUB = [
  "Page 2",
  "Statement                                     Yes       No",
  "Any losses in the last 5 years                [ ]       [x]",
  "Listed building                               [ ]       [x]",
  "Any flat roof of felt on timber               [x]       [ ]",
  "Is the business conducted from premises       [x]       [ ]",
  "that are self contained",
  "The business is not self contained            [ ]       [x]",
].join("\n");

describe("needsTickProof", () => {
  it("is true for a tick box fact whose value is not in its quote", () => {
    expect(needsTickProof(fact("No", "Listed building [ ] [x]"))).toBe(true);
  });
  it("is false when the value is in the quote, when there is no box, or when the value is tick marks", () => {
    expect(needsTickProof(fact("No", "CCTV [ ] Yes [x] No"))).toBe(false);
    expect(needsTickProof(fact("No", "Listed building: No"))).toBe(false);
    expect(needsTickProof(fact("[ ] [x]", "Listed building [ ] [x]"))).toBe(false);
  });
});

describe("proveTickReading", () => {
  it("reads the header word above the marked box", () => {
    expect(proveTickReading(PUB, fact("No", "Listed building                               [ ]       [x]"))).toEqual({ ok: true, word: "No" });
    expect(proveTickReading(PUB, fact("Yes", "Any flat roof of felt on timber [x] [ ]"))).toEqual({ ok: true, word: "Yes" });
  });

  it("reads a wrapped label with the boxes on its upper line, and a text line between the header and the boxes", () => {
    expect(proveTickReading(PUB, fact("Yes", ["Is the business conducted from premises [x] [ ]", "that are self contained"]))).toEqual({ ok: true, word: "Yes" });
    expect(proveTickReading(PUB, fact("No", "The business is not self contained [ ] [x]"))).toEqual({ ok: true, word: "No" });
  });

  it("reads a header in the order No Yes", () => {
    const text = ["Page 1", "Question                 No     Yes", "Alarm fitted             [ ]    [x]"].join("\n");
    expect(proveTickReading(text, fact("Yes", "Alarm fitted [ ] [x]"))).toEqual({ ok: true, word: "Yes" });
  });

  it("reads each half of a two-column header", () => {
    const text = ["Page 1", "                Yes  No                  Yes  No", "Alarm fitted    [x]  [ ]     CCTV fitted  [ ]  [x]"].join("\n");
    expect(proveTickReading(text, fact("Yes", "Alarm fitted    [x]  [ ]"))).toEqual({ ok: true, word: "Yes" });
    expect(proveTickReading(text, fact("No", "CCTV fitted  [ ]  [x]"))).toEqual({ ok: true, word: "No" });
    expect(proveTickReading(text, fact("No", "Alarm fitted    [x]  [ ]     CCTV fitted  [ ]  [x]")).ok).toBe(false);
  });

  it("proves nothing across a page break", () => {
    const text = ["Page 1", "Statement              Yes   No", "", "Page 2", "Listed building        [ ]   [x]"].join("\n");
    expect(proveTickReading(text, fact("No", "Listed building [ ] [x]")).ok).toBe(false);
  });

  it("proves nothing with no header or two marks", () => {
    expect(proveTickReading(["Page 1", "Listed building   [ ]   [x]"].join("\n"), fact("No", "Listed building [ ] [x]")).ok).toBe(false);
    expect(proveTickReading(["Page 1", "Statement        Yes   No", "Listed building  [x]   [x]"].join("\n"), fact("No", "Listed building [x] [x]")).ok).toBe(false);
  });

  it("reads a box between two words by order when the header and the box line have the same count", () => {
    // Before the order proof (Task 9v follow-up), code refused this layout.
    expect(proveTickReading(["Page 1", "Statement        Yes      No", "Listed building      [x]     [ ]"].join("\n"), fact("No", "Listed building [x] [ ]"))).toEqual({ ok: true, word: "Yes" });
  });

  it("proves nothing past the line limit or across a box line of another header", () => {
    const far = ["Page 1", "Statement   Yes   No", ...Array.from({ length: 20 }, (_, index) => `Note line ${index + 1}`), "Listed      [ ]   [x]"].join("\n");
    expect(proveTickReading(far, fact("No", "Listed [ ] [x]")).ok).toBe(false);
    const shifted = ["Page 1", "Statement   Yes   No", "Other row [x]       [ ]        [ ]", "Listed      [ ]   [x]"].join("\n");
    expect(proveTickReading(shifted, fact("No", "Listed [ ] [x]")).ok).toBe(false);
  });

  it("proves nothing for a quote at two places", () => {
    const text = ["Page 1", "Statement   Yes   No", "Listed      [ ]   [x]", "Listed      [ ]   [x]"].join("\n");
    expect(proveTickReading(text, fact("No", "Listed [ ] [x]")).ok).toBe(false);
  });

  // Coordinator, 2026-11-30: a real transcript in layout mode puts a blank line between rows, and the header can stand
  // more than 10 physical lines above the last box of a block. A block of 6 boxes with 2-line labels is synthetic here.
  const row = (label: string, boxes = "") => (boxes === "" ? label : `${label.padEnd(40)}${boxes}`);
  const LABELS: [string, string, string][] = [
    ["The business is not self contained", "with its own means of access", "[ ]     [x]"],
    ["The premises is in an area with a", "history of flooding", "[ ]     [x]"],
    ["The premises is used for any trade", "other than the one stated", "[ ]     [x]"],
    ["The premises has a flat roof of", "felt on timber over a part", "[x]     [ ]"],
    ["The proposer has been declared", "bankrupt in the last ten years", "[ ]     [x]"],
    ["The premises is left empty for", "more than thirty days in a row", "[x]     [ ]"],
  ];
  const BLOCK = ["Page 3", "Material facts", "", row("", "Yes     No"), "", ...LABELS.flatMap(([upper, lower, boxes]) => [row(upper, boxes), "", lower, ""])].join("\n");

  it("reads a block with blank lines between rows and 2-line labels, with the boxes on the upper line", () => {
    expect(proveTickReading(BLOCK, fact("Yes", ["The premises is left empty for [x] [ ]", "more than thirty days in a row"]))).toEqual({ ok: true, word: "Yes" });
    expect(proveTickReading(BLOCK, fact("No", ["The business is not self contained [ ] [x]", "with its own means of access"]))).toEqual({ ok: true, word: "No" });
  });

  it("proves nothing in that block when a page marker stands between the header and the box", () => {
    const broken = BLOCK.replace("The proposer has been declared", "Page 4\nThe proposer has been declared");
    expect(proveTickReading(broken, fact("Yes", ["The premises is left empty for [x] [ ]", "more than thirty days in a row"])).ok).toBe(false);
  });

  // Task 9v follow-up (Nic's labs run, 2026-11-30): the header of a real presentation is one text item "Yes No". The PDF
  // spreads its two words over the two box columns, but the transcript writes the item with one space. So the header
  // starts one column left of the first box, and "No" ends left of the second box. The position proof finds no word over
  // the second box. Code proves the reading by order: box i stands for option word i of the header.
  const narrow = (label: string, boxes = "") => (boxes === "" ? label : `${label.padEnd(45)}${boxes}`);
  const ROWS: [string, string, string][] = [
    ["The premises has a flat roof of", "felt on timber over a part", "[ ]   [x]"],
    ["The premises is in an area with a", "history of flooding", "[ ]   [x]"],
    ["The premises is left empty for", "more than thirty days in a row", "[x]   [ ]"],
  ];
  const narrowBlock = (rows: [string, string, string][]) =>
    ["Page 5", "Material facts", "", `${"".padEnd(44)}Yes No`, "", ...rows.flatMap(([upper, lower, boxes]) => [narrow(upper, boxes), "", lower, ""])].join("\n");
  const NARROW = narrowBlock(ROWS);
  const left = fact("Yes", ["The premises is left empty for [x] [ ]", "more than thirty days in a row"]);

  it("reads by order a header that is narrower than its box columns and left of them", () => {
    expect(proveTickReading(NARROW, fact("No", ["The premises has a flat roof of [ ] [x]", "felt on timber over a part"]))).toEqual({ ok: true, word: "No" });
    expect(proveTickReading(NARROW, fact("No", ["The premises is in an area with a [ ] [x]", "history of flooding"]))).toEqual({ ok: true, word: "No" });
    expect(proveTickReading(NARROW, left)).toEqual({ ok: true, word: "Yes" });
  });

  it("reads by order a header in the order No Yes", () => {
    expect(proveTickReading(NARROW.replace("Yes No", "No Yes"), left)).toEqual({ ok: true, word: "No" });
  });

  it("proves nothing by order when a box line of the block has another count of boxes than the header has words", () => {
    const three: [string, string, string][] = [ROWS[0]!, ["The premises has a basement", "used for storage", "[ ]   [x]   [ ]"], ROWS[2]!];
    expect(proveTickReading(narrowBlock(three), left)).toEqual({ ok: false, reason: "other-block" });
    const factThree = narrowBlock([ROWS[0]!, ROWS[1]!, ["The premises is left empty for", "more than thirty days in a row", "[x]   [ ]   [ ]"]]);
    expect(proveTickReading(factThree, fact("Yes", ["The premises is left empty for [x] [ ] [ ]", "more than thirty days in a row"])).ok).toBe(false);
  });

  it("proves nothing by order for a header with another count of option words", () => {
    expect(proveTickReading(NARROW.replace("    Yes No", "N/A Yes No"), left).ok).toBe(false);
  });

  it("proves nothing by order with two marks, or with a page marker between the header and the box", () => {
    const twoMarks = NARROW.replace("[x]   [ ]", "[x]   [x]");
    expect(proveTickReading(twoMarks, fact("Yes", ["The premises is left empty for [x] [x]", "more than thirty days in a row"]))).toEqual({ ok: false, reason: "box-count" });
    const broken = NARROW.replace("The premises is in an area with a", "Page 6\nThe premises is in an area with a");
    expect(proveTickReading(broken, left)).toEqual({ ok: false, reason: "no-header" });
  });
});
