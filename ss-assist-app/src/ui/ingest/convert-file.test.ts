import { describe, expect, it } from "vitest";
import { FakeMarkdown, markdownReply, pdfData, syntheticDocx, SYNTHETIC_LINE } from "../../../test/convert-fixtures";
import { FIXTURE, longPdf, presentationPdf } from "../../../test/pdf-fixture";
import { factsFromExtraction } from "../../domain/ingest/extraction";
import { quoteMatcher } from "../../domain/ingest/facts";
import { findQuote } from "../../domain/ingest/review";
import { convertedSubmission, CONVERT_MAX_BYTES, CONVERT_MIME, SUBMISSION_MAX_CHARACTERS } from "../../domain/ingest/submission";
import worker, { type Env } from "../../worker/index";
import { CONVERT_ROUTE, convertFile } from "./convert-file";
import type { PdfJsLib } from "./pdf-text";

// Slice 5 Task 18: the browser posts the bytes of a DOCX to the Worker, and never the file name.
// Slice 5 Task 18b: the browser reads a PDF with pdf.js. A PDF never goes to the Worker.
// The name below is synthetic. It stands for a real file name, which can name the client or the broker.

const legacy = () => import("pdfjs-dist/legacy/build/pdf.mjs") as Promise<PdfJsLib>;

const SECRET_NAME = "Synthetic Client Holdings Ltd - broker proposal";

type Sent = { url: string; init: RequestInit };

async function bodyBytes(body: BodyInit | null | undefined): Promise<Uint8Array> {
  return new Uint8Array(await new Response(body ?? null).arrayBuffer());
}

function headerText(init: RequestInit): string {
  return JSON.stringify([...new Headers(init.headers).entries()]);
}

function contains(haystack: Uint8Array, needle: string): boolean {
  return new TextDecoder("latin1").decode(haystack).includes(needle);
}

// A send that passes each request to the Worker in local dev mode, with the fake binding, and records it.
function throughWorker(ai: FakeMarkdown, sent: Sent[]) {
  const env = { ASSETS: { fetch: async () => new Response("", { status: 404 }) }, DEPLOYMENT_ENV: "dev", AI: ai } as unknown as Env;
  return async (url: string, init: RequestInit): Promise<Response> => {
    sent.push({ url, init });
    // The browser adds Origin to a fetch POST. The page is on the Vite port in local dev mode.
    const headers = new Headers(init.headers);
    headers.set("origin", "http://localhost:5174");
    return worker.fetch(new Request(new URL(url, "http://localhost:5173"), { ...init, headers }), env);
  };
}

