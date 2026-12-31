import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { quoteFinder } from "../../src/domain/ingest/facts";
import { specChecklist } from "../../src/domain/build/spec-checklist";
import { specSections } from "../../src/domain/build/spec-sections";
import { readPdf, type PdfJsLib } from "../../src/jobs/submission/pdf-text";
import { ANSWER_KEY } from "./answer-key";
import { prosePdf } from "./plain-pdf";
import { PLAIN_ACCEPTED, PLAIN_QUOTES, PLAIN_WORDS } from "./plain-trace";
import plainPdfText from "./specification-plain-pdf.txt?raw";
import plain from "./specification-plain.txt?raw";
import tables from "./specification.txt?raw";

// The specification in plain language (slice 11 Task 35, Part C): the text, its PDF, and the link to the answer key.

const legacy = () => import("pdfjs-dist/legacy/build/pdf.mjs") as Promise<PdfJsLib>;
const REFS = ANSWER_KEY.map(({ ref }) => ref);
const quoteOf = (ref: string) => [PLAIN_QUOTES[ref]!].flat().join(" ");
const TEXTS = [["the text", plain], ["the transcript of the PDF", plainPdfText]] as const;

describe("the specification in plain language", () => {
  it.each(TEXTS)("has an exact quote for each of the 63 requirements in %s", (_name, text) => {
    expect(Object.keys(PLAIN_QUOTES)).toEqual(REFS);
    expect(REFS).toHaveLength(63);
    const find = quoteFinder(text);
    expect(REFS.filter((ref) => find(PLAIN_QUOTES[ref]!) === null)).toEqual([]);
  });

  it("gives each quote once, and the same quote for the two covers of one sentence only", () => {
    const counts = REFS.map((ref) => plain.split(quoteOf(ref)).length - 1);
    expect(REFS.filter((_, index) => counts[index] !== 1)).toEqual([]);
    const seen = REFS.filter((ref) => REFS.some((other) => other !== ref && quoteOf(other) === quoteOf(ref)));
    expect(seen).toEqual(["C1", "C2"]);
  });

  it("holds the answer choices of each list in its quote", () => {
    const fold = (text: string) => text.toLowerCase();
    const missing = ANSWER_KEY.flatMap(({ ref, options }) => (options ?? []).flatMap((spellings) => (spellings.some((one) => fold(quoteOf(ref)).includes(fold(one))) ? [] : [`${ref}: ${spellings[0]}`])));
    expect(missing).toEqual([]);
  });

  it.each(TEXTS)("has no table, no numbered heading, no mark of a heading, and no reference code in %s", (_name, text) => {
    const lines = text.split("\n");
    expect(lines.filter((line) => /[|\t]/.test(line) || /\S {2,}\S/.test(line))).toEqual([]);
    expect(lines.filter((line) => /^\s*(#|\*\*|__|[-*•]\s|\(?(?:[a-z]|\d{1,3}|[ivx]+)[.)]\s|\d+(\.\d+)+\s)/i.test(line))).toEqual([]);
    expect(text.match(/\b(?:Q|P|C|CL|D|R|DCL|T)\d+\b|\b000\d\b|\b00\d\d\b/g)).toBeNull();
    expect(specSections(text).map(({ title }) => title)).toEqual(["Start"]);
    expect(specChecklist(specSections(text)).sections.flatMap(({ items }) => items)).toEqual([]);
  });

  it("has no line that is a heading: each paragraph is running text of some sentences", () => {
    const paragraphs = plain.trim().split(/\n\s*\n/);
    expect(paragraphs.filter((one) => one.includes("\n") || one.length < 200 || !/[.?"]$/.test(one))).toEqual([]);
  });

  it("does not put the questions in the order of the key", () => {
    const at = REFS.map((ref) => plain.indexOf(quoteOf(ref)));
    expect(at.filter((place, index) => index > 0 && place < at[index - 1]!).length).toBeGreaterThan(3);
  });

  it("has each amount and each percentage of the first specification", () => {
    const amounts = (text: string) => new Set(text.match(/(?:GBP |£)\d[\d,.]*\d|\d+(?:\.\d+)?%/g)!.map((one) => one.replace("GBP ", "£")));
    const own = amounts(plain);
    // GBP 0 is "costs nothing" in the plain text.
    expect([...amounts(tables)].filter((one) => !own.has(one))).toEqual([]);
    expect([...own].filter((one) => !amounts(tables).has(one))).toEqual([]);
  });

  it("is a PDF that the reader of the product reads, and the committed files are current", async () => {
    const bytes = prosePdf(plain);
    const file = readFileSync(fileURLToPath(new URL("./specification-plain.pdf", import.meta.url)));
    expect(Buffer.compare(file, Buffer.from(bytes))).toBe(0);
    const read = await readPdf(new Blob([bytes]), legacy);
    if (!read.ok) throw new Error(read.reason);
    expect(read.unread).toEqual([]);
    expect(read.pages).toBeGreaterThan(1);
    expect(`${read.text}\n`).toBe(plainPdfText);
    // No word is lost between the text and the PDF.
    const words = (text: string) => text.replace(/^Page \d+$/gm, "").split(/\s+/).filter(Boolean).join(" ");
    expect(words(read.text)).toBe(words(plain));
  });

  it("names only requirements of the key in the lists of words", () => {
    expect(Object.keys(PLAIN_WORDS)).toEqual(REFS);
    expect(Object.keys(PLAIN_ACCEPTED).filter((ref) => !REFS.includes(ref))).toEqual([]);
  });
});
