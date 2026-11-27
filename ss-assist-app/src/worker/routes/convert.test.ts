import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeMarkdown, markdownError, markdownReply, syntheticDocx, syntheticPdf, SYNTHETIC_LINE } from "../../../test/convert-fixtures";
import { CONVERT_MAX_BYTES, CONVERT_MIME, SUBMISSION_MAX_CHARACTERS } from "../../domain/ingest/submission";
import worker, { type Env } from "../index";
import { CONVERT_TEXT, convert } from "./convert";

// Slice 5 Task 18: POST /apps/assist/api/convert takes a PDF or a DOCX, calls env.AI.toMarkdown() under a fixed file
// name, and returns the text. Synthetic files only. The fake binding stands in for Workers AI.

const URL_CONVERT = "http://localhost:5173/apps/assist/api/convert";

function post(body: BodyInit | null, type: string | null, headers: Record<string, string> = {}): Request {
  const all = new Headers(headers);
  if (type !== null) all.set("content-type", type);
  return new Request(URL_CONVERT, { method: "POST", body, headers: all });
}

function bytesOf(size: number): Uint8Array<ArrayBuffer> {
  return new Uint8Array(size).fill(0x20);
}

// A stream of the given size with no Content-Length, in chunks of 1 MiB.
function streamOf(size: number): ReadableStream<Uint8Array<ArrayBuffer>> {
  let left = size;
  return new ReadableStream({
    pull(controller) {
      if (left <= 0) return controller.close();
      const chunk = Math.min(left, 1024 * 1024);
      left -= chunk;
      controller.enqueue(bytesOf(chunk));
    },
  });
}

let logs: ReturnType<typeof vi.spyOn>[] = [];

beforeEach(() => {
  logs = (["log", "info", "warn", "error", "debug"] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined));
});

