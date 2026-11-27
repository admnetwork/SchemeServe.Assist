import { describe, expect, it } from "vitest";
import { e3ProposalPdf, E3_PROPOSAL } from "../../test/pdf-fixture";
import { readPdf, type PdfJsLib } from "../../src/ui/ingest/pdf-text";
import submission from "./submissions/s7-pdf-transcript-proposal.md?raw";

// The E3 case s7 (T18b, Nic 2026-11-27): its submission is the transcript of the synthetic PDF page of
// e3ProposalPdf, as the browser reads it with pdf.js. The test runs the legacy build of pdf.js in Node.

const legacy = () => import("pdfjs-dist/legacy/build/pdf.mjs") as Promise<PdfJsLib>;

describe("the E3 PDF transcript case", () => {
  it("is the transcript of the synthetic proposal page", async () => {
    const result = await readPdf(new Blob([e3ProposalPdf()]), legacy);
    if (!result.ok) throw new Error(result.reason);
    expect(result.unread).toEqual([]);
    expect(result.text).toBe(submission.trimEnd());
  });

  it("has a Yes and No column table and inline Yes and No rows", () => {
    const lines = submission.split("\n");
    expect(lines).toContain("Statement | Yes | No");
    for (const [question, answer] of E3_PROPOSAL.columns) expect(lines).toContain(`${question} | ${answer === "Yes" ? "[x] | [ ]" : "[ ] | [x]"}`);
    for (const [question, answer] of E3_PROPOSAL.inline) expect(lines).toContain(`${question} | ${answer === "Yes" ? "[x] Yes [ ] No" : "[ ] Yes [x] No"}`);
  });
});
