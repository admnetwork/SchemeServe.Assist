// @vitest-environment jsdom
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { documentBlocks, documentFileName, documentDocx, documentMarkdown, proveInSteps, provePresentation, submissionText, SYNTHETIC_MARK, TYPED_MARK, type Presentation } from "./document";
import type { SubmissionItem } from "./submission-items";

// The file of a made-up presentation (slice 13 Task 38). All names and values are made up.

const item = (id: string, label: string, value: string): SubmissionItem => ({ id, label, kind: "text", unit: "plain", values: [value], options: [], row: null, target: { destination: { kind: "question", name: id }, value } });
const ROOF = item("a1", "Roof", "Slate");
const WALLS = item("a2", "Walls | outside", "Brick <solid>");
const CREATED = new Date(2026, 11, 24, 15, 30);
const make = (over: Partial<Presentation> = {}): Presentation => ({
  schemeId: 40001,
  setNumber: 2,
  style: "tidy",
  created: CREATED,
  sections: [
    { title: "The building", items: [ROOF], blocks: [{ kind: "text", title: null, statements: [{ text: "Roof: slate.", ids: ["a1"] }] }] },
    { title: "Construction", items: [WALLS], blocks: [{ kind: "table", title: "Walls", head: ["Item", "Detail"], rows: [[{ text: "Walls | outside", ids: [] }, { text: "Brick <solid>", ids: ["a2"] }]] }] },
  ],
  typed: [],
  withheld: 0,
  ...over,
});
const textOf = (file: Uint8Array, part: string) => new DOMParser().parseFromString(strFromU8(unzipSync(file)[part]!), "application/xml").documentElement.textContent ?? "";