afterEach(() => {
  for (const spy of logs) expect(spy).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

describe("convert route", () => {
  it("converts a PDF under the fixed name submission.pdf and returns only the text", async () => {
    const ai = new FakeMarkdown([{ reply: markdownReply(SYNTHETIC_LINE) }]);
    const pdf = syntheticPdf();
    const result = await convert(post(pdf, CONVERT_MIME.pdf), { AI: ai });
    expect(result).toEqual({ status: 200, body: { text: SYNTHETIC_LINE } });
    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0]!.name).toBe("submission.pdf");
    expect(ai.calls[0]!.type).toBe("application/pdf");
    expect(ai.calls[0]!.bytes).toEqual(pdf);
    // No PDF metadata, so that each line of the text comes from the file content.
    expect(ai.calls[0]!.options).toEqual({ conversionOptions: { pdf: { metadata: false } } });
  });

  it("converts a DOCX under the fixed name submission.docx", async () => {
    const ai = new FakeMarkdown([{ reply: markdownReply(SYNTHETIC_LINE, "submission.docx", CONVERT_MIME.docx) }]);
    const docx = syntheticDocx();
    const result = await convert(post(docx, CONVERT_MIME.docx), { AI: ai });
    expect(result).toEqual({ status: 200, body: { text: SYNTHETIC_LINE } });
    expect(ai.calls[0]!.name).toBe("submission.docx");
    expect(ai.calls[0]!.type).toBe(CONVERT_MIME.docx);
    expect(ai.calls[0]!.bytes).toEqual(docx);
  });

  it("takes a content type with parameters and in another case", async () => {
    const ai = new FakeMarkdown([{ reply: markdownReply(SYNTHETIC_LINE) }]);
    const result = await convert(post(syntheticPdf(), "Application/PDF; charset=binary"), { AI: ai });
    expect(result.status).toBe(200);
    expect(ai.calls[0]!.name).toBe("submission.pdf");
  });

  it("gives 415 for another type, and for no type, with no call", async () => {
    for (const type of ["text/plain", "image/png", "application/vnd.ms-excel", "multipart/form-data; boundary=x", null]) {
      const ai = new FakeMarkdown([]);
      const result = await convert(post(syntheticPdf(), type), { AI: ai });
      expect(result).toEqual({ status: 415, body: { error: "unsupported_type", message: CONVERT_TEXT.unsupported } });
      expect(ai.calls).toHaveLength(0);
    }
  });

  it("gives 422 when the conversion reports an error", async () => {
    const ai = new FakeMarkdown([{ reply: markdownError("submission.pdf", "Platform detail that must not reach the browser") }]);
    const result = await convert(post(syntheticPdf(), CONVERT_MIME.pdf), { AI: ai });
    expect(result).toEqual({ status: 422, body: { error: "not_convertible", message: CONVERT_TEXT.notConvertible } });
  });

  it("gives 422 for a file of scanned images, which converts to no text", async () => {
    for (const data of ["", "  \n\n ", "![](image)\n", "<!-- image -->", "### Page 1\n\n![scan](page-1.png)\n\n### Page 2\n"]) {
      const ai = new FakeMarkdown([{ reply: markdownReply(data) }]);
      const result = await convert(post(syntheticPdf(), CONVERT_MIME.pdf), { AI: ai });
      expect(result).toEqual({ status: 422, body: { error: "not_convertible", message: CONVERT_TEXT.notConvertible } });
    }
  });

  it("gives 422 for a reply that is not a conversion response", async () => {
    for (const reply of [null, "text", [], { format: "markdown" }, { format: "markdown", data: 7 }, [markdownReply(SYNTHETIC_LINE)]]) {
      const ai = new FakeMarkdown([{ reply }]);
      const result = await convert(post(syntheticPdf(), CONVERT_MIME.pdf), { AI: ai });
      expect(result.status).toBe(422);
    }
  });

  it("gives 422 with fixed text, and never cuts the text, when the text is over the submission limit", async () => {
    const ai = new FakeMarkdown([{ reply: markdownReply("a".repeat(SUBMISSION_MAX_CHARACTERS + 1)) }]);
    const result = await convert(post(syntheticPdf(), CONVERT_MIME.pdf), { AI: ai });
    expect(result).toEqual({ status: 422, body: { error: "too_long", message: CONVERT_TEXT.tooLong } });
    const atLimit = new FakeMarkdown([{ reply: markdownReply("a".repeat(SUBMISSION_MAX_CHARACTERS)) }]);
    const ok = await convert(post(syntheticPdf(), CONVERT_MIME.pdf), { AI: atLimit });
    expect(ok.status).toBe(200);
    expect((ok.body as { text: string }).text).toHaveLength(SUBMISSION_MAX_CHARACTERS);
  });

  it("gives 413 for a Content-Length over the limit, with no read and no call", async () => {
    const ai = new FakeMarkdown([]);
    // The header alone decides. The small body proves that the route does not read it.
    const request = post(syntheticPdf(), CONVERT_MIME.pdf, { "content-length": String(CONVERT_MAX_BYTES + 1) });
    const result = await convert(request, { AI: ai });
    expect(result).toEqual({ status: 413, body: { error: "too_large", message: CONVERT_TEXT.tooLarge } });
    expect(ai.calls).toHaveLength(0);
  });

  it("gives 413 for a body over the limit with no Content-Length", async () => {
    const ai = new FakeMarkdown([]);
    const request = new Request(URL_CONVERT, {
      method: "POST",
      body: streamOf(CONVERT_MAX_BYTES + 1),
      headers: { "content-type": CONVERT_MIME.pdf },
      // @ts-expect-error duplex is needed for a stream body in Node and is not in the DOM type.
      duplex: "half",
    });
    const result = await convert(request, { AI: ai });
    expect(result.status).toBe(413);
    expect(ai.calls).toHaveLength(0);
  });

  it("takes a body at the limit", async () => {
    const ai = new FakeMarkdown([{ reply: markdownReply(SYNTHETIC_LINE) }]);
    const result = await convert(post(bytesOf(CONVERT_MAX_BYTES), CONVERT_MIME.pdf), { AI: ai });
    expect(result.status).toBe(200);
    expect(ai.calls[0]!.bytes).toHaveLength(CONVERT_MAX_BYTES);
  });

  it("gives 422 for an empty body, with no call", async () => {
    const ai = new FakeMarkdown([]);
    const result = await convert(post(new Uint8Array(0), CONVERT_MIME.pdf), { AI: ai });
    expect(result).toEqual({ status: 422, body: { error: "not_convertible", message: CONVERT_TEXT.notConvertible } });
    expect(ai.calls).toHaveLength(0);
  });

  it("gives 502 with fixed text when the binding throws", async () => {
    const ai = new FakeMarkdown([{ error: new Error("Platform detail that must not reach the browser") }]);
    const result = await convert(post(syntheticPdf(), CONVERT_MIME.pdf), { AI: ai });
    expect(result).toEqual({ status: 502, body: { error: "conversion_failed", message: CONVERT_TEXT.failed } });
  });

  it("gives 503 when the binding has no toMarkdown", async () => {
    const result = await convert(post(syntheticPdf(), CONVERT_MIME.pdf), { AI: { run: async () => ({}) } });
    expect(result.status).toBe(503);
    const none = await convert(post(syntheticPdf(), CONVERT_MIME.pdf), {});
    expect(none.status).toBe(503);
  });

  it("gives 405 for a method other than POST", async () => {
    const ai = new FakeMarkdown([]);
    const result = await convert(new Request(URL_CONVERT, { method: "GET" }), { AI: ai });
    expect(result.status).toBe(405);
  });
});

describe("convert route in the Worker", () => {
  function localEnv(ai: FakeMarkdown): Env {
    return {
      ASSETS: { fetch: async () => new Response("", { status: 404 }) },
      DEPLOYMENT_ENV: "dev",
      AI: ai,
    } as unknown as Env;
  }

  it("serves POST /apps/assist/api/convert with no-store", async () => {
    const ai = new FakeMarkdown([{ reply: markdownReply(SYNTHETIC_LINE) }]);
    const response = await worker.fetch(post(syntheticPdf(), CONVERT_MIME.pdf), localEnv(ai));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ text: SYNTHETIC_LINE });
  });

  it("gives the status of the route in the Worker answer", async () => {
    const ai = new FakeMarkdown([]);
    const response = await worker.fetch(post(syntheticPdf(), "text/plain"), localEnv(ai));
    expect(response.status).toBe(415);
  });
});
