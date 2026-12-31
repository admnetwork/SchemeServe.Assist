import { describe, expect, it } from "vitest";
import { mergeVisionPages, type VisionRead } from "../../domain/ingest/page-vision";
import { unreadBlock, type UnreadPage } from "../../domain/ingest/pdf-layout";
import type { Submission } from "../../domain/ingest/submission";
import { specSections } from "../../domain/build/spec-sections";
import type { PageRead } from "../submission/page-vision-run";
import { specChecklist } from "../../domain/build/spec-checklist";
import { givenTexts } from "../../domain/build/spec-alone";
import { joinPages, NO_PAGE_TEXT, pagesToRead, submissionOf, withDividers, type PagesToRead } from "./spec-pages";

// The pages of a PDF specification that only a picture shows (slice 11 Task 35, Part D). Synthetic values only.

const noText = (page: number): UnreadPage => ({ page, reason: "no-text", detail: "The page has no text layer." });
const file = new File([new Uint8Array([1])], "kennel.pdf");
const start: PagesToRead = { file, text: ["Page 1\n1. Kennel\nAsk the name of the kennel.", unreadBlock(noText(2)), "Page 3\nAsk the size.", unreadBlock(noText(4))].join("\n\n"), unread: [noText(2), noText(4)], pictures: [] };

// The result of the reader of slice 5 for the pages with lines. Each other page stays not read.
function reply(pages: PagesToRead, lines: Record<number, string[]>) {
  const reads: VisionRead[] = pages.unread.flatMap((unread) => (lines[unread.page] ? [{ unread, lines: lines[unread.page]!, checked: false }] : []));
  const merged = mergeVisionPages(pages.text, reads, 200_000);
  const submission: Submission = { ...submissionOf(pages), text: merged.text, unreadPages: pages.unread.filter(({ page }) => !lines[page]), visionPages: merged.pages };
  const progress = pages.unread.map(({ page, detail }): PageRead => (lines[page] ? { page, detail, status: "unchecked", failure: null, unchecked: "no-text" } : { page, detail, status: "not-read", failure: "failed" }));
  return { submission, reads: progress };
}
const pictureTexts = ({ text, pictures }: PagesToRead) => pictures.map((picture) => text.slice(picture.start, picture.end));

describe("pagesToRead", () => {
  it("is absent for a specification with each page read, and for another refusal", () => {
    expect(pagesToRead(file, { ok: true, kind: "pdf", text: "Page 1\nA", sections: [], startOnly: false, unread: [] })).toBeUndefined();
    expect(pagesToRead(file, { ok: false, reason: "failed" })).toBeUndefined();
  });

  it("has each page of a PDF of pictures only", () => {
    expect(pagesToRead(file, { ok: false, reason: "not-convertible", unread: [noText(1), noText(2)] })).toMatchObject({ text: `${unreadBlock(noText(1))}\n\n${unreadBlock(noText(2))}`, unread: [noText(1), noText(2)] });
  });
});