describe("the document", () => {
  it("has the mark in each section, and on each page of the DOCX", () => {
    expect(SYNTHETIC_MARK).toMatch(/^Synthetic/);
    const markdown = documentMarkdown(make());
    for (const part of markdown.split(/^## /m)) expect(part).toContain(SYNTHETIC_MARK);
    const file = documentDocx(make());
    expect(textOf(file, "word/header1.xml")).toBe(SYNTHETIC_MARK);
    expect(textOf(file, "word/document.xml").split(SYNTHETIC_MARK)).toHaveLength(4);
  });

  it("has the date of its creation in the text and in the properties of the DOCX", () => {
    expect(documentMarkdown(make())).toContain("Created: 24 December 2026");
    const file = documentDocx(make());
    expect(textOf(file, "word/document.xml")).toContain("Created: 24 December 2026");
    expect(strFromU8(unzipSync(file)["docProps/core.xml"]!)).toContain(`${CREATED.toISOString().slice(0, -5)}Z</dcterms:created>`);
  });

  it("gives the same text in the Markdown and the DOCX, and no Markdown syntax from a value", () => {
    const docx = textOf(documentDocx(make()), "word/document.xml");
    const markdown = documentMarkdown(make());
    for (const text of ["Roof: slate.", "Walls | outside", "Brick <solid>"]) expect(docx).toContain(text);
    expect(markdown).toContain("| Walls \\| outside | Brick \\<solid\\> |");
    const tricky = documentMarkdown(make({ sections: [{ title: "T", items: [ROOF], blocks: [{ kind: "text", title: null, statements: [{ text: "- slate roof", ids: ["a1"] }] }] }] }));
    expect(tricky).toContain("\\- slate roof");
  });

  it("gives the ingestion the text with the mark, no escape signs, and no answer that the person typed", () => {
    const text = submissionText(make({ typed: [item("a3", "Broker note", "Made-up note")] }));
    expect(text).toContain(SYNTHETIC_MARK);
    expect(text).toContain("| Walls | outside | Brick <solid> |");
    expect(text).not.toMatch(/Broker note|Made-up note|\\/);
    expect(text).not.toContain(TYPED_MARK);
  });

  it("has the word synthetic and the date in the file name", () => {
    expect(documentFileName(make(), "docx")).toBe("synthetic-submission-40001-set-2-2026-12-24.docx");
    expect(documentFileName(make(), "md")).toBe("synthetic-submission-40001-set-2-2026-12-24.md");
  });

  it("says in the text and the file name that it failed the proof, and names each answer", () => {
    const failed = make({ sections: [make().sections[0]!, { title: "Construction", items: [WALLS], blocks: null }] });
    expect(documentFileName(failed, "md")).toBe("synthetic-submission-40001-set-2-2026-12-24-failed-check.md");
    const markdown = documentMarkdown(failed);
    expect(markdown).toContain("This document failed the check of Assist.");
    expect(markdown).toContain("Walls \\| outside");
    expect(textOf(documentDocx(failed), "word/document.xml")).toContain("This document failed the check of Assist.");
    expect(documentMarkdown(make())).not.toContain("failed the check");
  });

  it("writes an answer that the person typed with code, and proves it too", () => {
    const typed = make({ typed: [item("a3", "Broker note", "Made-up note")] });
    expect(documentMarkdown(typed)).toContain("Broker note: Made-up note");
    expect(documentMarkdown(typed)).not.toContain("failed the check");
    // A typed answer can be a real one, so no mark above it says that it is not.
    const [top, own] = [documentMarkdown(typed).split(/^## /m)[0]!, documentMarkdown(typed).split("## Answers that a person typed")[1]!];
    for (const part of [top, own]) {
      expect(part).toContain("Synthetic");
      expect(part).toContain("can be real");
      expect(part).not.toContain("Not a real");
    }
    expect(textOf(documentDocx(typed), "word/header1.xml")).toContain("can be real");
  });

  it("says how many answers it leaves out", () => {
    expect(documentMarkdown(make({ withheld: 2 }))).toContain("Assist left out 2 answers");
  });

  it("splits a table that is too wide for a page", () => {
    const items = Array.from({ length: 24 }, (_, index) => item(`a${index + 1}`, `Colour ${"abcdefghijklmnopqrstuvwx"[index]}`, `Shade ${"abcdefghijklmnopqrstuvwx"[index]}`));
    const wide = make({ sections: [{ title: "Wide", items, blocks: [{ kind: "table", title: null, head: items.map(({ label }) => label), rows: [items.map(({ id, values }) => ({ text: values[0]!, ids: [id] }))] }] }] });
    const docx = textOf(documentDocx(wide), "word/document.xml");
    for (const { values } of items) expect(docx).toContain(values[0]);
    expect(documentBlocks(wide).filter(({ kind }) => kind === "table").length).toBeGreaterThan(1);
  });
});

it("proves a finished document one time, and gives the page its control back between the sections", async () => {
  const document = make();
  let pauses = 0;
  const proofs = await proveInSteps(document, async () => void (pauses += 1));
  expect(pauses).toBeGreaterThanOrEqual(document.sections.length - 1);
  expect(provePresentation(document)).toBe(proofs);
  expect(proofs).toEqual(provePresentation(make()));
});

it("holds an answer as against when the text of another section says another value for it", () => {
  const turnover: SubmissionItem = { ...item("a1", "Turnover", "500"), kind: "number", unit: "money" };
  const walls = item("a2", "Walls", "Brick");
  const text = "Walls: Brick. Turnover £900,000.";
  const document = make({
    sections: [
      { title: "Money", items: [turnover], blocks: [{ kind: "text", title: null, statements: [{ text: "Turnover: £500.", ids: ["a1"] }] }] },
      { title: "Construction", items: [walls], blocks: [{ kind: "text", title: null, statements: [{ text, ids: ["a2"] }] }] },
    ],
  });
  expect(provePresentation(document)).toEqual([
    { extras: [], answers: [{ id: "a1", state: "against" }] },
    { extras: [{ text, id: "a1" }], answers: [{ id: "a2", state: "held" }] },
  ]);
});
