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
  // Task 9ah review: in the forms "A B … V" and "A … B … V" of a wrapped label, the span of V lies inside the span of
  // the first piece. The reading is the same as for the one-piece form and the form "A … B V".
  it("reads a wrapped label with its boxes on the first line, in each form of pieces", () => {
    const text = ["Page 1", "Declarations                           Yes No", "Have you had any losses in the        [ ] [x]", "last 5 years?"].join("\n");
    const label = "Have you had any losses in the";
    expect(proveTickReading(text, fact("No", `${label} last 5 years? [ ] [x]`))).toEqual({ ok: true, word: "No" });
    expect(proveTickReading(text, fact("No", [label, "last 5 years? [ ] [x]"]))).toEqual({ ok: true, word: "No" });
    expect(proveTickReading(text, fact("No", [label, "last 5 years?", "[ ] [x]"]))).toEqual({ ok: true, word: "No" });
    expect(proveTickReading(text, fact("No", [`${label} last 5 years?`, "[ ] [x]"]))).toEqual({ ok: true, word: "No" });
  });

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

  it("proves nothing across a page break with a line that is not a repeated page line", () => {
    // Before follow-up 2 of Task 9v, this layout had no line between the header and the page marker. Code now crosses one
    // page marker when each line between is a repeated page line, and no line between is such a line too.
    const text = ["Page 1", "Statement              Yes   No", "Signed for the insurer", "", "Page 2", "Listed building        [ ]   [x]"].join("\n");
    expect(proveTickReading(text, fact("No", "Listed building [ ] [x]"))).toEqual({ ok: false, reason: "no-header" });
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

  it("reads a quote at two places that give the same reading", () => {
    // Before follow-up 2 of Task 9v, code refused a quote at two places. The refusals are in the follow-up 2 tests.
    const text = ["Page 1", "Statement   Yes   No", "Listed      [ ]   [x]", "Listed      [ ]   [x]"].join("\n");
    expect(proveTickReading(text, fact("No", "Listed [ ] [x]"))).toEqual({ ok: true, word: "No" });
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

// Task 9v follow-up 2 (Nic's pub run, 2026-11-30). Synthetic layouts of the three causes that the real file showed.
describe("proveTickReading, follow-up 2", () => {
  const narrow = (label: string, boxes = "") => (boxes === "" ? label : `${label.padEnd(45)}${boxes}`);
  // A disclosure block of a proposer and the same block of a director, on one page. The box lines are equal, so a quote
  // of one box line is at two places.
  const disclosure = (who: string, header = "Yes No", flood = "[ ]   [x]") => [
    `Disclosure of the ${who}`,
    `${"".padEnd(44)}${header}`,
    narrow("Has been declared bankrupt", "[ ]   [x]"),
    narrow("Has a conviction for an offence", "[ ]   [x]"),
    narrow("Has had a claim for flooding", flood),
  ];
  const TWO = (director: string[]) => ["Page 2", ...disclosure("proposer"), "", ...director].join("\n");
  const flood = fact("No", "Has had a claim for flooding [ ] [x]");

  it("reads a quote at two places when each place gives the same proven reading", () => {
    expect(proveTickReading(TWO(disclosure("director")), flood)).toEqual({ ok: true, word: "No" });
    expect(proveTickReading(TWO(disclosure("director")), fact("No", "Has a conviction for an offence [ ] [x]"))).toEqual({ ok: true, word: "No" });
  });

  it("proves nothing for a quote at two places with two different readings", () => {
    expect(proveTickReading(TWO(disclosure("director", "No Yes")), flood)).toEqual({ ok: false, reason: "quote-place" });
  });

  it("proves nothing for a quote at two places when one place is not proven", () => {
    expect(proveTickReading(TWO(disclosure("director", "Yes No N/A")), flood)).toEqual({ ok: false, reason: "quote-place" });
  });

  // A header that is the last body line of a page, then the page footer, the page marker, the page header, and the box
  // rows. The footer and the page header are on each page, with the page number in the text.
  const furniture = (page: number) => ({ head: ["Pub and restaurant proposal form"], foot: [`Page ${page} of 5`, "Proposal form version 2"] });
  const pageOf = (page: number, body: string[]) => [`Page ${page}`, ...furniture(page).head, ...body, ...furniture(page).foot, ""];
  const ROWS = [narrow("The premises has a flat roof", "[ ]   [x]"), "", narrow("The premises has a basement", "[x]   [ ]"), "", narrow("The premises is listed", "[ ]   [x]")];
  const broken = (page3: string[], page4: string[]) =>
    [...pageOf(1, ["Contents"]), ...pageOf(2, ["About the proposer"]), ...pageOf(3, page3), ...pageOf(4, page4), ...pageOf(5, ["Declaration"])].join("\n");
  const HEAD = ["Material facts", `${"".padEnd(44)}Yes No`];
  const basement = fact("Yes", "The premises has a basement [x] [ ]");
  const listed = fact("No", "The premises is listed [ ] [x]");

  it("reads by order across a page break when only repeated page lines stand between the header and the boxes", () => {
    expect(proveTickReading(broken(HEAD, ROWS), basement)).toEqual({ ok: true, word: "Yes" });
    expect(proveTickReading(broken(HEAD, ROWS), listed)).toEqual({ ok: true, word: "No" });
    expect(proveTickReading(broken(HEAD, ROWS), fact("No", "The premises has a flat roof [ ] [x]"))).toEqual({ ok: true, word: "No" });
  });

  it("proves nothing across a page break with a line that is not repeated between the header and the page marker", () => {
    expect(proveTickReading(broken([...HEAD, "Answer each question"], ROWS), listed)).toEqual({ ok: false, reason: "no-header" });
  });

  it("proves nothing across a page break with a line that is not repeated between the page marker and the boxes", () => {
    expect(proveTickReading(broken(HEAD, ["Material facts continued", ...ROWS]), listed)).toEqual({ ok: false, reason: "no-header" });
  });

  it("proves nothing across two page breaks", () => {
    const text = [...pageOf(1, ["Contents"]), ...pageOf(2, HEAD), ...pageOf(3, []), ...pageOf(4, ROWS), ...pageOf(5, ["Declaration"])].join("\n");
    expect(proveTickReading(text, listed)).toEqual({ ok: false, reason: "no-header" });
  });

  it("proves nothing across a page break when a box line of the previous page stands after the header", () => {
    expect(proveTickReading(broken([...HEAD, narrow("The premises has a cellar", "[ ]   [x]")], ROWS), listed)).toEqual({ ok: false, reason: "no-header" });
  });

  it("proves nothing across a page break by order when a box line has another count of boxes", () => {
    const three = [narrow("The premises has a flat roof", "[ ]   [x]   [ ]"), "", ...ROWS.slice(2)];
    expect(proveTickReading(broken(HEAD, three), listed).ok).toBe(false);
  });

  // A label that wraps over 4 lines, with the boxes on its second line. The model quotes the label as one piece.
  const WRAPPED = [
    "Page 4",
    `${"".padEnd(44)}Yes No`,
    narrow("The premises has a flat roof", "[ ]   [x]"),
    "The property or a property next to it has",
    narrow("suffered from or shows any visible", "[ ]   [x]"),
    "signs of damage by subsidence, heave or",
    "landslip",
    narrow("The premises is listed", "[x]   [ ]"),
  ].join("\n");

  it("reads a quote of one piece over 4 lines from the line that holds the boxes", () => {
    const piece = "The property or a property next to it has suffered from or shows any visible [ ] [x] signs of damage by subsidence, heave or landslip";
    expect(proveTickReading(WRAPPED, fact("No", piece))).toEqual({ ok: true, word: "No" });
    expect(proveTickReading(WRAPPED, fact("No", ["The property or a property next to it has", "suffered from or shows any visible [ ] [x]", "signs of damage by subsidence, heave or", "landslip"]))).toEqual({ ok: true, word: "No" });
  });

  it("proves nothing for a quote of one piece over two box lines", () => {
    const text = WRAPPED.replace("landslip", narrow("landslip", "[ ]   [x]"));
    expect(proveTickReading(text, fact("Yes", "signs of damage by subsidence, heave or landslip [ ] [x] The premises is listed [x] [ ]"))).toEqual({ ok: false, reason: "box-count" });
  });
});
