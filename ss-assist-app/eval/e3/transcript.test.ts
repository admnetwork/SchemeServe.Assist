import { describe, expect, it } from "vitest";
import { e3ProposalPdf, E3_PROPOSAL } from "../../test/pdf-fixture";
import { readPdf, type PdfJsLib } from "../../src/jobs/submission/pdf-text";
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
    const raw = submission.split("\n");
    const lines = raw.map((line) => line.replace(/\s+/g, " ").trim());
    expect(lines).toContain("Statement Yes No");
    for (const [question, answer] of E3_PROPOSAL.columns) expect(lines).toContain(`${question} ${answer === "Yes" ? "[x] [ ]" : "[ ] [x]"}`);
    for (const [question, answer] of E3_PROPOSAL.inline) expect(lines).toContain(`${question} ${answer === "Yes" ? "[x] Yes [ ] No" : "[ ] Yes [x] No"}`);
  });

  it("keeps each box of the table in the column of its header", () => {
    const raw = submission.split("\n");
    const header = raw.find((line) => line.trimStart().startsWith("Statement")) ?? "";
    const centre = (line: string, token: string, from = 0) => line.indexOf(token, from) + token.length / 2;
    for (const [question, answer] of E3_PROPOSAL.columns) {
      const row = raw.find((line) => line.trimStart().startsWith(question)) ?? "";
      const ticked = centre(row, "[x]", question.length);
      const yes = centre(header, "Yes");
      const no = centre(header, "No");
      expect(Math.abs(ticked - (answer === "Yes" ? yes : no)), question).toBeLessThan(Math.abs(ticked - (answer === "Yes" ? no : yes)));
    }
  });
});