describe("joinPages", () => {
  it("puts the text of a picture at its page, with the same page line as each other page", () => {
    const { pages } = joinPages(start, reply(start, { 2: ["2. Dogs", "Ask the number of dogs."], 4: ["Ask the vet."] }));
    expect(pages.text).toBe("Page 1\n1. Kennel\nAsk the name of the kennel.\n\nPage 2\n2. Dogs\nAsk the number of dogs.\n\nPage 3\nAsk the size.\n\nPage 4\nAsk the vet.");
    expect(pages.unread).toEqual([]);
    expect(pictureTexts(pages)).toEqual(["Page 2\n2. Dogs\nAsk the number of dogs.", "Page 4\nAsk the vet."]);
    // A heading of a picture starts a section, as each other heading.
    expect(specSections(pages.text).map(({ title }) => title)).toEqual(["1. Kennel", "2. Dogs"]);
  });

  it("keeps the place of each picture when the person reads the other pages again", () => {
    const { pages: first } = joinPages(start, reply(start, { 4: ["Ask the vet."] }));
    expect(first.unread).toEqual([noText(2)]);
    expect(first.text).toContain(unreadBlock(noText(2)));
    const { pages } = joinPages(first, reply(first, { 2: ["Ask the number of dogs, and give each dog a line."] }));
    expect(pages.pictures.map(({ page }) => page)).toEqual([2, 4]);
    expect(pictureTexts(pages)).toEqual(["Page 2\nAsk the number of dogs, and give each dog a line.", "Page 4\nAsk the vet."]);
  });

  it("does not count a page as read when the model gave no text for it", () => {
    const { pages, reads } = joinPages(start, reply(start, { 2: ["", " - "], 4: ["Ask the vet."] }));
    expect(pages.unread).toEqual([noText(2)]);
    expect(pages.text).toContain(unreadBlock(noText(2)));
    expect(pictureTexts(pages)).toEqual(["Page 4\nAsk the vet."]);
    expect(reads[0]).toMatchObject({ page: 2, status: "not-read", failure: NO_PAGE_TEXT });
    expect(joinPages(pages, reply(pages, { 2: ["Dogs"] })).pages.text).toContain("Page 2\nDogs\n\nPage 3");
  });
});

// The lines that the page reader gave for a scan of a made-up table (2026-12-27). It writes no line under the header.
describe("a table of a picture", () => {
  const LINES = [
    "Kennel scheme specification",
    "1. The business",
    "| Question                                  | Answer type                         | Required | Condition                     | Notes              |",
    "| Name of the business                     | Text                                | Yes      |                               |                    |",
    "| Number of dogs                           | Number                              | Yes      |                               | More than 50 refers|",
    "| Are any dogs over 10 years old?          | Yes/No                              | Yes      |                               |                    |",
    "| Age of the oldest dog                    | Number                              | No       | Only if Yes to the question above|                    |",
    "| Type of kennel                           | Drop down: Indoor, Outdoor, Mixed   | Yes      |                               | Outdoor loads 10%  |",
    "| Vet cover required?                      | Yes/No                              | No       |                               |                    |",
    "2. Claims",
    "We ask whether the business has had any claim in the last 5 years. If so, we need the date and the amount paid."
  ];

  it("is a list of questions with its types, settings, and condition", () => {
    const { pages } = joinPages(start, reply(start, { 2: LINES }));
    const checklist = specChecklist(specSections(pages.text));
    const items = checklist.sections.flatMap((section) => section.items);
    expect(items.map(({ text, type, required, condition }) => [text, type, required, condition])).toEqual([
      ["Name of the business", "Text", "required", null],
      ["Number of dogs", "Number", "required", null],
      ["Are any dogs over 10 years old?", "Yes/No", "required", null],
      ["Age of the oldest dog", "Number", "optional", "Only if Yes to the question above"],
      ["Type of kennel", "Drop down: Indoor, Outdoor, Mixed", "required", null],
      ["Vet cover required?", "Yes/No", "optional", null],
    ]);
    expect(items[4]!.options).toEqual(["Indoor", "Outdoor", "Mixed"]);
    expect(givenTexts(checklist).size).toBeGreaterThanOrEqual(6);
    expect(pictureTexts(pages)[0]).toContain("We ask whether the business has had any claim");
  });

  it("gets a line under its first row only, and no other line changes", () => {
    expect(withDividers(["| A | B |", "| 1 | |", "| 2 | x |"])).toEqual(["| A | B |", "| --- | --- |", "| 1 | |", "| 2 | x |"]);
    for (const same of [["| A | B |", "| --- | --- |", "| 1 | 2 |"], ["| A | B |"], ["| A | B |", "| 1 |"], ["| A |", "| 1 |"], ["Yes | No", "Yes | No"], ["Ask the name.", "Ask the size."]]) expect(withDividers(same)).toEqual(same);
  });
});