describe("convertFile", () => {
  for (const [kind, bytes, extension] of [["docx", syntheticDocx(), ".docx"]] as const) {
    it(`sends the bytes of a ${kind} file and never its name`, async () => {
      const ai = new FakeMarkdown([{ reply: markdownReply(pdfData([SYNTHETIC_LINE]), "submission.docx", CONVERT_MIME.docx) }]);
      const sent: Sent[] = [];
      const file = new File([bytes], `${SECRET_NAME}${extension}`, { type: "" });

      const result = await convertFile(throughWorker(ai, sent), file, kind);

      expect(result).toEqual({ ok: true, text: pdfData([SYNTHETIC_LINE]) });
      expect(sent).toHaveLength(1);
      const [{ url, init }] = sent;
      expect(url).toBe(CONVERT_ROUTE);
      expect(init.method).toBe("POST");
      expect(new Headers(init.headers).get("content-type")).toBe(CONVERT_MIME[kind]);
      // The body is a plain Blob, never the File, so no part of the request carries the name.
      expect(init.body).toBeInstanceOf(Blob);
      expect(init.body).not.toBeInstanceOf(File);
      const sentBytes = await bodyBytes(init.body);
      expect(sentBytes).toEqual(bytes);
      expect(url.includes(SECRET_NAME)).toBe(false);
      expect(headerText(init).includes(SECRET_NAME)).toBe(false);
      // The full list, so that the name cannot go in another header or in another form.
      expect([...new Headers(init.headers).entries()].sort()).toEqual([["accept", "application/json"], ["content-type", CONVERT_MIME[kind]]]);
      expect(contains(sentBytes, SECRET_NAME)).toBe(false);
      // The Worker calls toMarkdown under the fixed name only.
      expect(ai.calls.map((call) => call.name)).toEqual([`submission${extension}`]);
      expect(JSON.stringify(ai.calls.map(({ name, type, options }) => ({ name, type, options }))).includes(SECRET_NAME)).toBe(false);
    });
  }

  it("refuses a file over the body limit with no request", async () => {
    const sent: Sent[] = [];
    for (const kind of ["pdf", "docx"] as const) {
      const file = new File([new Uint8Array(CONVERT_MAX_BYTES + 1)], `big.${kind}`);
      const result = await convertFile(async (url, init) => (sent.push({ url, init }), new Response("{}")), file, kind, legacy);
      expect(result).toEqual({ ok: false, reason: "too-large" });
    }
    expect(sent).toHaveLength(0);
  });

  it("never sends a PDF to the Worker: pdf.js reads it in the browser", async () => {
    const sent: Sent[] = [];
    const file = new File([presentationPdf()], `${SECRET_NAME}.pdf`, { type: "application/pdf" });
    const result = await convertFile(async (url, init) => (sent.push({ url, init }), new Response("{}")), file, "pdf", legacy);
    expect(sent).toHaveLength(0);
    if (!result.ok) throw new Error(result.reason);
    expect(result.text.split("\n")[0]).toBe("Page 1");
    expect(result.unread?.map((page) => page.page)).toEqual([4, 5]);
  });

  it("refuses the text of a PDF over the limit, with no request", async () => {
    const sent: Sent[] = [];
    const file = new File([longPdf(SUBMISSION_MAX_CHARACTERS)], "long.pdf");
    const result = await convertFile(async (url, init) => (sent.push({ url, init }), new Response("{}")), file, "pdf", legacy);
    expect(result).toEqual({ ok: false, reason: "too-long" });
    expect(sent).toHaveLength(0);
  });

  it("the full drop of the presentation PDF: each quote of the facts is found by quoteMatcher and findQuote", async () => {
    const file = new File([presentationPdf()], "broker.pdf", { type: "application/pdf" });
    const result = await convertFile(async () => new Response("{}", { status: 500 }), file, "pdf", legacy);
    if (!result.ok) throw new Error(result.reason);
    const read = convertedSubmission(file.name, "pdf", result.text);
    if (!read.ok) throw new Error(read.reason);
    const text = read.submission.text;
    // Quotes as a model gives them: a line, a pair as a reader sees it, a tick option, a row, and a quote over lines.
    // The quotes fold each run of spaces of the layout mode to one space.
    const quotes = [
      `Full Client Name ${FIXTURE.clientName}`,
      `Year business established (yyyy): ${FIXTURE.established}`,
      "Had special terms imposed [x]",
      `Address ${FIXTURE.address[2]}`,
      "14 Mar 2022 cellar, stock Yes 3,180.00 - - 3,180.00",
      "Any claims in the last five years? [ ] [x]",
      "Smoke alarms fitted [x] Yes [ ] No",
      `${FIXTURE.risks[0]![0]} [ ] ${FIXTURE.risks[1]![0]} [x]`,
      FIXTURE.contactRef,
    ];
    const { facts, dropped } = factsFromExtraction(quotes.map((quote) => ({ quote, value: quote })), text);
    expect(dropped).toEqual([]);
    expect(facts).toHaveLength(quotes.length);
    const found = quoteMatcher(text);
    for (const quote of quotes) {
      expect(found(quote), quote).toBe(true);
      const span = findQuote(text, quote);
      expect(span, quote).not.toBeNull();
      expect(text.slice(span!.start, span!.end).replace(/\s+/g, " "), quote).toBe(quote.replace(/\s+/g, " "));
    }
    // The locator of a fact names its line, under the marker of its page.
    const span = findQuote(text, "14 Mar 2022 cellar, stock Yes")!;
    const before = text.split("\n").slice(0, span.line).reverse().find((line) => /^Page \d+$/.test(line));
    expect(before).toBe("Page 3");
  });

  it("gives a reason for each refusal of the Worker", async () => {
    const cases: [number, unknown, string][] = [
      [415, { error: "unsupported_type" }, "kind"],
      [413, { error: "too_large" }, "too-large"],
      [422, { error: "not_convertible" }, "not-convertible"],
      [422, { error: "too_long" }, "too-long"],
      [502, { error: "conversion_failed" }, "failed"],
      [503, { error: "convert_unavailable" }, "failed"],
      [401, { error: "unauthenticated" }, "session-ended"],
      [403, { error: "forbidden" }, "forbidden"],
      [403, { error: "forbidden_origin" }, "forbidden"],
      [400, { error: "unreadable_body" }, "failed"],
      [200, { other: 1 }, "failed"],
      [200, { text: "   " }, "not-convertible"],
    ];
    for (const [status, body, reason] of cases) {
      const file = new File([syntheticDocx()], "a.docx");
      const result = await convertFile(async () => new Response(JSON.stringify(body), { status }), file, "docx");
      expect(result).toEqual({ ok: false, reason });
    }
  });

  it("gives failed when the Worker cannot be reached", async () => {
    const file = new File([syntheticDocx()], "a.docx");
    const result = await convertFile(async () => Promise.reject(new TypeError("network")), file, "docx");
    expect(result).toEqual({ ok: false, reason: "failed" });
  });
});
