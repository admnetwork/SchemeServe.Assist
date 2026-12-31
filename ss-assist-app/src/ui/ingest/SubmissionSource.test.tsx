// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { viewFile, viewWords } from "../../../test/file-viewer";
import { SUBMISSION_SOURCE_TEXT, SubmissionSource } from "./SubmissionSource";

// The files of a submission in the viewer (slice 19 Task 26). All texts are made up.

vi.mock("../../jobs/pdf-pages", () => ({ openPdfPages: vi.fn(async () => null) }));
afterEach(cleanup);

const original = (name: string, type: string) => Object.assign(new Blob(["%PDF-1.7 made up"], { type }), { name });

describe("the files of a submission", () => {
  it.each([
    ["Pasted text", "text", "Pasted text.md"],
    ["notes.txt", "text", "notes.txt"],
    ["notes.md", "markdown", "notes.md"],
  ] as const)("shows the text of %s", async (name, kind, shown) => {
    render(<SubmissionSource text="Made up words" marks={[]} file={{ name, kind }} />);
    expect(await viewFile(`View ${name}`)).toEqual({ name: shown, text: "Made up words" });
  });

  it("shows a quote request as JSON", async () => {
    render(<SubmissionSource text={'{"answers":[{"questionName":"Synth","value":"Made up"}]}'} marks={[]} file={{ name: "quote.json", kind: "quote-request" }} />);
    const { name, words } = await viewWords("View quote.json");
    expect(name).toBe("quote.json");
    expect(words).toContain("answers");
    expect(words).toContain("Made up");
  });

  it.each([
    ["synth.pdf", "pdf", "application/pdf"],
    ["synth.docx", "docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ] as const)("shows the original of %s, and its text apart", async (name, kind, type) => {
    render(<SubmissionSource text="Made up words" marks={[]} file={{ name, kind, original: original(name, type) }} />);
    expect((await viewWords(`View ${name}`)).name).toBe(name);
    expect(await viewFile(SUBMISSION_SOURCE_TEXT.viewText)).toEqual({ name: "synth.md", text: "Made up words" });
  });
});
