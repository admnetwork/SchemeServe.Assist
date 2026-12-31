import { describe, expect, it } from "vitest";
import { FakeMarkdown, markdownReply } from "../../../test/convert-fixtures";
import { specDocx, specDocxData, specMarkdown, specPdf, SPEC_TITLES } from "../../../test/spec-fixture";
import { CONVERT_MAX_BYTES, CONVERT_MIME, SUBMISSION_MAX_CHARACTERS } from "../../domain/ingest/submission";
import worker, { type Env } from "../../worker/index";
import type { PdfJsLib } from "../submission/pdf-text";
import { readSpecification, specKind } from "./spec-read";

// Slice 11 Task 19: the browser turns a specification into text and sections. Plain text is read as is. A DOCX goes to
// the slice 5 convert route. A PDF goes to the slice 5 pdf.js reader. The tests run the legacy build of pdf.js in
// Node and pass the DOCX through the Worker with the fake convert binding. Synthetic files only.

const legacy = () => import("pdfjs-dist/legacy/build/pdf.mjs") as Promise<PdfJsLib>;

type Sent = { url: string; init: RequestInit };

// A send that passes each request to the Worker in local dev mode, with the fake binding, and records it.
function throughWorker(ai: FakeMarkdown, sent: Sent[]) {
  const env = { ASSETS: { fetch: async () => new Response("", { status: 404 }) }, DEPLOYMENT_ENV: "dev", AI: ai } as unknown as Env;
  return async (url: string, init: RequestInit): Promise<Response> => {
    sent.push({ url, init });
    const headers = new Headers(init.headers);
    headers.set("origin", "http://localhost:5174");
    return worker.fetch(new Request(new URL(url, "http://localhost:5173"), { ...init, headers }), env);
  };
}

const noSend = async (): Promise<Response> => {
  throw new Error("The read must make no request.");
};

describe("specKind", () => {
  it("knows text, Markdown, PDF, and DOCX files by extension", () => {
    expect(specKind("spec.txt")).toBe("text");
    expect(specKind("spec.MD")).toBe("text");
    expect(specKind("spec.pdf")).toBe("pdf");
    expect(specKind("spec.docx")).toBe("docx");
    expect(specKind("spec.xlsx")).toBeNull();
  });
});

describe("readSpecification", () => {
  it("reads a text file as is, with no request", async () => {
    const text = specMarkdown();
    const result = await readSpecification(noSend, new File([text], "spec.txt"), legacy);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.kind).toBe("text");
    expect(result.text).toBe(text);
    expect(result.sections.map((section) => section.title)).toEqual(SPEC_TITLES);
    expect(result.sections.map((section) => section.text).join("")).toBe(text);
    expect(result.startOnly).toBe(false);
  });

  it("notes a long text with no heading", async () => {
    const text = "A plain line with no heading.\n".repeat(200);
    const result = await readSpecification(noSend, new File([text], "spec.txt"), legacy);
    expect(result).toMatchObject({ ok: true, startOnly: true, sections: [{ title: "Start", text }] });
  });

  it("reads a PDF with pdf.js in the browser, with no request", async () => {
    const result = await readSpecification(noSend, new File([specPdf()], "spec.pdf"), legacy);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.kind).toBe("pdf");
    expect(result.unread).toEqual([]);
    expect(result.sections.map((section) => section.title)).toEqual(SPEC_TITLES);
    expect(result.sections.map((section) => section.text).join("")).toBe(result.text);
    // The list under 2.2 stays in its section. Section 3 starts on page 2.
    expect(result.sections[4]!.text).toContain("1. Address of the premises");
    expect(result.sections[4]!.text).toContain("Page 2");
  });

  it("sends a DOCX to the convert route and splits the text that comes back", async () => {
    for (const form of ["atx", "bold", "plain"] as const) {
      const ai = new FakeMarkdown([{ reply: markdownReply(specDocxData(form), "submission.docx", CONVERT_MIME.docx) }]);
      const sent: Sent[] = [];
      const bytes = specDocx();
      const result = await readSpecification(throughWorker(ai, sent), new File([bytes], "spec.docx"), legacy);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.kind).toBe("docx");
      expect(result.text).toBe(specDocxData(form));
      expect(result.sections.map((section) => section.title)).toEqual(SPEC_TITLES);
      expect(sent.map((request) => request.url)).toEqual(["/apps/assist/api/convert"]);
      expect(ai.calls.map((call) => call.bytes)).toEqual([bytes]);
    }
  });

  it("gives the same section titles for a DOCX and a PDF of the same specification", async () => {
    const pdf = await readSpecification(noSend, new File([specPdf()], "spec.pdf"), legacy);
    const ai = new FakeMarkdown([{ reply: markdownReply(specDocxData("atx"), "submission.docx", CONVERT_MIME.docx) }]);
    const docx = await readSpecification(throughWorker(ai, []), new File([specDocx()], "spec.docx"), legacy);
    expect(pdf.ok && docx.ok).toBe(true);
    if (!pdf.ok || !docx.ok) return;
    expect(docx.sections.map((section) => section.title)).toEqual(pdf.sections.map((section) => section.title));
  });

  it("refuses a file of another kind, an empty text, and a text over the limits", async () => {
    expect(await readSpecification(noSend, new File(["x"], "spec.xlsx"), legacy)).toEqual({ ok: false, reason: "kind" });
    expect(await readSpecification(noSend, new File([" \n "], "spec.txt"), legacy)).toEqual({ ok: false, reason: "empty" });
    expect(await readSpecification(noSend, new File(["a".repeat(SUBMISSION_MAX_CHARACTERS + 1)], "spec.txt"), legacy)).toEqual({ ok: false, reason: "too-long" });
    expect(await readSpecification(noSend, new File([new Uint8Array(CONVERT_MAX_BYTES + 1)], "spec.txt"), legacy)).toEqual({ ok: false, reason: "too-large" });
  });

  it("passes on a refusal of the convert route", async () => {
    const ai = new FakeMarkdown([{ error: new Error("synthetic failure") }]);
    const result = await readSpecification(throughWorker(ai, []), new File([specDocx()], "spec.docx"), legacy);
    expect(result).toEqual({ ok: false, reason: "failed" });
  });
});
