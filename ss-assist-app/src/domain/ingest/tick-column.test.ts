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

  it("proves nothing with no header, two marks, or a box between two words", () => {
    expect(proveTickReading(["Page 1", "Listed building   [ ]   [x]"].join("\n"), fact("No", "Listed building [ ] [x]")).ok).toBe(false);
    expect(proveTickReading(["Page 1", "Statement        Yes   No", "Listed building  [x]   [x]"].join("\n"), fact("No", "Listed building [x] [x]")).ok).toBe(false);
    expect(proveTickReading(["Page 1", "Statement        Yes      No", "Listed building      [x]     [ ]"].join("\n"), fact("No", "Listed building [x] [ ]")).ok).toBe(false);
  });

  it("proves nothing past the line limit or across a box line of another header", () => {
    const far = ["Page 1", "Statement   Yes   No", ...Array.from({ length: 20 }, (_, index) => `Note line ${index + 1}`), "Listed      [ ]   [x]"].join("\n");
    expect(proveTickReading(far, fact("No", "Listed [ ] [x]")).ok).toBe(false);
    const shifted = ["Page 1", "Statement   Yes   No", "Other row [x]                  [ ]", "Listed      [ ]   [x]"].join("\n");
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
});
